"""Fixtures shared by the scheduled price email tests: SQLite in memory, no network."""

from datetime import datetime, timezone

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlmodel import SQLModel

from app.models.price_schedule import PriceSchedule
from app.models.user import User
from app.repositories.price_schedules.price_schedule_sql_repo import SQLPriceScheduleRepository
from app.schemas.price_schedules import ScheduleCreate
from app.services.price_schedules.price_schedule_service import PriceScheduleService
from app.utils.dates import utcnow

from tests.unit.alert_helpers import FakeMarket, FakeSender


def utc(*parts: int) -> datetime:
    return datetime(*parts, tzinfo=timezone.utc)


# 10:00 in Paris on Thursday 10 December 2026 (winter: UTC+1).
TEN_AM_PARIS = utc(2026, 12, 10, 9, 0)


@pytest.fixture
async def engine():
    engine = create_async_engine("sqlite+aiosqlite://")
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all)
    yield engine
    await engine.dispose()


@pytest.fixture
async def session(engine):
    async with AsyncSession(engine, expire_on_commit=False) as s:
        yield s


async def make_user(session, email="user@example.com", verified=True, active=True) -> User:
    user = User(
        full_name="Test",
        email=email,
        is_active=active,
        email_verified_at=utcnow() if verified else None,
    )
    session.add(user)
    await session.commit()
    await session.refresh(user)
    return user


@pytest.fixture
async def user(session):
    return await make_user(session)


async def stored_schedule(session, user, **overrides) -> PriceSchedule:
    """A schedule written directly, daily at 10:00 in Paris and due at TEN_AM_PARIS."""
    values = dict(
        user_id=user.id,
        coin_id="bitcoin",
        coin_symbol="BTC",
        coin_name="Bitcoin",
        coin_image="",
        currency="eur",
        frequency="daily",
        weekday=None,
        hour=10,
        minute=0,
        timezone="Europe/Paris",
        next_send_at=TEN_AM_PARIS,
    )
    values.update(overrides)
    schedule = PriceSchedule(**values)
    session.add(schedule)
    await session.commit()
    await session.refresh(schedule)
    return schedule


class Clock:
    """The service's notion of now, set by each test."""

    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


@pytest.fixture
def clock():
    return Clock(utc(2026, 12, 10, 8, 0))  # 09:00 in Paris, an hour before TEN_AM_PARIS


@pytest.fixture
def sender():
    return FakeSender()


@pytest.fixture
def market():
    return FakeMarket()


@pytest.fixture
def service(session, market, sender, clock):
    return PriceScheduleService(SQLPriceScheduleRepository(session), market, sender, now=clock)


def request(**overrides) -> ScheduleCreate:
    values = dict(
        coin_id="bitcoin",
        currency="eur",
        frequency="daily",
        weekday=None,
        hour=10,
        minute=0,
        timezone="Europe/Paris",
    )
    values.update(overrides)
    return ScheduleCreate(**values)
