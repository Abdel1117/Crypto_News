from datetime import datetime, timezone
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from app.auth.email_tokens import PURPOSE_STOP_SCHEDULES, create_email_token
from app.controllers.price_schedules_controller import get_schedule_service
from app.core.config import settings
from app.dependencies.auth import get_current_user
from app.main import app
from app.models.user import User
from app.schemas.price_schedules import ScheduleOut, SchedulesOverview

CREATE = {
    "coin_id": "bitcoin",
    "currency": "eur",
    "frequency": "daily",
    "weekday": None,
    "hour": 10,
    "minute": 0,
    "timezone": "Europe/Paris",
}
USER = User(id=7, full_name="Test", email="t@example.com")


def schedule_out(**overrides) -> ScheduleOut:
    values = dict(
        id=1,
        coin_id="bitcoin",
        symbol="BTC",
        name="Bitcoin",
        image="",
        currency="eur",
        frequency="daily",
        weekday=None,
        hour=10,
        minute=0,
        timezone="Europe/Paris",
        is_active=True,
        created_at=datetime(2026, 12, 10, tzinfo=timezone.utc),
        next_send_at=datetime(2026, 12, 11, 9, tzinfo=timezone.utc),
        last_sent_at=None,
        last_sent_price=None,
    )
    values.update(overrides)
    return ScheduleOut(**values)


@pytest.fixture
def service():
    mock = AsyncMock()
    app.dependency_overrides[get_schedule_service] = lambda: mock
    return mock


@pytest.fixture
def logged_in(service):
    app.dependency_overrides[get_current_user] = lambda: USER


class TestAuth:
    @pytest.mark.parametrize(
        "method,url",
        [
            ("get", "/price-schedules"),
            ("post", "/price-schedules"),
            ("patch", "/price-schedules/1"),
            ("delete", "/price-schedules/1"),
        ],
    )
    async def test_requires_login(self, client, method, url):
        response = await getattr(client, method)(url)
        assert response.status_code == 401

    async def test_a_link_from_an_email_is_not_a_login(self, client):
        token = create_email_token(7, PURPOSE_STOP_SCHEDULES)
        response = await client.get("/price-schedules", headers={"Authorization": f"Bearer {token}"})
        assert response.status_code == 401


class TestList:
    async def test_returns_the_overview(self, client, logged_in, service):
        service.overview.return_value = SchedulesOverview(
            items=[schedule_out()],
            email="t@example.com",
            email_verified=True,
            schedules_available=True,
            max_schedules=3,
        )
        response = await client.get("/price-schedules")
        assert response.status_code == 200
        body = response.json()
        assert body["items"][0]["symbol"] == "BTC"
        assert body["items"][0]["next_send_at"] == "2026-12-11T09:00:00Z"
        assert body["max_schedules"] == 3
        service.overview.assert_awaited_once_with(USER)


class TestCreate:
    async def test_creates_for_the_logged_in_user(self, client, logged_in, service):
        service.create.return_value = schedule_out()
        response = await client.post("/price-schedules", json=CREATE)
        assert response.status_code == 201
        assert response.json()["id"] == 1
        assert service.create.await_args.args[0] is USER
        assert service.create.await_args.args[1].timezone == "Europe/Paris"

    async def test_a_weekly_schedule_needs_its_day(self, client, logged_in, service):
        service.create.return_value = schedule_out(frequency="weekly", weekday=4)
        response = await client.post("/price-schedules", json={**CREATE, "frequency": "weekly", "weekday": 4})
        assert response.status_code == 201

    @pytest.mark.parametrize(
        "body",
        [
            {**CREATE, "frequency": "weekly"},  # no weekday
            {**CREATE, "weekday": 2},  # daily with a weekday
            {**CREATE, "frequency": "monthly"},
            {**CREATE, "hour": 24},
            {**CREATE, "minute": -1},
            {**CREATE, "timezone": "Mars/Olympus"},
            {**CREATE, "currency": "gbp"},
            {**CREATE, "coin_id": "../x"},
            {k: v for k, v in CREATE.items() if k != "timezone"},
        ],
    )
    async def test_rejects_invalid_requests(self, client, logged_in, service, body):
        response = await client.post("/price-schedules", json=body)
        assert response.status_code == 422
        service.create.assert_not_awaited()

    async def test_passes_on_the_services_refusals(self, client, logged_in, service):
        service.create.side_effect = HTTPException(409, "Vous avez déjà programmé cet envoi.")
        response = await client.post("/price-schedules", json=CREATE)
        assert response.status_code == 409
        assert response.json()["detail"] == "Vous avez déjà programmé cet envoi."


class TestUpdateAndDelete:
    async def test_updates_the_state(self, client, logged_in, service):
        service.set_active.return_value = schedule_out(is_active=False)
        response = await client.patch("/price-schedules/3", json={"is_active": False})
        assert response.status_code == 200
        assert response.json()["is_active"] is False
        service.set_active.assert_awaited_once_with(USER, 3, False)

    async def test_deletes(self, client, logged_in, service):
        response = await client.delete("/price-schedules/3")
        assert response.status_code == 204
        service.delete.assert_awaited_once_with(USER, 3)


class TestUnsubscribe:
    async def test_works_without_a_login(self, client, service):
        service.unsubscribe.return_value = 2
        response = await client.post("/price-schedules/unsubscribe", json={"token": "abc"})
        assert response.status_code == 200
        assert response.json() == {"deactivated": 2}
        service.unsubscribe.assert_awaited_once_with("abc")

    @pytest.mark.parametrize("body", [{}, {"token": ""}, {"token": "x" * 2001}])
    async def test_rejects_a_missing_or_oversized_token(self, client, service, body):
        response = await client.post("/price-schedules/unsubscribe", json=body)
        assert response.status_code == 422


class TestServiceWiring:
    def test_unavailable_when_the_round_is_off(self, monkeypatch):
        monkeypatch.setattr(settings, "SMTP_HOST", "smtp.test")
        monkeypatch.setattr(settings, "SMTP_USER", "login@example.com")
        monkeypatch.setattr(settings, "PRICE_SCHEDULE_INTERVAL", 0)
        assert get_schedule_service(session=AsyncMock()).sender is None

        monkeypatch.setattr(settings, "PRICE_SCHEDULE_INTERVAL", 60)
        assert get_schedule_service(session=AsyncMock()).sender is not None
