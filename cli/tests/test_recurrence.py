from datetime import date

import pytest

from hyvault.recurrence import next_occurrence

D = date.fromisoformat

TABLE = [
    ("daily", "2026-12-31", "2027-01-01"),
    ("weekdays", "2026-12-18", "2026-12-21"),  # Friday -> Monday
    ("weekdays", "2026-12-19", "2026-12-21"),  # Saturday -> Monday
    ("weekdays", "2026-12-21", "2026-12-22"),
    ("weekly:sun", "2026-12-20", "2026-12-27"),  # on a Sunday -> next Sunday
    ("weekly:mon", "2026-12-20", "2026-12-21"),
    ("weekly:fri", "2026-12-21", "2026-12-25"),
    ("monthly:15", "2026-12-14", "2026-12-15"),
    ("monthly:15", "2026-12-15", "2027-01-15"),
    ("monthly:31", "2027-01-31", "2027-02-28"),  # clamped to the month's last day
    ("monthly:31", "2028-01-31", "2028-02-29"),  # leap year
    ("monthly:31", "2027-02-28", "2027-03-31"),
    ("monthly:30", "2027-01-30", "2027-02-28"),
    ("monthly:first-sun", "2026-12-20", "2027-01-03"),
    ("monthly:first-sun", "2026-12-01", "2026-12-06"),
    ("monthly:first-sun", "2026-12-06", "2027-01-03"),
    ("monthly:last-fri", "2026-12-20", "2026-12-25"),
    ("monthly:last-fri", "2026-12-25", "2027-01-29"),
    ("monthly:last-sun", "2027-02-01", "2027-02-28"),
    ("yearly:04-30", "2026-12-20", "2027-04-30"),
    ("yearly:04-30", "2027-04-29", "2027-04-30"),
    ("yearly:04-30", "2027-04-30", "2028-04-30"),
    ("yearly:12-31", "2026-12-31", "2027-12-31"),
    ("yearly:02-29", "2027-03-01", "2028-02-29"),
    ("yearly:02-29", "2028-02-29", "2029-02-28"),  # non-leap year: the 28th
    ("every:10d", "2026-12-25", "2027-01-04"),
    ("every:1d", "2028-02-28", "2028-02-29"),
]


@pytest.mark.parametrize("rule, after, expected", TABLE)
def test_next_occurrence(rule, after, expected):
    assert next_occurrence(rule, D(after)) == D(expected)


@pytest.mark.parametrize("rule", ["hourly", "weekly:xyz", "monthly:second-sun", "yearly:13-01", "every:d", ""])
def test_unknown_rule(rule):
    with pytest.raises(ValueError):
        next_occurrence(rule, D("2026-12-20"))
