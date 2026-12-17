"""What the API sends to Sentry, and what it never sends.

Sentry is told to collect neither request data nor local variables (see
init_sentry). What can still slip through is filtered here: an email address in
an error message (an SMTP refusal quotes the recipient, a database error the
duplicate value), a query string, and the Healthchecks.io addresses, which
whoever knows can use to send false signals.
"""

import logging
import re
import time
from collections.abc import Callable
from urllib.parse import urlsplit

import sentry_sdk
from sentry_sdk.integrations.logging import LoggingIntegration, ignore_logger_for_events

# "@" or its URL encoding, "%40": the admin's account search sends one. Each
# part is bounded (to the lengths an address allows), or the pattern would
# backtrack over a long message without an address, for seconds.
EMAIL = re.compile(r"[\w.+-]{1,64}(?:@|%40)[\w-]{1,63}(?:\.[\w-]{1,63}){1,8}")
EMAIL_MASK = "[email]"
HEARTBEAT_HOST = "hc-ping.com"

# An alert to an address the SMTP server refuses fails again every 10 minutes:
# the same error is sent once an hour at most, so it can't use up the free
# plan's 5,000 errors a month on its own.
RATE_LIMIT_SECONDS = 3600


def mask_emails(value):
    return EMAIL.sub(EMAIL_MASK, value) if isinstance(value, str) else value


def strip_query(url: str) -> str:
    """The URL without what follows "?" or "#": email links carry a token there."""
    return url.split("#", 1)[0].split("?", 1)[0]


class OncePerWindow:
    """Lets each key through once per `seconds`."""

    def __init__(self, seconds: float, clock: Callable[[], float] = time.monotonic) -> None:
        self.seconds = seconds
        self.clock = clock
        self._last: dict[str, float] = {}

    def __len__(self) -> int:
        return len(self._last)

    def allows(self, key: str) -> bool:
        now = self.clock()
        # Forget what can't block anything any more, so the dict stays small.
        self._last = {k: t for k, t in self._last.items() if now - t < self.seconds}
        if key in self._last:
            return False
        self._last[key] = now
        return True


_limiter = OncePerWindow(RATE_LIMIT_SECONDS)


def error_key(event: dict) -> str:
    """What makes two events the same error: the log line's template (not its
    arguments, such as an alert's id), else the exception's type and place."""
    values = (event.get("exception") or {}).get("values") or []
    last = values[-1] if values else {}
    template = (event.get("logentry") or {}).get("message")
    if template:
        # With the exception's type: a log line that catches everything must
        # not let one recurring error hide a new one.
        return f"log:{event.get('logger')}:{template}:{last.get('type')}"
    if values:
        # The last frame of the app's own code: the last frame of all is often
        # a library's, the same for every database error, say.
        frames = (last.get("stacktrace") or {}).get("frames") or [{}]
        place = next((f for f in reversed(frames) if f.get("in_app")), frames[-1])
        return f"exception:{last.get('type')}:{place.get('module')}:{place.get('function')}"
    return f"message:{event.get('message')}"


def scrub_event(event: dict, _hint: dict) -> dict | None:
    """Sentry's before_send: masks what is personal, and drops an error already
    sent within the hour."""
    for value in (event.get("exception") or {}).get("values") or []:
        value["value"] = mask_emails(value.get("value"))
    logentry = event.get("logentry")
    if logentry:
        for field in ("message", "formatted"):
            if field in logentry:
                logentry[field] = mask_emails(logentry[field])
        if isinstance(logentry.get("params"), list):
            logentry["params"] = [mask_emails(p) for p in logentry["params"]]
    if "message" in event:
        event["message"] = mask_emails(event["message"])
    request = event.get("request")
    if request and request.get("url"):
        request["url"] = strip_query(request["url"])
    if not _limiter.allows(error_key(event)):
        return None
    return event


def scrub_breadcrumb(crumb: dict, _hint: dict) -> dict | None:
    """Sentry's before_breadcrumb: the trail of what happened before an error."""
    data = crumb.get("data")
    if isinstance(data, dict) and isinstance(data.get("url"), str):
        if urlsplit(data["url"]).hostname == HEARTBEAT_HOST:
            return None
        data["url"] = strip_query(data["url"])
        data.pop("http.query", None)
        data.pop("http.fragment", None)
    if isinstance(data, dict):
        # The values of an SQL query (emails, password hashes): turned off in
        # init_sentry, removed here again in case a default changes.
        data.pop("db.params", None)
    if "message" in crumb:
        crumb["message"] = mask_emails(crumb["message"])
    return crumb


def init_sentry(dsn: str, environment: str, transport=None) -> bool:
    """Starts error reporting; without a DSN, does nothing and returns False.

    Errors only: no tracing, no logs, no profiling. Nothing about the request
    is collected but its method and its URL (without its query), and no local
    variables, which hold passwords at sign-up.
    """
    if not dsn:
        return False
    # uvicorn's line for each request holds the visitor's IP (taken from
    # X-Forwarded-For in production) and the full query; httpx's names the
    # URLs it calls, Healthchecks.io's secret ones included. Neither may become
    # a breadcrumb.
    for name in ("uvicorn.access", "httpx"):
        ignore_logger_for_events(name)
    sentry_sdk.init(
        dsn=dsn,
        environment=environment,
        transport=transport,
        # The loops report their failures with logger.exception: since SDK 3,
        # log records only become errors when asked.
        integrations=[LoggingIntegration(event_level=logging.ERROR)],
        data_collection={
            "stack_frame_variables": False,
            "http_bodies": [],
            "cookies": {"mode": "off"},
            "http_headers": {"request": {"mode": "off"}},
            "url_query_params": {"mode": "off"},
            "user_info": False,
            # SQL queries are kept as breadcrumbs, but not their values.
            "database_query_data": False,
        },
        max_request_body_size="never",
        before_send=scrub_event,
        before_breadcrumb=scrub_breadcrumb,
    )
    return True
