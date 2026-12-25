"""Time filters and ISO week helpers. All dates are UTC (profiles have no time zone yet)."""

from datetime import UTC, date, datetime, timedelta
from enum import StrEnum


class TimeRange(StrEnum):
    D7 = "7d"
    D30 = "30d"
    D90 = "90d"
    M6 = "6m"
    Y1 = "1y"
    ALL = "all"


RANGE_DAYS: dict[TimeRange, int] = {
    TimeRange.D7: 7,
    TimeRange.D30: 30,
    TimeRange.D90: 90,
    TimeRange.M6: 182,
    TimeRange.Y1: 365,
}


def utcnow() -> datetime:
    return datetime.now(UTC)


def utc_today() -> date:
    return utcnow().date()


def client_today(device_date: date | None) -> date:
    """The user's calendar date: the one their device sent, or the UTC date without one.

    Every time zone is within a day of UTC, so a date further away is a wrong clock (or a
    made-up value) and the UTC date is used instead.
    """
    today = utc_today()
    if device_date is not None and abs((device_date - today).days) <= 1:
        return device_date
    return today


def range_start(time_range: TimeRange, now: datetime) -> datetime | None:
    """Start of the window (inclusive), or None for all time."""
    days = RANGE_DAYS.get(time_range)
    return None if days is None else now - timedelta(days=days)


def to_utc_date(moment: datetime) -> date:
    return moment.astimezone(UTC).date() if moment.tzinfo else moment.date()


def week_start(day: date) -> date:
    """Monday of the ISO week containing `day`."""
    return day - timedelta(days=day.weekday())


def week_starts(first: date, last: date) -> list[date]:
    """Every ISO week start from the week of `first` to the week of `last`, inclusive."""
    current, end = week_start(first), week_start(last)
    weeks: list[date] = []
    while current <= end:
        weeks.append(current)
        current += timedelta(days=7)
    return weeks


def weeks_in_window(start: datetime | None, now: datetime, first_activity: datetime | None) -> float:
    """Length of the window in weeks (days / 7), used for per-week averages. At least 1.

    For all time the window starts at the first activity.
    """
    begin = start or first_activity
    if begin is None:
        return 1.0
    return max(1.0, (now - begin).total_seconds() / 86400 / 7)
