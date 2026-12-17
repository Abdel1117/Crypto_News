"""Tells Healthchecks.io that a background task has just done its job.

It works by absence: when the signal stops coming, Healthchecks.io sends an
email. A task that fails, hangs or never starts is noticed the same way.
"""

import logging

import httpx

logger = logging.getLogger(__name__)

PING_TIMEOUT = 10.0  # seconds


async def ping(url: str) -> None:
    """Sends the signal; does nothing without a URL. A failure is only logged: the
    task being watched must not suffer from the one watching it."""
    if not url:
        return
    try:
        async with httpx.AsyncClient(timeout=PING_TIMEOUT) as client:
            (await client.get(url)).raise_for_status()
    except (httpx.HTTPError, httpx.InvalidURL) as exc:
        # Only the type: the message holds the URL, and whoever knows it can send
        # false signals.
        logger.warning("Heartbeat could not be sent: %s", type(exc).__name__)
