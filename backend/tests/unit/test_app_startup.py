from types import SimpleNamespace
from unittest.mock import AsyncMock, call, patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import app.main as main
from app.core.config import settings


@pytest.fixture
async def started(monkeypatch):
    """Runs the startup hook with the loops faked, and returns their mocks."""
    monkeypatch.setattr(settings, "SIM_SNAPSHOT_INTERVAL", 0)
    monkeypatch.setattr(main, "init_db", AsyncMock())
    loops = SimpleNamespace(alerts=AsyncMock(), schedules=AsyncMock())
    monkeypatch.setattr(main, "price_alert_loop", loops.alerts)
    monkeypatch.setattr(main, "price_schedule_loop", loops.schedules)

    async def start():
        await main.on_startup()
        return loops

    yield start
    await main.on_shutdown()
    main._background_tasks.clear()


def configure(
    monkeypatch, host="smtp.test", user="login@example.com", interval=600, schedule_interval=60
):
    monkeypatch.setattr(settings, "SMTP_HOST", host)
    monkeypatch.setattr(settings, "SMTP_USER", user)
    monkeypatch.setattr(settings, "PRICE_ALERT_INTERVAL", interval)
    monkeypatch.setattr(settings, "PRICE_SCHEDULE_INTERVAL", schedule_interval)


class TestEmailLoopsStartup:
    async def test_both_start_with_email_configured(self, monkeypatch, started):
        configure(monkeypatch)
        loops = await started()
        assert len(main._background_tasks) == 2
        assert loops.alerts.call_args.args[-1] == 600
        assert loops.schedules.call_args.args[-1] == 60

    async def test_stay_off_without_email_and_say_why_once(self, monkeypatch, started):
        configure(monkeypatch, host="", user="")
        with patch.object(main.logger, "warning") as warning:
            loops = await started()
        assert main._background_tasks == set()
        loops.alerts.assert_not_called()
        loops.schedules.assert_not_called()
        warning.assert_called_once()

    async def test_alerts_can_be_turned_off_alone(self, monkeypatch, started):
        configure(monkeypatch, interval=0)
        loops = await started()
        assert len(main._background_tasks) == 1
        loops.alerts.assert_not_called()
        loops.schedules.assert_called_once()

    async def test_scheduled_emails_can_be_turned_off_alone(self, monkeypatch, started):
        configure(monkeypatch, schedule_interval=0)
        loops = await started()
        assert len(main._background_tasks) == 1
        loops.alerts.assert_called_once()
        loops.schedules.assert_not_called()


class TestApiDocs:
    """The docs and the OpenAPI schema list every route: development only."""

    PATHS = ("/docs", "/redoc", "/openapi.json")

    def client(self, env: str) -> TestClient:
        return TestClient(FastAPI(**main.api_docs_settings(env)))

    @pytest.mark.parametrize("env", ["production", "prod", "staging", ""])
    def test_hidden_outside_development(self, env):
        client = self.client(env)
        assert [client.get(path).status_code for path in self.PATHS] == [404, 404, 404]

    def test_served_in_development(self):
        client = self.client("development")
        assert [client.get(path).status_code for path in self.PATHS] == [200, 200, 200]

    def test_the_app_uses_its_environment(self):
        assert main.app.docs_url == ("/docs" if settings.ENV == "development" else None)


class TestMissingMonitoring:
    """A forgotten variable must not pass for a working surveillance."""

    VARIABLES = (
        "HEALTHCHECK_PRICE_ALERTS_URL",
        "HEALTHCHECK_PRICE_SCHEDULES_URL",
        "HEALTHCHECK_SNAPSHOTS_URL",
        "HEALTHCHECK_BACKUP_URL",
        "SENTRY_DSN",
    )

    async def warnings(self, monkeypatch, started, env, configured):
        configure(monkeypatch)  # email is on: its own warning stays out of the way
        monkeypatch.setattr(settings, "ENV", env)
        for name in self.VARIABLES:
            monkeypatch.setattr(settings, name, "https://x.test/x" if name in configured else "")
        with patch.object(main.logger, "warning") as warning:
            await started()
        return warning.call_args_list

    async def test_production_lists_what_is_not_set(self, monkeypatch, started):
        calls = await self.warnings(
            monkeypatch, started, "production", ["HEALTHCHECK_SNAPSHOTS_URL"]
        )
        assert calls == [
            call(
                "Monitoring is off, variables not set: %s",
                "HEALTHCHECK_PRICE_ALERTS_URL, HEALTHCHECK_PRICE_SCHEDULES_URL, HEALTHCHECK_BACKUP_URL, SENTRY_DSN",
            )
        ]

    async def test_production_with_everything_set_says_nothing(self, monkeypatch, started):
        assert await self.warnings(monkeypatch, started, "production", self.VARIABLES) == []

    async def test_development_says_nothing(self, monkeypatch, started):
        assert await self.warnings(monkeypatch, started, "development", []) == []


class TestHeartbeatAddresses:
    async def test_each_loop_gets_its_own(self, monkeypatch, started):
        configure(monkeypatch)
        snapshots = AsyncMock()
        monkeypatch.setattr(main, "snapshot_loop", snapshots)
        monkeypatch.setattr(settings, "HEALTHCHECK_PRICE_ALERTS_URL", "https://hc.test/alerts")
        monkeypatch.setattr(settings, "HEALTHCHECK_PRICE_SCHEDULES_URL", "https://hc.test/schedules")
        monkeypatch.setattr(settings, "HEALTHCHECK_SNAPSHOTS_URL", "https://hc.test/snapshots")
        # `started` turns the snapshots off for the other tests.
        monkeypatch.setattr(settings, "SIM_SNAPSHOT_INTERVAL", 3600)

        loops = await started()

        assert loops.alerts.call_args.kwargs == {"heartbeat_url": "https://hc.test/alerts"}
        assert loops.schedules.call_args.kwargs == {"heartbeat_url": "https://hc.test/schedules"}
        assert snapshots.call_args.kwargs == {"heartbeat_url": "https://hc.test/snapshots"}
