"""Shared rules for records that people enter with a form."""

from datetime import date, timedelta

from sqlalchemy import Select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.dates import business_today
from app.core.errors import ConflictError, ValidationFailedError

YEARS_BACK = 2


def require_recent(day: date) -> None:
    """Not in the future (one day of tolerance for other time zones) and not a mistyped year."""
    today = business_today()
    if day > today + timedelta(days=1):
        raise ValidationFailedError("The date cannot be in the future.", code="future_date")
    if day < today - timedelta(days=365 * YEARS_BACK):
        raise ValidationFailedError("Choose a day in the last two years.", code="older_than_two_years")


def save_once(db: Session, record, existing: Select):
    """Commit a new record. If the same form was sent twice, return the first one (found by `existing`)."""
    db.add(record)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        first = db.scalar(existing)
        if first is None:
            raise ConflictError("This record conflicts with an existing one.", code="duplicate_record") from exc
        return first
    db.refresh(record)
    return record
