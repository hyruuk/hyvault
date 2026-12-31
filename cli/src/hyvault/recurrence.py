"""Next occurrence of a recurring task (rules listed in files/rules.md)."""

from __future__ import annotations

import calendar
from datetime import date, timedelta

DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]


def _months(start: date):
    y, m = start.year, start.month
    for _ in range(25):
        yield y, m
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def _day_in_month(y: int, m: int, day: int) -> date:
    """Day `day` of the month, clamped to its last day (monthly:31 in February -> the 28th/29th)."""
    return date(y, m, min(day, calendar.monthrange(y, m)[1]))


def _nth_weekday(y: int, m: int, which: str, dow: int) -> date:
    days = [d for d in range(1, calendar.monthrange(y, m)[1] + 1) if date(y, m, d).weekday() == dow]
    return date(y, m, days[0] if which == "first" else days[-1])


def next_occurrence(rule: str, after: date) -> date:
    """First date strictly after `after` that matches the rule."""
    kind, _, arg = rule.partition(":")
    try:
        if rule == "daily":
            return after + timedelta(days=1)
        if rule == "weekdays":
            d = after + timedelta(days=1)
            while d.weekday() >= 5:
                d += timedelta(days=1)
            return d
        if kind == "weekly":
            return after + timedelta(days=(DAYS.index(arg) - after.weekday() - 1) % 7 + 1)
        if kind == "every" and arg.endswith("d"):
            return after + timedelta(days=int(arg[:-1]))
        if kind == "monthly" and arg.isdigit():
            return next(d for y, m in _months(after) if (d := _day_in_month(y, m, int(arg))) > after)
        if kind == "monthly":
            which, _, day = arg.partition("-")
            if which in ("first", "last"):
                dow = DAYS.index(day)
                return next(d for y, m in _months(after) if (d := _nth_weekday(y, m, which, dow)) > after)
        if kind == "yearly":
            month, day = (int(x) for x in arg.split("-"))
            return next(d for y in (after.year, after.year + 1) if (d := _day_in_month(y, month, day)) > after)
    except (ValueError, StopIteration):
        pass
    raise ValueError(f"unknown recurrence rule: {rule!r}")
