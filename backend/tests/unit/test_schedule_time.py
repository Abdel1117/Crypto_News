from datetime import datetime, timezone

import pytest

from app.services.price_schedules.schedule_time import is_valid_timezone, next_occurrence

P = "Europe/Paris"
NY = "America/New_York"


def utc(*parts: int) -> datetime:
    return datetime(*parts, tzinfo=timezone.utc)


# Expected values checked by hand against zoneinfo: Paris is UTC+1 in winter and
# UTC+2 in summer, New York UTC-5 and UTC-4. 2026-12-10 is a Thursday.
@pytest.mark.parametrize(
    "after,hour,minute,weekday,tz,expected",
    [
        (utc(2026, 12, 10, 8, 0), 10, 0, None, P, utc(2026, 12, 10, 9, 0)),  # same day, winter
        (utc(2026, 12, 10, 9, 0), 10, 0, None, P, utc(2026, 12, 11, 9, 0)),  # strictly after
        (utc(2026, 7, 10, 7, 0), 10, 0, None, P, utc(2026, 7, 10, 8, 0)),  # summer
        (utc(2026, 3, 28, 9, 30), 10, 0, None, P, utc(2026, 3, 29, 8, 0)),  # across spring change
        (utc(2026, 10, 24, 8, 30), 10, 0, None, P, utc(2026, 10, 25, 9, 0)),  # across autumn change
        (utc(2026, 12, 10, 12, 0), 8, 30, 0, P, utc(2026, 12, 14, 7, 30)),  # Thursday -> Monday
        (utc(2026, 12, 14, 8, 0), 8, 30, 0, P, utc(2026, 12, 21, 7, 30)),  # Monday, hour passed
        (utc(2026, 12, 10, 12, 0), 10, 0, None, NY, utc(2026, 12, 10, 15, 0)),
        (utc(2026, 3, 7, 16, 0), 10, 0, None, NY, utc(2026, 3, 8, 14, 0)),  # US change, 8 March
        (utc(2026, 3, 29, 0, 0), 2, 30, None, P, utc(2026, 3, 29, 1, 30)),  # 02:30 doesn't exist: 03:30 local
        (utc(2026, 3, 29, 1, 30), 2, 30, None, P, utc(2026, 3, 30, 0, 30)),  # ...and isn't sent twice
        (utc(2026, 10, 25, 0, 0), 2, 30, None, P, utc(2026, 10, 25, 0, 30)),  # ambiguous: the first one
        (utc(2026, 10, 25, 0, 30), 2, 30, None, P, utc(2026, 10, 26, 1, 30)),  # ...only once
    ],
)
def test_next_occurrence(after, hour, minute, weekday, tz, expected):
    assert next_occurrence(after, hour, minute, weekday, tz) == expected


def test_next_occurrence_is_in_utc():
    result = next_occurrence(utc(2026, 12, 10, 8, 0), 10, 0, None, P)
    assert result.tzinfo == timezone.utc


@pytest.mark.parametrize("name", ["Europe/Paris", "UTC", "Asia/Calcutta"])
def test_known_time_zones_are_valid(name):
    assert is_valid_timezone(name) is True


@pytest.mark.parametrize("name", ["", "Mars/Olympus", "../etc/passwd"])
def test_unknown_time_zones_are_refused(name):
    assert is_valid_timezone(name) is False

