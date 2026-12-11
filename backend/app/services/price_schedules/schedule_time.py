"""When a scheduled price email is next due.

A schedule keeps its local time and its time zone, never a fixed UTC time: 10:00
in Paris is 09:00 UTC in winter and 08:00 UTC in summer.
"""

from datetime import datetime, time, timedelta, timezone
from functools import cache
from zoneinfo import ZoneInfo, available_timezones


def next_occurrence(
    after: datetime, hour: int, minute: int, weekday: int | None, tz: str
) -> datetime:
    """The first UTC instant strictly after `after` that falls at hour:minute in
    `tz`, on `weekday` (Monday = 0) for a weekly schedule.

    A local time skipped by a clock change (02:30 when clocks go forward) comes
    out one hour later; a local time that happens twice gives the first one.
    """
    zone = ZoneInfo(tz)
    today = after.astimezone(zone).date()
    # Eight days: a weekly schedule whose time already passed today is due in 7.
    for offset in range(8):
        day = today + timedelta(days=offset)
        if weekday is not None and day.weekday() != weekday:
            continue
        candidate = datetime.combine(day, time(hour, minute), tzinfo=zone).astimezone(timezone.utc)
        if candidate > after:
            return candidate
    raise ValueError("no occurrence within a week")  # unreachable for valid input


@cache
def _known_timezones() -> frozenset[str]:
    return frozenset(available_timezones())


def is_valid_timezone(name: str) -> bool:
    return name in _known_timezones()
