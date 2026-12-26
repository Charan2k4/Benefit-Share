"""What both sides agree on about one job, and what was changed or questioned.

A job is entered by the household and confirmed by the worker. It is never
called confirmed because only one side says so:

    waiting     somebody still has to look at it (`waiting_for` says who)
    confirmed   both sides agreed
    disputed    the worker said that a detail is not right

This module only reads and adds rows. It does not import the employment
service, so every other service can use it.
"""

import uuid
from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.constants import EmploymentField, EmploymentStatus, EndedBy, ProposalStatus, QuestionStatus, Role
from app.core.dates import to_business
from app.models import (
    Employment,
    EmploymentChange,
    EmploymentLetter,
    EmploymentQuestion,
    Profile,
    ScheduleChangeRequest,
)


@dataclass(frozen=True)
class Agreement:
    state: str  # waiting, confirmed or disputed
    entered_by: str  # worker or employer
    waiting_for: str | None = None  # worker or employer


def role_in(profile: Profile, employment: Employment) -> Role:
    return Role.EMPLOYER if profile.id == employment.employer_id else Role.WORKER


def other_side(role: Role) -> Role:
    return Role.WORKER if role is Role.EMPLOYER else Role.EMPLOYER


def page(employment: Employment, reader: Role) -> str:
    """The page of this job for one of its two sides."""
    return f"/{'worker/work' if reader is Role.WORKER else 'employer/workers'}/{employment.id}"


def person(employment: Employment, role: Role) -> uuid.UUID:
    return employment.worker_id if role is Role.WORKER else employment.employer_id


# --------------------------------------------------------------------------- questions
def open_questions(db: Session, employment_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[EmploymentQuestion]]:
    found: dict[uuid.UUID, list[EmploymentQuestion]] = {employment_id: [] for employment_id in employment_ids}
    if employment_ids:
        rows = db.scalars(
            select(EmploymentQuestion)
            .where(
                EmploymentQuestion.employment_id.in_(employment_ids),
                EmploymentQuestion.status == QuestionStatus.OPEN.value,
            )
            .order_by(EmploymentQuestion.created_at)
        )
        for row in rows:
            found[row.employment_id].append(row)
    return found


def agreement(employment: Employment, has_open_question: bool) -> Agreement:
    ended = employment.status == EmploymentStatus.ENDED.value
    entered_by = employment.ended_by if ended and employment.ended_by == EndedBy.WORKER.value else Role.EMPLOYER.value
    if has_open_question:
        return Agreement("disputed", entered_by, Role.EMPLOYER.value)
    # `ended_at` is empty for work that ended before the other side was asked.
    if ended and employment.ended_at is not None and employment.end_confirmed_at is None:
        if employment.ended_by in (Role.WORKER.value, Role.EMPLOYER.value):
            return Agreement("waiting", entered_by, other_side(Role(employment.ended_by)).value)
    if employment.worker_acknowledged_at is None:
        return Agreement("waiting", entered_by, Role.WORKER.value)
    return Agreement("confirmed", entered_by)


# --------------------------------------------------------------------------- changes
def log_change(db: Session, employment: Employment, field: EmploymentField, old: object, new: object, by: Role) -> None:
    """Keep the old value beside the new one. Adds to the caller's transaction."""

    def words(value: object) -> str | None:
        if value is None:
            return None
        return value.isoformat() if isinstance(value, date) else str(value)

    db.add(
        EmploymentChange(
            employment_id=employment.id,
            field=field.value,
            old_value=words(old),
            new_value=words(new),
            changed_by=by.value,
        )
    )


# --------------------------------------------------------------------------- letters
def latest_letter(db: Session, employment_id: uuid.UUID) -> EmploymentLetter | None:
    return db.scalar(
        select(EmploymentLetter)
        .where(EmploymentLetter.employment_id == employment_id)
        .order_by(EmploymentLetter.issued_at.desc())
        .limit(1)
    )


def details_changed_at(employment: Employment) -> datetime:
    """When something that is written in the letter changed last."""
    moments = [employment.employer_confirmed_at, employment.ended_at, employment.end_confirmed_at]
    return max(to_business(moment) for moment in moments if moment is not None)


def letter_is_current(employment: Employment, letter: EmploymentLetter | None) -> bool:
    return letter is not None and to_business(letter.issued_at) >= details_changed_at(employment)


# --------------------------------------------------------------------------- new working times
def waiting_proposal(db: Session, employment_id: uuid.UUID) -> ScheduleChangeRequest | None:
    return db.scalar(
        select(ScheduleChangeRequest).where(
            ScheduleChangeRequest.employment_id == employment_id,
            ScheduleChangeRequest.status == ProposalStatus.PENDING.value,
        )
    )
