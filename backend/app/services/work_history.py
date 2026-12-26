"""The worker's whole working life in one list, and the history of a single job.

Work from the app and earlier work that the worker wrote down stand side by
side, but the second kind is always marked as the worker's own words.
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.constants import ProposalStatus, QuestionStatus, Role
from app.core.dates import business_today, month_end, month_start, parse_month, to_business
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.models import (
    ConnectionRequest,
    Employment,
    EmploymentChange,
    EmploymentLetter,
    EmploymentQuestion,
    PastJob,
    Profile,
    ScheduleChangeRequest,
)
from app.models.base import utcnow
from app.repositories.employment import EmploymentRepository
from app.schemas.employment import PastJobCreate, PastJobOut, TimelineEntry, WorkHistoryEntry
from app.services import schedules, work_records
from app.services.employment import get_party_employment
from app.services.placement_events import household_label
from app.services.salary_calc import money

MAX_PAST_JOBS = 30


# --------------------------------------------------------------------------- all jobs of a worker
def past_jobs(db: Session, worker_id: uuid.UUID) -> list[PastJob]:
    return list(
        db.scalars(
            select(PastJob)
            .where(PastJob.worker_id == worker_id, PastJob.removed_at.is_(None))
            .order_by(PastJob.start_month.desc(), PastJob.created_at)
        )
    )


def all_jobs(db: Session, worker: Profile) -> list[WorkHistoryEntry]:
    """Newest first."""
    repo = EmploymentRepository(db)
    jobs = repo.employments_for_worker(worker.id)
    questions = work_records.open_questions(db, [job.id for job in jobs])
    entries = []
    for job in jobs:
        _, _, society = repo.employer_party(job.employer_id)
        agreement = work_records.agreement(job, bool(questions[job.id]))
        entries.append(
            WorkHistoryEntry(
                id=job.id,
                source="employment",
                household=household_label(db, job.employer_id),
                city=society.city if society else None,
                work_description=job.work_description,
                start_date=job.start_date,
                end_date=job.end_date,
                entered_by=agreement.entered_by,
                state=agreement.state,
                waiting_for=agreement.waiting_for,
            )
        )
    entries += [
        WorkHistoryEntry(
            id=job.id,
            source="past_job",
            household=job.household,
            city=job.city,
            work_description=job.work_description,
            start_date=job.start_month,
            end_date=month_end(job.end_month),
            entered_by=Role.WORKER.value,
            state="own",
            waiting_for=None,
        )
        for job in past_jobs(db, worker.id)
    ]
    return sorted(entries, key=lambda entry: (entry.end_date is None, entry.start_date), reverse=True)


def add_past_job(db: Session, worker: Profile, data: PastJobCreate) -> PastJobOut:
    start, end = parse_month(data.start_month), parse_month(data.end_month)
    if end < start:
        raise ValidationFailedError("The last month cannot be before the first month.", code="months_in_wrong_order")
    if end > month_start(business_today()):
        raise ValidationFailedError("Choose this month or an earlier one.", code="month_in_future")
    count = db.scalar(select(func.count()).where(PastJob.worker_id == worker.id, PastJob.removed_at.is_(None)))
    if count >= MAX_PAST_JOBS:
        raise ConflictError("You can write down 30 earlier jobs.", code="too_many_past_jobs")
    job = PastJob(
        worker_id=worker.id,
        household=data.household,
        city=data.city,
        work_description=data.work_description,
        start_month=start,
        end_month=end,
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    return PastJobOut.model_validate(job)


def remove_past_job(db: Session, worker: Profile, job_id: uuid.UUID) -> None:
    job = db.get(PastJob, job_id)
    if job is None or job.worker_id != worker.id:
        raise NotFoundError("This job was not found.", code="past_job_not_found")
    if job.removed_at is None:
        job.removed_at = utcnow()
        db.commit()


# --------------------------------------------------------------------------- the history of one job
def timeline(db: Session, profile: Profile, employment_id: uuid.UUID) -> list[TimelineEntry]:
    """Every step both sides may see, newest first. Never anything about another home."""
    job = get_party_employment(db, profile, employment_id)
    entries: list[TimelineEntry] = []

    def add(at, kind: str, by: str | None, **params: str | None) -> None:
        if at is not None:
            entries.append(TimelineEntry(at=to_business(at), kind=kind, by=by, params=params))

    request = db.get(ConnectionRequest, job.connection_request_id) if job.connection_request_id else None
    if request is not None:
        add(request.created_at, "asked_to_join", "worker")
    add(job.created_at, "approved", "employer", start_date=_first_value(db, job, "start_date"))
    for arrangement in EmploymentRepository(db).arrangements(job.id):
        month = arrangement.effective_from.isoformat()
        add(
            arrangement.created_at, "salary_set", "employer", amount=str(money(arrangement.monthly_amount)), month=month
        )
    changes = db.scalars(select(EmploymentChange).where(EmploymentChange.employment_id == job.id))
    for change in changes:
        add(
            change.created_at,
            f"changed_{change.field}",
            change.changed_by,
            old_value=change.old_value,
            new_value=change.new_value,
        )
    _schedule_steps(db, job, add)
    for question in db.scalars(select(EmploymentQuestion).where(EmploymentQuestion.employment_id == job.id)):
        add(question.created_at, "question_asked", "worker", topic=question.topic, note=question.message)
        if question.closed_at is not None:
            by = "worker" if question.status == QuestionStatus.WITHDRAWN.value else "employer"
            add(question.closed_at, f"question_{question.status}", by, topic=question.topic, note=question.answer)
    for letter in db.scalars(select(EmploymentLetter).where(EmploymentLetter.employment_id == job.id)):
        add(letter.issued_at, "letter_created", "employer")
    add(job.worker_acknowledged_at, "details_confirmed", "worker")
    if job.end_date is not None:
        by = job.ended_by if job.ended_by in ("worker", "employer") else None
        add(job.ended_at, "ended", by, end_date=job.end_date.isoformat(), note=job.ended_reason)
    if job.end_confirmed_at is not None and job.ended_by in ("worker", "employer"):
        add(job.end_confirmed_at, "end_confirmed", work_records.other_side(Role(job.ended_by)).value)
    return sorted(entries, key=lambda entry: entry.at, reverse=True)


def _first_value(db: Session, job: Employment, field: str) -> str:
    """The value when the job was approved, before any correction."""
    first = db.scalar(
        select(EmploymentChange.old_value)
        .where(EmploymentChange.employment_id == job.id, EmploymentChange.field == field)
        .order_by(EmploymentChange.created_at)
        .limit(1)
    )
    return first or getattr(job, field).isoformat()


def _schedule_steps(db: Session, job: Employment, add) -> None:
    changes = list(db.scalars(select(ScheduleChangeRequest).where(ScheduleChangeRequest.employment_id == job.id)))
    agreed = {change.schedule_id for change in changes}
    for schedule in schedules.schedules_for(db, [job.id])[job.id]:
        if schedule.id not in agreed:
            add(schedule.created_at, "times_set", "employer", from_date=schedule.effective_from.isoformat())
    for change in changes:
        add(change.created_at, "times_suggested", change.proposed_by, from_date=change.effective_from.isoformat())
        if change.decided_at is not None:
            other = work_records.other_side(Role(change.proposed_by)).value
            by = change.proposed_by if change.status == ProposalStatus.CANCELLED.value else other
            add(change.decided_at, f"times_{change.status}", by, note=change.answer)
