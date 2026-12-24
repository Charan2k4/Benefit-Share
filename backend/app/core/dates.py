"""Business-date helpers for salary months.

Salary is agreed per calendar month. A month is always represented by the
date of its first day (e.g. 2026-12-01 means "December 2026"), both in the
database (CHECK constraints enforce day = 1) and in the API ("2026-12").
"""

import re
from datetime import UTC, date, datetime, time, timedelta, timezone

from app.core.config import get_settings
from app.core.errors import ValidationFailedError

_MONTH_PATTERN = re.compile(r"^(\d{4})-(0[1-9]|1[0-2])$")


def business_today() -> date:
    """Today's date in the business timezone (IST unless configured)."""
    return business_now().date()


def business_now() -> datetime:
    """The current date and time in the business timezone."""
    return to_business(datetime.now(UTC))


def to_business(moment: datetime) -> datetime:
    if moment.tzinfo is None:  # SQLite (tests) returns times without a zone; they are UTC
        moment = moment.replace(tzinfo=UTC)
    return moment.astimezone(timezone(timedelta(minutes=get_settings().business_utc_offset_minutes)))


def at_business_time(day: date, clock: time) -> datetime:
    """That day at that wall-clock time, as an exact moment."""
    offset = timezone(timedelta(minutes=get_settings().business_utc_offset_minutes))
    return datetime.combine(day, clock, tzinfo=offset)


def month_end(month: date) -> date:
    return add_months(month_start(month), 1) - timedelta(days=1)


def month_start(value: date) -> date:
    return value.replace(day=1)


def add_months(month: date, count: int) -> date:
    index = month.year * 12 + (month.month - 1) + count
    return date(index // 12, index % 12 + 1, 1)


def parse_month(value: str) -> date:
    """'2026-12' -> date(2026, 12, 1). Raises a 422 for anything else."""
    match = _MONTH_PATTERN.match(value or "")
    if not match or not 2000 <= int(match.group(1)) <= 2100:
        raise ValidationFailedError("Choose a valid month (YYYY-MM).", code="invalid_month")
    return date(int(match.group(1)), int(match.group(2)), 1)


def format_month(month: date) -> str:
    return f"{month.year:04d}-{month.month:02d}"


def month_range(first: date, last: date) -> list[date]:
    """All month starts from first to last, inclusive (empty if last < first)."""
    months: list[date] = []
    current = month_start(first)
    end = month_start(last)
    while current <= end:
        months.append(current)
        current = add_months(current, 1)
    return months
