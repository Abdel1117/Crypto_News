"""What leaves for Sentry: never an email address, a token or a heartbeat address."""

import json
import logging

import httpx
import pytest
import sentry_sdk
from fastapi import FastAPI, HTTPException
from sentry_sdk.transport import Transport

from app.core import monitoring
from app.core.monitoring import (
    RATE_LIMIT_SECONDS,
    OncePerWindow,
    error_key,
    init_sentry,
    scrub_breadcrumb,
    scrub_event,
)


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture(autouse=True)
def clock(monkeypatch):
    """A fresh limiter per test, on a clock the test moves."""
    clock = Clock()
    monkeypatch.setattr(monitoring, "_limiter", OncePerWindow(RATE_LIMIT_SECONDS, clock=clock))
    return clock


def smtp_failure(alert_id=7, address="carol@example.com") -> dict:
    """An event as the logging integration builds it for a refused address."""
    return {
        "logger": "app.services.alerts.price_alert_service",
        "logentry": {
            "message": "Price alert %s could not be emailed",
            "params": [alert_id],
            "formatted": f"Price alert {alert_id} could not be emailed",
        },
        "exception": {
            "values": [
                {
                    "type": "SMTPRecipientsRefused",
                    "value": f"{{'{address}': (550, 'Mailbox unavailable')}}",
                    "stacktrace": {"frames": [{"module": "aiosmtplib.smtp", "function": "sendmail"}]},
                }
            ]
        },
    }


def crash(path="/admin/users?query=bob@example.com#top", where="list_users") -> dict:
    return {
        "request": {"method": "GET", "url": f"https://crypto-explorer.fr{path}"},
        "exception": {
            "values": [
                {
                    "type": "IntegrityError",
                    "value": "duplicate key: Key (email)=(dave@example.fr) already exists.",
                    "stacktrace": {"frames": [{"module": "app.controllers.admin_controller", "function": where}]},
                }
            ]
        },
    }


class TestScrubEvent:
    def test_masks_emails_in_exception_values(self):
        event = scrub_event(smtp_failure(), {})
        assert event["exception"]["values"][0]["value"] == "{'[email]': (550, 'Mailbox unavailable')}"

    def test_masks_emails_in_log_messages_and_their_arguments(self):
        event = smtp_failure()
        event["logentry"] = {
            "message": "Refused %s",
            "params": ["erin@example.com", 3],
            "formatted": "Refused erin@example.com",
        }
        event["message"] = "Refused erin@example.com"
        event = scrub_event(event, {})
        assert event["logentry"] == {
            "message": "Refused %s",
            "params": ["[email]", 3],
            "formatted": "Refused [email]",
        }
        assert event["message"] == "Refused [email]"

    def test_masks_an_address_from_a_database_error(self):
        event = scrub_event(crash(), {})
        assert event["exception"]["values"][0]["value"] == (
            "duplicate key: Key (email)=([email]) already exists."
        )

    def test_drops_query_and_fragment_from_the_request_url(self):
        event = scrub_event(crash(), {})
        assert event["request"]["url"] == "https://crypto-explorer.fr/admin/users"

    def test_leaves_an_event_without_personal_data_unchanged(self):
        event = {
            "request": {"method": "GET", "url": "https://crypto-explorer.fr/markets"},
            "exception": {"values": [{"type": "KeyError", "value": "'price'"}]},
        }
        expected = {
            "request": {"method": "GET", "url": "https://crypto-explorer.fr/markets"},
            "exception": {"values": [{"type": "KeyError", "value": "'price'"}]},
        }
        assert scrub_event(event, {}) == expected


class TestOncePerHour:
    """A refused address is retried every 10 minutes: it must not use up the quota."""

    def test_the_same_error_leaves_once_per_hour(self, clock):
        assert scrub_event(smtp_failure(), {}) is not None
        clock.now += 600
        assert scrub_event(smtp_failure(), {}) is None
        clock.now += RATE_LIMIT_SECONDS - 600 - 1
        assert scrub_event(smtp_failure(), {}) is None
        clock.now += 1
        assert scrub_event(smtp_failure(), {}) is not None

    def test_different_errors_are_counted_apart(self):
        assert scrub_event(smtp_failure(), {}) is not None
        assert scrub_event(crash(), {}) is not None

    def test_old_entries_are_forgotten(self, clock):
        limiter = OncePerWindow(10, clock=clock)
        for n in range(1000):
            assert limiter.allows(f"error {n}")
        clock.now += 10
        limiter.allows("one more")
        assert len(limiter) == 1


class TestErrorKey:
    def test_uses_the_log_template_not_its_arguments(self):
        assert error_key(smtp_failure(7, "a@b.fr")) == error_key(smtp_failure(8, "c@d.fr"))

    def test_a_new_kind_of_failure_under_the_same_log_line_is_not_hidden(self):
        # "Market poll failed" catches everything: a recurring error must not
        # hide a new one for good.
        other = smtp_failure()
        other["exception"]["values"][0]["type"] = "KeyError"
        assert error_key(other) != error_key(smtp_failure())

    def test_uses_the_app_frame_not_the_library_one(self):
        # Two database errors from two places in the app are two errors.
        def db_error(function):
            event = crash(where=function)
            frames = event["exception"]["values"][0]["stacktrace"]["frames"]
            frames[0]["in_app"] = True
            frames.append({"module": "aiosqlite.core", "function": "_connection_worker_thread", "in_app": False})
            return event

        assert error_key(db_error("list_users")) != error_key(db_error("set_role"))

    def test_without_a_log_uses_the_type_and_the_place(self):
        assert error_key(crash("/a", "list_users")) == error_key(crash("/b?x=1", "list_users"))
        assert error_key(crash(where="list_users")) != error_key(crash(where="set_role"))

    def test_without_an_exception_uses_the_message(self):
        assert error_key({"message": "a"}) != error_key({"message": "b"})


HEARTBEAT = "https://hc-ping.com/11111111-2222-3333-4444-555555555555"


class TestScrubBreadcrumb:
    def test_drops_requests_to_healthchecks(self):
        crumb = {"category": "httplib", "data": {"url": HEARTBEAT, "method": "GET"}}
        assert scrub_breadcrumb(crumb, {}) is None

    def test_strips_the_query_from_other_requests(self):
        crumb = {
            "category": "httplib",
            "data": {
                "url": "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin",
                "http.query": "ids=bitcoin",
                "http.fragment": "x",
                "method": "GET",
            },
        }
        assert scrub_breadcrumb(crumb, {}) == {
            "category": "httplib",
            "data": {"url": "https://api.coingecko.com/api/v3/simple/price", "method": "GET"},
        }

    def test_masks_emails_in_log_breadcrumbs(self):
        crumb = {"category": "app.services", "message": "Sending to frank@example.com", "level": "warning"}
        assert scrub_breadcrumb(crumb, {})["message"] == "Sending to [email]"

    def test_leaves_other_breadcrumbs_alone(self):
        crumb = {"category": "app.services", "message": "Price alerts skipped this round"}
        assert scrub_breadcrumb(crumb, {}) == {
            "category": "app.services",
            "message": "Price alerts skipped this round",
        }


# ---------- the SDK itself, with a transport that keeps what it would send ----------

DSN = "https://public@o1.ingest.de.sentry.io/1"


class Captured(Transport):
    events: list[dict] = []

    def capture_envelope(self, envelope):
        for item in envelope.items:
            if item.headers.get("type") == "event":
                Captured.events.append(item.payload.json)


@pytest.fixture
def sent():
    """Sentry started as in production; what it would send. Stopped afterwards,
    so that no other test reports anything."""
    Captured.events = []
    assert init_sentry(DSN, "production", transport=Captured)
    yield Captured.events
    sentry_sdk.get_client().close()
    sentry_sdk.get_global_scope().set_client(None)


def flushed(events):
    sentry_sdk.flush()
    return events


SOURCE_LINES = ("pre_context", "context_line", "post_context")


def without_source(value):
    """Sentry attaches the source lines around each frame: here they are this
    test file, which writes the very values it looks for."""
    if isinstance(value, dict):
        return {k: without_source(v) for k, v in value.items() if k not in SOURCE_LINES}
    if isinstance(value, list):
        return [without_source(v) for v in value]
    return value


def everything_sent(events) -> str:
    return json.dumps(without_source(flushed(events)))


def make_app() -> FastAPI:
    app = FastAPI()

    @app.post("/signup")
    async def signup(payload: dict):
        password = payload["password"]  # a local variable worth hiding
        raise RuntimeError(f"cannot sign up {payload['email']} ({len(password)})")

    @app.get("/missing")
    async def missing():
        raise HTTPException(404, "Not found")

    return app


async def call(method, path, **kwargs):
    transport = httpx.ASGITransport(app=make_app(), raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="https://crypto-explorer.fr") as client:
        return await client.request(method, path, **kwargs)


class TestInitSentry:
    def test_no_dsn_starts_nothing(self):
        assert init_sentry("", "production") is False
        assert sentry_sdk.is_initialized() is False

    def test_logger_exception_becomes_one_error(self, sent):
        try:
            raise OSError("SMTP down")
        except OSError:
            logging.getLogger("app.services.alerts.price_alert_service").exception(
                "Price alert %s could not be emailed", 7
            )
        [event] = flushed(sent)
        assert event["logger"] == "app.services.alerts.price_alert_service"
        assert event["environment"] == "production"

    def test_logger_warning_sends_nothing(self, sent):
        logging.getLogger("app.services.alerts").warning("Price alerts skipped this round")
        assert flushed(sent) == []

    async def test_a_500_is_reported_without_request_data(self, sent):
        res = await call(
            "POST",
            "/signup?ref=newsletter",
            json={"email": "gina@example.com", "password": "hunter2"},
            headers={"Authorization": "Bearer abc", "Cookie": "refresh=xyz", "X-Forwarded-For": "1.2.3.4"},
        )
        assert res.status_code == 500
        [event] = flushed(sent)
        request = event["request"]
        assert request["url"] == "https://crypto-explorer.fr/signup"
        assert {"headers", "cookies", "data", "query_string", "env"} & {k for k, v in request.items() if v} == set()
        assert "user" not in event
        frames = event["exception"]["values"][-1]["stacktrace"]["frames"]
        assert [f for f in frames if f.get("vars")] == []
        for secret in ("hunter2", "gina@example.com", "Bearer abc", "refresh=xyz", "1.2.3.4", "newsletter"):
            assert secret not in json.dumps({k: v for k, v in event.items() if k != "exception"}), secret
        assert event["exception"]["values"][-1]["value"] == "cannot sign up [email] (7)"

    async def test_an_http_404_is_not_reported(self, sent):
        assert (await call("GET", "/missing")).status_code == 404
        assert flushed(sent) == []

    def test_an_email_in_an_smtp_error_is_masked(self, sent):
        try:
            raise OSError("(550, 'Mailbox unavailable', 'carol@example.com')")
        except OSError:
            logging.getLogger("app.services").exception("Scheduled price email for user %s could not be sent", 3)
        assert "carol@example.com" not in everything_sent(sent)

    async def test_heartbeat_requests_leave_no_trace(self, sent):
        network = httpx.MockTransport(lambda request: httpx.Response(200))
        async with httpx.AsyncClient(transport=network) as client:
            await client.get("https://hc-ping.com/11111111-2222-3333-4444-555555555555")
            await client.get("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin")
        try:
            raise RuntimeError("after a heartbeat")
        except RuntimeError:
            logging.getLogger("app").exception("Market poll failed")
        [event] = flushed(sent)
        urls = [b.get("data", {}).get("url") for b in event["breadcrumbs"]["values"]]
        assert "https://api.coingecko.com/api/v3/simple/price" in urls  # breadcrumbs are on
        assert "hc-ping.com" not in json.dumps(without_source(event))


class TestNothingPersonalOnRealPaths:
    """Paths the first review found: what the SDK collects around an error."""

    async def test_database_queries_leave_no_parameters(self, sent):
        from sqlalchemy import text
        from sqlalchemy.ext.asyncio import create_async_engine

        engine = create_async_engine("sqlite+aiosqlite://")
        async with engine.begin() as conn:
            await conn.execute(text("CREATE TABLE u (email TEXT UNIQUE, password TEXT)"))
            await conn.execute(
                text("INSERT INTO u VALUES (:e, :p)"), {"e": "zoe@example.com", "p": "$2b$12$hashhashhash"}
            )
            await conn.execute(text("SELECT * FROM u WHERE email = :e"), {"e": "zoe@example.com"})
        await engine.dispose()
        try:
            raise RuntimeError("after some queries")
        except RuntimeError:
            logging.getLogger("app").exception("Login failed")
        sent_text = everything_sent(sent)
        assert "SELECT * FROM u" in sent_text  # the queries are there, without their values
        assert "zoe@example.com" not in sent_text
        assert "$2b$12$hashhashhash" not in sent_text

    def test_the_access_log_line_is_not_sent(self, sent):
        # uvicorn logs each request with the visitor's IP (from X-Forwarded-For
        # in production) and the full query, encoded.
        access = logging.getLogger("uvicorn.access")
        level = access.level
        access.setLevel(logging.INFO)
        try:
            access.info(
                '%s - "%s %s HTTP/%s" %d',
                "203.0.113.9:51234", "GET", "/admin/users?query=bob%40example.com", "1.1", 500,
            )
        finally:
            access.setLevel(level)
        try:
            raise RuntimeError("admin search failed")
        except RuntimeError:
            logging.getLogger("app").exception("Search failed")
        sent_text = everything_sent(sent)
        assert "203.0.113.9" not in sent_text
        assert "bob" not in sent_text

    def test_percent_encoded_emails_are_masked_too(self):
        event = scrub_event({"message": "no account for bob%40example.com"}, {})
        assert event["message"] == "no account for [email]"


def test_database_errors_hide_their_parameters():
    from app.db.session import engine

    assert engine.sync_engine.hide_parameters is True


def test_a_long_message_without_an_email_is_scrubbed_quickly():
    # A long SQL error, say: the pattern must not backtrack over it (it took
    # seconds before its parts were bounded).
    import time

    message = "a" * 40_000
    start = time.perf_counter()
    assert scrub_event({"message": message}, {})["message"] == message
    assert time.perf_counter() - start < 1
