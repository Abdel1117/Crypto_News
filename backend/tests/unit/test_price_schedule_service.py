import asyncio
from datetime import timedelta
from decimal import Decimal
from functools import partial
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.auth.email_tokens import (
    PURPOSE_CONFIRM_EMAIL,
    PURPOSE_STOP_ALERTS,
    PURPOSE_STOP_SCHEDULES,
    create_email_token,
)
from app.models.price_alert import PriceAlert
from app.repositories.price_schedules.price_schedule_sql_repo import SQLPriceScheduleRepository
from app.services.email.messages import NBSP
from app.services.price_schedules.price_schedule_service import (
    MAX_SCHEDULES_PER_USER,
    PriceScheduleService,
    price_schedule_loop,
)
from app.utils.dates import as_utc, utcnow

from tests.unit.schedule_helpers import (  # noqa: F401  (fixtures)
    TEN_AM_PARIS,
    clock,
    engine,
    make_user,
    market,
    request,
    sender,
    service,
    session,
    stored_schedule,
    user,
    utc,
)


async def reload(session, schedule):
    await session.refresh(schedule)
    return schedule


class TestSchema:
    @pytest.mark.parametrize(
        "overrides",
        [
            {"frequency": "weekly", "weekday": None},
            {"frequency": "daily", "weekday": 2},
            {"hour": 24},
            {"minute": 60},
            {"weekday": 7, "frequency": "weekly"},
            {"timezone": "Mars/Olympus"},
            {"timezone": ""},
        ],
    )
    def test_refuses_impossible_schedules(self, overrides):
        with pytest.raises(ValidationError):
            request(**overrides)

    @pytest.mark.parametrize("tz", ["UTC", "Asia/Calcutta", "America/New_York"])
    def test_accepts_any_time_zone_zoneinfo_knows(self, tz):
        assert request(timezone=tz).timezone == tz

    def test_a_weekly_schedule_keeps_its_day(self):
        assert request(frequency="weekly", weekday=0).weekday == 0


class TestCreate:
    async def test_stores_the_schedule_with_the_servers_coin_details(self, service, session, user):
        out = await service.create(user, request())

        assert out.symbol == "BIT"  # from the market data, not from the client
        assert out.name == "Bitcoin"
        assert out.image == "https://img/bitcoin.png"
        assert out.is_active is True
        assert out.next_send_at == TEN_AM_PARIS
        assert out.last_sent_at is None
        assert out.created_at.tzinfo is not None
        assert await SQLPriceScheduleRepository(session).count_for_user(user.id) == 1

    async def test_a_weekly_schedule_is_due_on_its_day(self, service, user):
        out = await service.create(user, request(frequency="weekly", weekday=0, hour=8, minute=30))
        assert out.next_send_at == utc(2026, 12, 14, 7, 30)  # Monday 08:30 in Paris

    async def test_limit_counts_paused_schedules(self, service, session, user):
        await stored_schedule(session, user, hour=7, is_active=False)
        await stored_schedule(session, user, hour=8)
        await stored_schedule(session, user, hour=9)
        assert MAX_SCHEDULES_PER_USER == 3

        with pytest.raises(HTTPException) as exc:
            await service.create(user, request(hour=11))

        assert exc.value.status_code == 409
        assert "Limite de 3 envois programmés" in exc.value.detail

    async def test_refuses_the_same_schedule_twice(self, service, user):
        await service.create(user, request())
        with pytest.raises(HTTPException) as exc:
            await service.create(user, request())
        assert exc.value.status_code == 409
        assert exc.value.detail == "Vous avez déjà programmé cet envoi."

    async def test_the_same_coin_at_another_time_is_fine(self, service, user):
        await service.create(user, request())
        await service.create(user, request(hour=11))
        assert len((await service.overview(user)).items) == 2

    async def test_needs_a_confirmed_address(self, service, session, market):
        unconfirmed = await make_user(session, "new@example.com", verified=False)
        with pytest.raises(HTTPException) as exc:
            await service.create(unconfirmed, request())
        assert exc.value.status_code == 403
        assert market.coin_calls == 0

    async def test_unavailable_without_email(self, session, market, user, clock):
        service = PriceScheduleService(SQLPriceScheduleRepository(session), market, None, now=clock)
        with pytest.raises(HTTPException) as exc:
            await service.create(user, request())
        assert exc.value.status_code == 503

    async def test_unknown_coin(self, service, user):
        with pytest.raises(HTTPException) as exc:
            await service.create(user, request(coin_id="nope"))
        assert exc.value.status_code == 404

    async def test_market_down(self, service, market, user):
        market.fail = True
        with pytest.raises(HTTPException) as exc:
            await service.create(user, request())
        assert exc.value.status_code == 503


class TestManage:
    async def test_pausing_keeps_the_next_time(self, service, session, user):
        schedule = await stored_schedule(session, user)
        out = await service.set_active(user, schedule.id, False)
        assert out.is_active is False
        assert out.next_send_at == TEN_AM_PARIS

    async def test_resuming_counts_from_now(self, service, session, user, clock):
        schedule = await stored_schedule(session, user, is_active=False)
        clock.now = utc(2026, 12, 12, 12, 0)  # Saturday, past 10:00 in Paris

        out = await service.set_active(user, schedule.id, True)

        assert out.is_active is True
        assert out.next_send_at == utc(2026, 12, 13, 9, 0)

    async def test_resuming_needs_a_confirmed_address_but_pausing_doesnt(self, service, session):
        unconfirmed = await make_user(session, "new@example.com", verified=False)
        schedule = await stored_schedule(session, unconfirmed)
        await service.set_active(unconfirmed, schedule.id, False)
        with pytest.raises(HTTPException) as exc:
            await service.set_active(unconfirmed, schedule.id, True)
        assert exc.value.status_code == 403

    async def test_can_delete(self, service, session, user):
        schedule = await stored_schedule(session, user)
        await service.delete(user, schedule.id)
        assert await SQLPriceScheduleRepository(session).count_for_user(user.id) == 0

    @pytest.mark.parametrize("action", ["pause", "delete"])
    async def test_cant_touch_someone_elses_schedule(self, service, session, user, action):
        other = await make_user(session, "other@example.com")
        schedule = await stored_schedule(session, other)
        if action == "pause":
            attempt = partial(service.set_active, user, schedule.id, False)
        else:
            attempt = partial(service.delete, user, schedule.id)
        with pytest.raises(HTTPException) as exc:
            await attempt()
        assert exc.value.status_code == 404
        assert exc.value.detail == "Envoi introuvable."
        assert (await reload(session, schedule)).is_active is True


class TestOverview:
    async def test_lists_only_your_schedules_newest_first(self, service, session, user):
        other = await make_user(session, "other@example.com")
        await stored_schedule(session, other)
        first = await stored_schedule(session, user, hour=8)
        second = await stored_schedule(session, user, hour=9)

        overview = await service.overview(user)

        assert [s.id for s in overview.items] == [second.id, first.id]
        assert overview.items[0].next_send_at.tzinfo is not None

    async def test_describes_the_account(self, service, session):
        unconfirmed = await make_user(session, "new@example.com", verified=False)
        overview = await service.overview(unconfirmed)
        assert overview.email == "new@example.com"
        assert overview.email_verified is False
        assert overview.schedules_available is True
        assert overview.max_schedules == 3

    async def test_says_when_unavailable(self, session, market, user, clock):
        service = PriceScheduleService(SQLPriceScheduleRepository(session), market, None, now=clock)
        assert (await service.overview(user)).schedules_available is False


class TestUnsubscribe:
    async def test_pauses_all_of_the_owners_schedules_and_nobody_elses(self, service, session, user):
        other = await make_user(session, "other@example.com")
        mine = [await stored_schedule(session, user, hour=8), await stored_schedule(session, user, hour=9)]
        theirs = await stored_schedule(session, other)

        count = await service.unsubscribe(create_email_token(user.id, PURPOSE_STOP_SCHEDULES))

        assert count == 2
        for schedule in mine:
            assert (await reload(session, schedule)).is_active is False
        assert (await reload(session, theirs)).is_active is True

    async def test_leaves_price_alerts_alone(self, service, session, user):
        alert = PriceAlert(
            user_id=user.id, coin_id="bitcoin", coin_symbol="BTC", coin_name="Bitcoin",
            currency="eur", direction="below", threshold=50000,
        )
        session.add(alert)
        await session.commit()

        await service.unsubscribe(create_email_token(user.id, PURPOSE_STOP_SCHEDULES))

        await session.refresh(alert)
        assert alert.is_active is True

    @pytest.mark.parametrize(
        "make_token",
        [
            lambda: "garbage",
            lambda: create_email_token(1, PURPOSE_STOP_ALERTS),
            lambda: create_email_token(1, PURPOSE_CONFIRM_EMAIL),
        ],
    )
    async def test_refuses_anything_but_its_own_link(self, service, make_token):
        with pytest.raises(HTTPException) as exc:
            await service.unsubscribe(make_token())
        assert exc.value.status_code == 400
        assert exc.value.detail == "Lien invalide ou expiré."


DUE = utc(2026, 12, 10, 9, 0, 30)  # 30 s after TEN_AM_PARIS
TOMORROW = utc(2026, 12, 11, 9, 0)


class TestSendDue:
    async def test_nothing_due_means_no_market_call(self, service, session, user, market, sender):
        await stored_schedule(session, user)  # due at 10:00 in Paris; the clock says 09:00
        assert await service.send_due() == 0
        assert market.live_calls == 0
        assert sender.sent == []

    async def test_sends_the_price_and_moves_to_the_next_day(self, service, session, user, sender, clock):
        schedule = await stored_schedule(session, user)
        clock.now = DUE

        assert await service.send_due() == 1

        [message] = sender.sent
        assert message.to == "user@example.com"
        assert message.subject == f"BTC{NBSP}: 60{NBSP}000,00{NBSP}€"
        schedule = await reload(session, schedule)
        assert as_utc(schedule.next_send_at) == TOMORROW
        assert as_utc(schedule.last_sent_at) == DUE
        assert schedule.last_sent_price == Decimal("60000")

    async def test_a_second_round_in_the_same_minute_sends_nothing(self, service, session, user, sender, clock):
        await stored_schedule(session, user)
        clock.now = DUE
        await service.send_due()
        assert await service.send_due() == 0
        assert len(sender.sent) == 1

    async def test_one_email_per_user_with_all_their_prices(self, service, session, user, market, sender, clock):
        market.prices["ethereum"] = {"eur": 3000.0}
        other = await make_user(session, "other@example.com")
        await stored_schedule(session, user)
        await stored_schedule(session, user, coin_id="ethereum", coin_symbol="ETH", coin_name="Ethereum")
        await stored_schedule(session, other)
        clock.now = DUE

        assert await service.send_due() == 2

        mine = [m for m in sender.sent if m.to == "user@example.com"]
        assert [m.subject for m in mine] == [f"BTC, ETH{NBSP}: vos cours"]
        assert market.live_calls == 1

    async def test_more_than_an_hour_late_is_skipped(self, service, session, user, market, sender, clock):
        schedule = await stored_schedule(session, user)
        clock.now = TEN_AM_PARIS + timedelta(hours=1, seconds=1)

        assert await service.send_due() == 0

        assert sender.sent == []
        assert market.live_calls == 0
        assert as_utc((await reload(session, schedule)).next_send_at) == TOMORROW

    async def test_exactly_an_hour_late_is_still_sent(self, service, session, user, sender, clock):
        await stored_schedule(session, user)
        clock.now = TEN_AM_PARIS + timedelta(hours=1)
        assert await service.send_due() == 1

    async def test_market_down_changes_nothing_and_a_later_round_sends(self, service, session, user, market, sender, clock):
        schedule = await stored_schedule(session, user)
        market.fail = True
        clock.now = DUE

        assert await service.send_due() == 0
        assert as_utc((await reload(session, schedule)).next_send_at) == TEN_AM_PARIS

        market.fail = False
        clock.now = DUE + timedelta(minutes=1)
        assert await service.send_due() == 1

    async def test_an_email_failure_is_retried_next_round(self, service, session, user, sender, clock):
        schedule = await stored_schedule(session, user)
        sender.fail_all = True
        clock.now = DUE

        assert await service.send_due() == 0
        schedule = await reload(session, schedule)
        assert as_utc(schedule.next_send_at) == TEN_AM_PARIS
        assert schedule.last_sent_at is None

        sender.fail_all = False
        clock.now = DUE + timedelta(minutes=1)
        assert await service.send_due() == 1

    async def test_a_coin_without_a_price_is_left_out_but_moves_on(self, service, session, user, sender, clock):
        await stored_schedule(session, user)
        gone = await stored_schedule(session, user, coin_id="gone", coin_symbol="GONE", coin_name="Gone")
        clock.now = DUE

        assert await service.send_due() == 1

        [message] = sender.sent
        assert message.subject == f"BTC{NBSP}: 60{NBSP}000,00{NBSP}€"
        gone = await reload(session, gone)
        assert as_utc(gone.next_send_at) == TOMORROW
        assert gone.last_sent_at is None

    async def test_no_email_when_no_coin_has_a_price(self, service, session, user, sender, clock):
        gone = await stored_schedule(session, user, coin_id="gone", coin_symbol="GONE")
        clock.now = DUE
        assert await service.send_due() == 0
        assert sender.sent == []
        assert as_utc((await reload(session, gone)).next_send_at) == TOMORROW

    async def test_paused_unconfirmed_or_disabled_accounts_get_nothing(self, service, session, user, market, sender, clock):
        unconfirmed = await make_user(session, "new@example.com", verified=False)
        disabled = await make_user(session, "off@example.com", active=False)
        await stored_schedule(session, user, is_active=False)
        await stored_schedule(session, unconfirmed)
        await stored_schedule(session, disabled)
        clock.now = DUE

        assert await service.send_due() == 0
        assert sender.sent == []
        assert market.live_calls == 0

    # A row no time can be worked out for (weekday 9 here, as a hand-edited row
    # would have) must not stop everyone else's emails, round after round.
    async def test_a_broken_schedule_doesnt_stop_other_users(self, service, session, sender, clock):
        broken_owner = await make_user(session, "broken@example.com")  # first in the round
        fine_owner = await make_user(session, "fine@example.com")
        await stored_schedule(session, broken_owner, frequency="weekly", weekday=9)
        await stored_schedule(session, fine_owner)
        clock.now = DUE

        assert await service.send_due() == 1
        assert [m.to for m in sender.sent] == ["fine@example.com"]

    async def test_a_broken_late_schedule_doesnt_stop_the_round(self, service, session, sender, clock):
        broken_owner = await make_user(session, "broken@example.com")
        fine_owner = await make_user(session, "fine@example.com")
        await stored_schedule(session, broken_owner, frequency="weekly", weekday=9,
                              next_send_at=TEN_AM_PARIS - timedelta(hours=3))
        await stored_schedule(session, fine_owner)
        clock.now = DUE

        assert await service.send_due() == 1
        assert [m.to for m in sender.sent] == ["fine@example.com"]

    async def test_nothing_without_email(self, session, market, user, clock):
        await stored_schedule(session, user)
        clock.now = DUE
        service = PriceScheduleService(SQLPriceScheduleRepository(session), market, None, now=clock)
        assert await service.send_due() == 0
        assert market.live_calls == 0


class TestRoundFailed:
    """What the loop reads to know whether the round did its job."""

    async def test_nothing_due_is_fine(self, service, session, user):
        await stored_schedule(session, user)
        await service.send_due()
        assert service.round_failed is False

    async def test_an_email_sent_is_fine(self, service, session, user, clock):
        await stored_schedule(session, user)
        clock.now = DUE
        assert await service.send_due() == 1
        assert service.round_failed is False

    async def test_prices_unavailable_is_a_failure(self, service, session, user, market, clock):
        await stored_schedule(session, user)
        market.fail = True
        clock.now = DUE
        await service.send_due()
        assert service.round_failed is True

    async def test_no_email_could_leave_then_one_does(self, service, session, user, sender, clock):
        await stored_schedule(session, user)
        sender.fail_all = True
        clock.now = DUE
        await service.send_due()
        assert service.round_failed is True

        sender.fail_all = False
        assert await service.send_due() == 1
        assert service.round_failed is False

    async def test_one_email_sent_is_enough(self, service, session, user, sender, clock):
        other = await make_user(session, "other@example.com")
        await stored_schedule(session, user)
        await stored_schedule(session, other)
        sender.fail_for = {"user@example.com"}
        clock.now = DUE
        assert await service.send_due() == 1
        assert service.round_failed is False

    async def test_a_crash_for_the_only_user_due_is_a_failure(self, service, session, user, clock, monkeypatch):
        await stored_schedule(session, user)
        monkeypatch.setattr(service.repo, "claim", AsyncMock(side_effect=RuntimeError("database hiccup")))
        clock.now = DUE
        assert await service.send_due() == 0
        assert service.round_failed is True

    async def test_a_coin_without_a_price_is_not_a_failure(self, service, session, user, market, clock):
        await stored_schedule(session, user)
        market.prices = {}
        clock.now = DUE
        assert await service.send_due() == 0
        assert service.round_failed is False


HEARTBEAT = "https://hc.test/schedules"


class TestScheduleLoop:
    async def run_loop(self, engine, market, sender, rounds=1, heartbeat_url=""):
        """Runs the loop for a few rounds: the sleep after the last one stops it."""
        sleeps = []

        async def fake_sleep(seconds):
            sleeps.append(seconds)
            if len(sleeps) >= rounds:
                raise asyncio.CancelledError

        factory = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)
        with patch("app.services.price_schedules.price_schedule_service.asyncio.sleep", fake_sleep):
            with pytest.raises(asyncio.CancelledError):
                await price_schedule_loop(
                    factory, lambda: market, lambda: sender, 60, heartbeat_url=heartbeat_url
                )
        return sleeps

    async def test_sends_then_waits_for_the_interval(self, engine, session, market, sender, user):
        await stored_schedule(session, user, next_send_at=utcnow() - timedelta(minutes=1))
        sleeps = await self.run_loop(engine, market, sender)
        assert sleeps == [60]
        assert len(sender.sent) == 1

    async def test_survives_a_failed_round(self, engine, session, market, sender, user):
        await stored_schedule(session, user, next_send_at=utcnow() - timedelta(minutes=1))
        calls = 0
        real_send_due = PriceScheduleService.send_due

        async def flaky_send_due(service):
            nonlocal calls
            calls += 1
            if calls == 1:
                raise RuntimeError("database hiccup")
            return await real_send_due(service)

        with patch.object(PriceScheduleService, "send_due", flaky_send_due):
            await self.run_loop(engine, market, sender, rounds=2)
        assert calls == 2
        assert len(sender.sent) == 1

    @pytest.fixture
    def ping(self, monkeypatch):
        ping = AsyncMock()
        monkeypatch.setattr("app.services.price_schedules.price_schedule_service.ping", ping)
        return ping

    async def test_a_good_round_sends_the_heartbeat(self, engine, market, sender, ping):
        await self.run_loop(engine, market, sender, heartbeat_url=HEARTBEAT)
        ping.assert_awaited_once_with(HEARTBEAT)

    async def test_a_failed_round_stays_silent(self, engine, session, market, sender, user, ping):
        await stored_schedule(session, user, next_send_at=utcnow() - timedelta(minutes=1))
        market.fail = True
        await self.run_loop(engine, market, sender, heartbeat_url=HEARTBEAT)
        ping.assert_not_awaited()

    async def test_a_crashed_round_stays_silent(self, engine, market, sender, ping):
        with patch.object(PriceScheduleService, "send_due", side_effect=RuntimeError("database hiccup")):
            await self.run_loop(engine, market, sender, heartbeat_url=HEARTBEAT)
        ping.assert_not_awaited()
