"""Employment letters. A letter is kept exactly as the household created it.

When a detail changes later, the old letter stays and the app says that a new
one is needed. Before the first letter the page shows a preview, clearly
marked as not created yet.
"""

import uuid

from sqlalchemy.orm import Session

from app.core.constants import EmploymentStatus
from app.core.dates import business_today
from app.models import Employment, EmploymentLetter, Profile
from app.models.base import utcnow
from app.repositories.employment import EmploymentRepository
from app.schemas.employment import EmploymentLetterOut, LetterContent
from app.services import salary_calc, schedules, work_records
from app.services.employment import (
    current_arrangement,
    get_employer_employment,
    get_party_employment,
    reference_for,
)
from app.services.notifications import notify, notify_once


def content(db: Session, employment: Employment) -> LetterContent:
    """The letter as it would be written now."""
    repo = EmploymentRepository(db)
    worker_profile, _ = repo.worker_party(employment.worker_id)
    employer_profile, employer, society = repo.employer_party(employment.employer_id)
    arrangement = current_arrangement(employment, repo.arrangements(employment.id))
    return LetterContent(
        reference=reference_for("EMP", employment.id),
        generated_at=utcnow(),
        status=employment.status,
        worker_name=worker_profile.full_name,
        employer_name=employer_profile.full_name,
        household_name=employer.household_name,
        household_address=employer.household_address,
        society_name=society.society_name if society else None,
        city=society.city if society else None,
        work_description=employment.work_description,
        work_schedule=employment.work_schedule,
        schedule=schedules.schedule_out(schedules.current_schedule(db, employment)),
        payment_day=employment.payment_day,
        start_date=employment.start_date,
        end_date=employment.end_date,
        monthly_salary=salary_calc.money(arrangement.monthly_amount) if arrangement else None,
        salary_effective_from=arrangement.effective_from if arrangement else None,
        employer_confirmed_at=employment.employer_confirmed_at,
        worker_acknowledged_at=employment.worker_acknowledged_at,
    )


def letter(db: Session, profile: Profile, employment_id: uuid.UUID, *, preview: bool = False) -> EmploymentLetterOut:
    """The newest letter. Without one (or as a preview for the household): how it would look now."""
    employment = get_party_employment(db, profile, employment_id)
    latest = work_records.latest_letter(db, employment.id)
    if latest is None or (preview and profile.id == employment.employer_id):
        return EmploymentLetterOut(**content(db, employment).model_dump(), issued_at=None, is_current=False)
    return EmploymentLetterOut(
        **latest.content, issued_at=latest.issued_at, is_current=work_records.letter_is_current(employment, latest)
    )


def create(db: Session, employer: Profile, employment_id: uuid.UUID) -> EmploymentLetterOut:
    employment = get_employer_employment(db, employer, employment_id, lock=True)
    latest = work_records.latest_letter(db, employment.id)
    if not work_records.letter_is_current(employment, latest):
        latest = EmploymentLetter(
            employment_id=employment.id,
            content=content(db, employment).model_dump(mode="json"),
            issued_by=employer.id,
            issued_at=utcnow(),
        )
        db.add(latest)
        notify(
            db,
            employment.worker_id,
            "letter_created",
            {"employer_name": employer.full_name},
            f"/documents/employment/{employment.id}/letter",
        )
        db.commit()
    return letter(db, employer, employment_id)


def ask_for(db: Session, worker: Profile, employment_id: uuid.UUID) -> None:
    """The worker needs the letter. The household is told once a day at most."""
    employment = get_party_employment(db, worker, employment_id)
    if work_records.letter_is_current(employment, work_records.latest_letter(db, employment.id)):
        return
    notify_once(
        db,
        employment.employer_id,
        "letter_requested",
        {"worker_name": worker.full_name},
        f"/documents/employment/{employment.id}/letter",
        f"letter_requested:{employment.id}:{business_today().isoformat()}",
    )


def to_create(db: Session, employments: list[Employment], with_salary: set[uuid.UUID]) -> list[Employment]:
    """Jobs whose letter is missing or out of date. Without a salary there is nothing useful to write yet."""
    return [
        employment
        for employment in employments
        if (employment.id in with_salary)
        and (employment.status == EmploymentStatus.ACTIVE.value or employment.ended_at is not None)
        and not work_records.letter_is_current(employment, work_records.latest_letter(db, employment.id))
    ]
