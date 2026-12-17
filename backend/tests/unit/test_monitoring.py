"""What leaves for Sentry: never an email address, a token or a heartbeat address."""

import pytest

from app.core import monitoring
from app.core.monitoring import (
    RATE_LIMIT_SECONDS,
    OncePerWindow,
    error_key,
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
