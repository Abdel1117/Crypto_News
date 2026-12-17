"""Scheduled price emails: what users manage, and the round that sends them.

A schedule keeps a local time and a time zone; next_send_at, its next due time
in UTC, is worked out from them each time it is created, resumed or sent.
"""

import asyncio
import logging
from collections.abc import Callable
from datetime import datetime, timedelta
from decimal import Decimal

import httpx
from fastapi import HTTPException, status

from app.auth.email_tokens import PURPOSE_STOP_SCHEDULES, read_email_token
from app.interface.email_sender import AbstractEmailSender
from app.models.price_schedule import PriceSchedule
from app.models.user import User
from app.repositories.price_schedules.price_schedule_sql_repo import SQLPriceScheduleRepository
from app.schemas.price_schedules import ScheduleCreate, ScheduleOut, SchedulesOverview
from app.services.coin_lookup import current_coin
from app.services.email.messages import PriceLine, price_schedule_email
from app.services.heartbeat import ping
from app.services.market_service import MarketService
from app.services.price_schedules.schedule_time import next_occurrence
from app.utils.dates import as_utc, utcnow

logger = logging.getLogger(__name__)

# Includes paused schedules: they stay listed until deleted.
MAX_SCHEDULES_PER_USER = 3
# A 10:00 email that would leave hours late (server down, say) is skipped: the
# next one comes at the next 10:00.
LATE_LIMIT = timedelta(hours=1)


def _next_after(schedule: PriceSchedule, moment: datetime) -> datetime:
    return next_occurrence(moment, schedule.hour, schedule.minute, schedule.weekday, schedule.timezone)


def _schedule_out(schedule: PriceSchedule) -> ScheduleOut:
    return ScheduleOut(
        id=schedule.id,
        coin_id=schedule.coin_id,
        symbol=schedule.coin_symbol,
        name=schedule.coin_name,
        image=schedule.coin_image,
        currency=schedule.currency,  # type: ignore[arg-type]
        frequency=schedule.frequency,  # type: ignore[arg-type]
        weekday=schedule.weekday,
        hour=schedule.hour,
        minute=schedule.minute,
        timezone=schedule.timezone,
        is_active=schedule.is_active,
        created_at=as_utc(schedule.created_at),
        next_send_at=as_utc(schedule.next_send_at),
        last_sent_at=as_utc(schedule.last_sent_at) if schedule.last_sent_at else None,
        last_sent_price=float(schedule.last_sent_price) if schedule.last_sent_price is not None else None,
    )


class PriceScheduleService:
    def __init__(
        self,
        repo: SQLPriceScheduleRepository,
        market: MarketService,
        sender: AbstractEmailSender | None,
        now: Callable[[], datetime] = utcnow,
    ) -> None:
        self.repo = repo
        self.market = market
        self.sender = sender
        self.now = now
        # Whether the last send_due() couldn't do its job; read by the loop.
        self.round_failed = False
        self._failed_emails = 0

    async def overview(self, user: User) -> SchedulesOverview:
        schedules = await self.repo.list_for_user(user.id)
        return SchedulesOverview(
            items=[_schedule_out(s) for s in schedules],
            email=user.email,
            email_verified=user.email_verified_at is not None,
            schedules_available=self.sender is not None,
            max_schedules=MAX_SCHEDULES_PER_USER,
        )

    def _require_deliverable(self, user: User) -> None:
        if self.sender is None:
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE,
                "Les envois programmés ne sont pas disponibles pour le moment.",
            )
        if user.email_verified_at is None:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                "Confirmez votre adresse e-mail pour programmer un envoi.",
            )

    async def create(self, user: User, data: ScheduleCreate) -> ScheduleOut:
        self._require_deliverable(user)
        if await self.repo.count_for_user(user.id) >= MAX_SCHEDULES_PER_USER:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                f"Limite de {MAX_SCHEDULES_PER_USER} envois programmés atteinte. "
                "Supprimez-en un pour en créer un nouveau.",
            )
        same = await self.repo.find_same(
            user.id, data.coin_id, data.currency, data.frequency, data.weekday, data.hour, data.minute
        )
        if same is not None:
            raise HTTPException(status.HTTP_409_CONFLICT, "Vous avez déjà programmé cet envoi.")

        coin = await current_coin(self.market, data.currency, data.coin_id)
        schedule = PriceSchedule(
            user_id=user.id,
            coin_id=data.coin_id,
            coin_symbol=str(coin.get("symbol", data.coin_id)).upper()[:50],
            coin_name=str(coin.get("name", data.coin_id))[:200],
            coin_image=str(coin.get("image") or "")[:500],
            currency=data.currency,
            frequency=data.frequency,
            weekday=data.weekday,
            hour=data.hour,
            minute=data.minute,
            timezone=data.timezone,
            next_send_at=next_occurrence(self.now(), data.hour, data.minute, data.weekday, data.timezone),
        )
        await self.repo.add(schedule)
        await self.repo.commit()
        return _schedule_out(schedule)

    async def _owned(self, user: User, schedule_id: int) -> PriceSchedule:
        schedule = await self.repo.get_for_user(schedule_id, user.id)
        if schedule is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Envoi introuvable.")
        return schedule

    async def set_active(self, user: User, schedule_id: int, active: bool) -> ScheduleOut:
        schedule = await self._owned(user, schedule_id)
        if active and not schedule.is_active:
            self._require_deliverable(user)
            # Counted from now: a schedule paused for a week doesn't send its
            # missed emails when it comes back.
            schedule.next_send_at = _next_after(schedule, self.now())
        schedule.is_active = active
        await self.repo.commit()
        return _schedule_out(schedule)

    async def delete(self, user: User, schedule_id: int) -> None:
        schedule = await self._owned(user, schedule_id)
        await self.repo.delete(schedule)
        await self.repo.commit()

    async def unsubscribe(self, token: str) -> int:
        """Pauses every schedule of the link's owner, without a login. Price
        alerts have their own link and are left alone."""
        user_id = read_email_token(token, PURPOSE_STOP_SCHEDULES)
        if user_id is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Lien invalide ou expiré.")
        return await self.repo.deactivate_all(user_id)

    # ---------- the round that sends them ----------

    async def send_due(self) -> int:
        """Emails every schedule that is due, one email per user; returns how many
        emails were sent."""
        self.round_failed = False
        self._failed_emails = 0
        if self.sender is None:
            return 0
        now = self.now()
        due = await self.repo.list_due(now)

        on_time: list[tuple[PriceSchedule, str]] = []
        for schedule, email in due:
            if now - as_utc(schedule.next_send_at) <= LATE_LIMIT:
                on_time.append((schedule, email))
                continue
            next_at = self._next_or_log(schedule, now)
            if next_at is not None:
                await self.repo.claim(schedule.id, now, next_at)
        if not on_time:
            return 0  # no CoinGecko call: the quota is shared with the rest of the site

        try:
            prices = await self.market.get_live_prices(
                (s.coin_id for s, _ in on_time), (s.currency for s, _ in on_time)
            )
        except httpx.HTTPError:
            logger.warning("Scheduled price emails postponed: prices unavailable")
            self.round_failed = True
            return 0

        by_user: dict[int, tuple[str, list[PriceSchedule]]] = {}
        for schedule, email in on_time:
            by_user.setdefault(schedule.user_id, (email, []))[1].append(schedule)

        sent = 0
        for user_id, (email, schedules) in by_user.items():
            # One user's failure (a database error, say) mustn't stop the others.
            try:
                sent += await self._send_to_user(user_id, email, schedules, prices, now)
            except Exception:
                logger.exception("Scheduled price emails for user %s failed this round", user_id)
                self._failed_emails += 1
        # One email out proves that sending works: the others failed on their own.
        self.round_failed = self._failed_emails > 0 and sent == 0
        return sent

    @staticmethod
    def _next_or_log(schedule: PriceSchedule, now: datetime) -> datetime | None:
        """The schedule's next time; None, logged, for a row no time can be worked
        out for, so that one bad row can't stop every other email."""
        try:
            return _next_after(schedule, now)
        except Exception:
            logger.exception("Scheduled price email %s has no valid next time", schedule.id)
            return None

    async def _send_to_user(
        self,
        user_id: int,
        email: str,
        schedules: list[PriceSchedule],
        prices: dict[str, dict[str, float]],
        now: datetime,
    ) -> int:
        """Sends one user's due prices in one email; 1 if it went out, else 0."""
        # Claimed before sending: a crash in between loses these emails rather
        # than sending them again at every round.
        priced: list[tuple[PriceSchedule, datetime, Decimal]] = []
        for schedule in schedules:
            previous = as_utc(schedule.next_send_at)
            next_at = self._next_or_log(schedule, now)
            if next_at is None or not await self.repo.claim(schedule.id, now, next_at):
                continue
            raw = prices.get(schedule.coin_id, {}).get(schedule.currency)
            if raw is None or raw <= 0:
                logger.warning("Scheduled price email %s skipped: no price for %s", schedule.id, schedule.coin_id)
                continue
            priced.append((schedule, previous, Decimal(str(raw))))
        if not priced:
            return 0

        lines = [PriceLine(s.coin_symbol, s.coin_name, price, s.currency) for s, _, price in priced]
        try:
            await self.sender.send(price_schedule_email(email, user_id, lines))
        except Exception:
            logger.exception("Scheduled price email for user %s could not be sent", user_id)
            self._failed_emails += 1
            for schedule, previous, _ in priced:
                await self.repo.release(schedule.id, previous)
            return 0
        for schedule, _, price in priced:
            await self.repo.mark_sent(schedule.id, now, price)
        return 1


async def price_schedule_loop(
    session_factory, market_factory, sender_factory, interval_seconds: int, heartbeat_url: str = ""
) -> None:
    """Sends the scheduled price emails that are due, every `interval_seconds`;
    each round that did its job is signalled to `heartbeat_url`."""
    while True:
        try:
            async with session_factory() as session:
                service = PriceScheduleService(
                    SQLPriceScheduleRepository(session), market_factory(), sender_factory()
                )
                sent = await service.send_due()
                if sent:
                    logger.info("Scheduled price emails sent: %s", sent)
            if not service.round_failed:
                await ping(heartbeat_url)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Scheduled price email round failed")
        await asyncio.sleep(interval_seconds)
