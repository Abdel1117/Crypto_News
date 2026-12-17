import asyncio
from unittest.mock import AsyncMock

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.controllers import health_controller
from app.db.session import get_session
from app.main import app


def use_session(session) -> None:
    app.dependency_overrides[get_session] = lambda: session


@pytest.fixture
async def real_session():
    engine = create_async_engine("sqlite+aiosqlite://")
    async with AsyncSession(engine) as session:
        yield session
    await engine.dispose()


class TestHealth:
    async def test_ok_with_a_real_database(self, client, real_session):
        use_session(real_session)
        res = await client.get("/health")
        assert (res.status_code, res.json()) == (200, {"status": "ok"})

    async def test_503_when_the_database_fails(self, client):
        use_session(AsyncMock(execute=AsyncMock(side_effect=OSError("connection refused at db:5432"))))
        res = await client.get("/health")
        # The route is public: the answer gives no detail about the failure.
        assert (res.status_code, res.json()) == (503, {"status": "unavailable"})

    async def test_503_when_the_database_hangs(self, client, monkeypatch):
        async def hang(_statement):
            await asyncio.sleep(5)

        monkeypatch.setattr(health_controller, "DB_TIMEOUT", 0.01)
        use_session(AsyncMock(execute=hang))
        res = await client.get("/health")
        assert (res.status_code, res.json()) == (503, {"status": "unavailable"})
