from decimal import Decimal

import pytest

from app.repositories.price_schedules.price_schedule_sql_repo import SQLPriceScheduleRepository
from app.utils.dates import as_utc

from tests.unit.schedule_helpers import (  # noqa: F401  (engine, session and user are fixtures)
    TEN_AM_PARIS,
    engine,
    make_user,
    session,
    stored_schedule,
    user,
    utc,
)

NOW = utc(2026, 12, 10, 9, 0, 30)
TOMORROW = utc(2026, 12, 11, 9, 0)


@pytest.fixture
def repo(session):
    return SQLPriceScheduleRepository(session)


class TestListDue:
    async def test_returns_due_schedules_with_the_email(self, repo, session, user):
        schedule = await stored_schedule(session, user)
        due = await repo.list_due(NOW)
        assert [(s.id, email) for s, email in due] == [(schedule.id, "user@example.com")]

    async def test_a_schedule_due_exactly_now_is_due(self, repo, session, user):
        await stored_schedule(session, user)
        assert len(await repo.list_due(TEN_AM_PARIS)) == 1

    async def test_skips_future_paused_unverified_and_inactive_owners(self, repo, session, user):
        unverified = await make_user(session, "unverified@example.com", verified=False)
        inactive = await make_user(session, "inactive@example.com", active=False)
        await stored_schedule(session, user, next_send_at=utc(2026, 12, 10, 9, 1))
        await stored_schedule(session, user, coin_id="ethereum", is_active=False)
        await stored_schedule(session, unverified)
        await stored_schedule(session, inactive)
        assert await repo.list_due(NOW) == []

    async def test_orders_by_user_then_creation(self, repo, session):
        first = await make_user(session, "a@example.com")
        second = await make_user(session, "b@example.com")
        b1 = await stored_schedule(session, second)
        a1 = await stored_schedule(session, first)
        a2 = await stored_schedule(session, first, coin_id="ethereum")
        due = await repo.list_due(NOW)
        assert [s.id for s, _ in due] == [a1.id, a2.id, b1.id]


class TestClaim:
    async def test_moves_next_send_at_once(self, repo, session, user):
        schedule = await stored_schedule(session, user)

        assert await repo.claim(schedule.id, NOW, TOMORROW) is True
        await session.refresh(schedule)
        assert as_utc(schedule.next_send_at) == TOMORROW

        assert await repo.claim(schedule.id, NOW, TOMORROW) is False

    async def test_refuses_a_paused_schedule(self, repo, session, user):
        schedule = await stored_schedule(session, user, is_active=False)
        assert await repo.claim(schedule.id, NOW, TOMORROW) is False

    async def test_release_restores_the_previous_time(self, repo, session, user):
        schedule = await stored_schedule(session, user)
        await repo.claim(schedule.id, NOW, TOMORROW)

        await repo.release(schedule.id, TEN_AM_PARIS)

        await session.refresh(schedule)
        assert as_utc(schedule.next_send_at) == TEN_AM_PARIS


async def test_mark_sent_records_time_and_price(repo, session, user):
    schedule = await stored_schedule(session, user)

    await repo.mark_sent(schedule.id, NOW, Decimal("60000.5"))

    await session.refresh(schedule)
    assert as_utc(schedule.last_sent_at) == NOW
    assert schedule.last_sent_price == Decimal("60000.5")


class TestFindSame:
    async def test_matches_a_daily_schedule_with_no_weekday(self, repo, session, user):
        schedule = await stored_schedule(session, user)
        found = await repo.find_same(user.id, "bitcoin", "eur", "daily", None, 10, 0)
        assert found is not None and found.id == schedule.id

    async def test_another_minute_is_another_schedule(self, repo, session, user):
        await stored_schedule(session, user)
        assert await repo.find_same(user.id, "bitcoin", "eur", "daily", None, 10, 1) is None

    async def test_matches_the_weekday_of_a_weekly_schedule(self, repo, session, user):
        await stored_schedule(session, user, frequency="weekly", weekday=0)
        assert await repo.find_same(user.id, "bitcoin", "eur", "weekly", 0, 10, 0) is not None
        assert await repo.find_same(user.id, "bitcoin", "eur", "weekly", 1, 10, 0) is None


async def test_deactivate_all_only_touches_that_user(repo, session, user):
    other = await make_user(session, "other@example.com")
    await stored_schedule(session, user)
    theirs = await stored_schedule(session, other)

    assert await repo.deactivate_all(user.id) == 1

    await session.refresh(theirs)
    assert theirs.is_active is True
