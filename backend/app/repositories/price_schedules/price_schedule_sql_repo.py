from datetime import datetime
from decimal import Decimal

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.price_schedule import PriceSchedule
from app.models.user import User


class SQLPriceScheduleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_for_user(self, user_id: int) -> list[PriceSchedule]:
        result = await self.session.execute(
            select(PriceSchedule)
            .where(PriceSchedule.user_id == user_id)
            .order_by(PriceSchedule.created_at.desc(), PriceSchedule.id.desc())
        )
        return list(result.scalars().all())

    async def count_for_user(self, user_id: int) -> int:
        result = await self.session.execute(
            select(func.count()).select_from(PriceSchedule).where(PriceSchedule.user_id == user_id)
        )
        return result.scalar_one()

    async def get_for_user(self, schedule_id: int, user_id: int) -> PriceSchedule | None:
        result = await self.session.execute(
            select(PriceSchedule).where(
                PriceSchedule.id == schedule_id, PriceSchedule.user_id == user_id
            )
        )
        return result.scalars().one_or_none()

    async def find_same(
        self,
        user_id: int,
        coin_id: str,
        currency: str,
        frequency: str,
        weekday: int | None,
        hour: int,
        minute: int,
    ) -> PriceSchedule | None:
        """The user's schedule with exactly these settings, if any. A unique
        constraint couldn't do this: daily schedules have no weekday, and NULLs
        never count as equal there."""
        same_day = (
            PriceSchedule.weekday.is_(None) if weekday is None else PriceSchedule.weekday == weekday
        )
        result = await self.session.execute(
            select(PriceSchedule).where(
                PriceSchedule.user_id == user_id,
                PriceSchedule.coin_id == coin_id,
                PriceSchedule.currency == currency,
                PriceSchedule.frequency == frequency,
                same_day,
                PriceSchedule.hour == hour,
                PriceSchedule.minute == minute,
            )
        )
        return result.scalars().first()

    async def add(self, schedule: PriceSchedule) -> None:
        self.session.add(schedule)
        await self.session.flush()

    async def delete(self, schedule: PriceSchedule) -> None:
        await self.session.delete(schedule)

    async def commit(self) -> None:
        await self.session.commit()

    async def rollback(self) -> None:
        await self.session.rollback()

    async def list_due(self, now: datetime) -> list[tuple[PriceSchedule, str]]:
        """Active schedules due by `now`, with their owner's email, for accounts
        that can receive them; grouped by owner, oldest first."""
        result = await self.session.execute(
            select(PriceSchedule, User.email)
            .join(User, PriceSchedule.user_id == User.id)
            .where(
                PriceSchedule.is_active.is_(True),
                PriceSchedule.next_send_at <= now,
                User.is_active.is_(True),
                User.email_verified_at.is_not(None),
            )
            .order_by(PriceSchedule.user_id, PriceSchedule.id)
        )
        return [(schedule, email) for schedule, email in result.all()]

    async def claim(self, schedule_id: int, now: datetime, next_send_at: datetime) -> bool:
        """Moves a due schedule to its next time. False if it was no longer due (or
        active): once claimed it isn't due anymore, so only one caller sends it."""
        result = await self.session.execute(
            update(PriceSchedule)
            .where(
                PriceSchedule.id == schedule_id,
                PriceSchedule.is_active.is_(True),
                PriceSchedule.next_send_at <= now,
            )
            .values(next_send_at=next_send_at)
            .execution_options(synchronize_session=False)
        )
        await self.session.commit()
        return result.rowcount == 1

    async def release(self, schedule_id: int, previous: datetime) -> None:
        """Undoes a claim whose email couldn't be sent, so the next round retries it."""
        await self.session.execute(
            update(PriceSchedule)
            .where(PriceSchedule.id == schedule_id)
            .values(next_send_at=previous)
            .execution_options(synchronize_session=False)
        )
        await self.session.commit()

    async def mark_sent(self, schedule_id: int, at: datetime, price: Decimal) -> None:
        await self.session.execute(
            update(PriceSchedule)
            .where(PriceSchedule.id == schedule_id)
            .values(last_sent_at=at, last_sent_price=price)
            .execution_options(synchronize_session=False)
        )
        await self.session.commit()

    async def deactivate_all(self, user_id: int) -> int:
        result = await self.session.execute(
            update(PriceSchedule)
            .where(PriceSchedule.user_id == user_id, PriceSchedule.is_active.is_(True))
            .values(is_active=False)
            .execution_options(synchronize_session=False)
        )
        await self.session.commit()
        return result.rowcount
