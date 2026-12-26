"""Employment Passport: a worker's confirmed work in one place, for a new household.

* Only the worker can make a link. It ends by itself and can be switched off.
* The worker chooses the jobs and details for every link. Nothing else is shown.
* Work that only the worker wrote down is marked as such.
* Salary is left out unless the worker chooses to show it for that link.
* Attendance details, payments, savings, schemes and phone numbers are never part of it.
* A wrong, old or switched-off link always gives the same answer.
"""

import uuid
from collections.abc import Collection
from datetime import date, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.constants import AccountStatus, AttendanceStatus, Role
from app.core.dates import business_today, month_end, to_business
from app.core.errors import NotFoundError
from app.models import AttendanceRecord, Employment, PassportShare, Profile
from app.models.base import utcnow
from app.repositories.employment import EmploymentRepository
from app.schemas.passport import (
    Passport,
    PassportChoice,
    PassportJob,
    PassportShareCreate,
    PassportShareCreated,
    PassportShareOut,
)
from app.services import work_history, work_records
from app.services.employment import current_salary, reference_for
from app.services.invitations import as_aware, generate_token, hash_token
from app.services.placement_events import household_label
from app.services.profiles import get_worker_details
from app.services.rate_limits import limit_action
from app.services.salary_calc import last_salary_day

DAYS_PER_MONTH = 365.25 / 12
SECTIONS = ("location", "about", "attendance")


def _days_confirmed(db: Session, jobs: list[Employment]) -> dict[uuid.UUID, int]:
    rows = db.execute(
        select(AttendanceRecord.employment_id, func.count(AttendanceRecord.work_date.distinct()))
        .where(
            AttendanceRecord.employment_id.in_([job.id for job in jobs]),
            AttendanceRecord.status == AttendanceStatus.CONFIRMED.value,
        )
        .group_by(AttendanceRecord.employment_id)
    )
    return {employment_id: days for employment_id, days in rows}


def whole_months(periods: list[tuple[date, date]]) -> int:
    """Whole months covered by (first day, last day) periods. Never rounded up; days with two homes count once."""
    blocks: list[tuple[date, date]] = []
    for start, end in sorted((first, last + timedelta(days=1)) for first, last in periods):
        if blocks and start <= blocks[-1][1]:
            blocks[-1] = (blocks[-1][0], max(blocks[-1][1], end))
        else:
            blocks.append((start, end))
    months, days_left = 0, 0.0
    for start, end in blocks:
        whole = (end.year - start.year) * 12 + end.month - start.month - (end.day < start.day)
        months += whole
        days_left += (end - start).days - whole * DAYS_PER_MONTH
    return months + int(days_left / DAYS_PER_MONTH)


def passport(
    db: Session,
    worker: Profile,
    *,
    include_salary: bool,
    sections: Collection[str] = SECTIONS,
    job_ids: Collection[uuid.UUID] | None = None,
) -> Passport:
    """`job_ids` None: every job, also the ones that only the worker wrote down."""
    today = business_today()
    repo = EmploymentRepository(db)

    def chosen(job_id: uuid.UUID) -> bool:
        return job_ids is None or job_id in job_ids

    jobs = [job for job in repo.employments_for_worker(worker.id) if job.start_date <= today and chosen(job.id)]
    days = _days_confirmed(db, jobs) if "attendance" in sections else None
    questions = work_records.open_questions(db, [job.id for job in jobs])
    details = get_worker_details(db, worker)

    def entry(job: Employment) -> PassportJob:
        _, _, society = repo.employer_party(job.employer_id)
        agreement = work_records.agreement(job, bool(questions[job.id]))
        return PassportJob(
            id=job.id,
            reference=reference_for("EMP", job.id),
            entered_by=agreement.entered_by,
            state=agreement.state,
            household=household_label(db, job.employer_id),
            city=society.city if society else None,
            work_description=job.work_description,
            start_date=job.start_date,
            end_date=job.end_date,
            confirmed_on=to_business(job.employer_confirmed_at).date(),
            worker_agreed=job.worker_acknowledged_at is not None,
            days_confirmed=days.get(job.id, 0) if days is not None else None,
            monthly_salary=current_salary(job, repo.arrangements(job.id)) if include_salary else None,
        )

    earlier = [
        PassportJob(
            id=job.id,
            reference=None,
            entered_by=Role.WORKER.value,
            state="own",
            household=job.household,
            city=job.city,
            work_description=job.work_description,
            start_date=job.start_month,
            end_date=month_end(job.end_month),
            confirmed_on=None,
            worker_agreed=True,
            days_confirmed=None,
            monthly_salary=None,
        )
        for job in work_history.past_jobs(db, worker.id)
        if chosen(job.id)
    ]
    return Passport(
        worker_name=worker.full_name,
        location=details.general_location if "location" in sections else None,
        about=details.profile_information if "about" in sections else None,
        phone_verified=worker.phone_verified,
        member_since=to_business(worker.created_at).date(),
        months_of_work=whole_months([(job.start_date, last_salary_day(job, today)) for job in jobs]),
        includes_salary=include_salary,
        jobs=[entry(job) for job in jobs] + earlier,
        expires_at=None,
    )


def preview(db: Session, worker: Profile, choice: PassportChoice) -> Passport:
    """Exactly what a link with this choice would show."""
    result = passport(
        db, worker, include_salary=choice.include_salary, sections=choice.sections, job_ids=set(choice.job_ids)
    )
    if len(result.jobs) != len(choice.job_ids):
        raise NotFoundError("This job was not found.", code="past_job_not_found")
    return result


# --------------------------------------------------------------------------- links
def _share_out(share: PassportShare) -> PassportShareOut:
    return PassportShareOut(
        id=share.id,
        shared_with=share.shared_with,
        includes_salary=share.includes_salary,
        sections=list(share.sections or []),
        jobs=len(share.jobs or []),
        created_at=share.created_at,
        expires_at=share.expires_at,
        revoked_at=share.revoked_at,
        works=_works(share),
        views=share.views,
        last_viewed_at=share.last_viewed_at,
    )


def _works(share: PassportShare) -> bool:
    return share.revoked_at is None and as_aware(share.expires_at) > utcnow()


def _app_jobs(db: Session, worker: Profile) -> set[uuid.UUID]:
    return {job.id for job in EmploymentRepository(db).employments_for_worker(worker.id)}


def shares(db: Session, worker: Profile) -> list[PassportShareOut]:
    rows = db.scalars(
        select(PassportShare)
        .where(PassportShare.worker_id == worker.id)
        .order_by(PassportShare.created_at.desc())
        .limit(20)
    )
    return [_share_out(row) for row in rows]


def create_share(db: Session, worker: Profile, data: PassportShareCreate) -> PassportShareCreated:
    limit_action(db, "passport_share", worker.id, tries=30, minutes=24 * 60)
    preview(db, worker, data)  # only the worker's own jobs
    token = generate_token()
    share = PassportShare(
        worker_id=worker.id,
        token_hash=hash_token(token),
        shared_with=data.shared_with,
        includes_salary=data.include_salary,
        sections=list(data.sections),
        jobs=[str(job_id) for job_id in data.job_ids],
        expires_at=utcnow() + timedelta(days=data.days),
        views=0,
    )
    db.add(share)
    db.commit()
    return PassportShareCreated(**_share_out(share).model_dump(), token=token)


def stop_share(db: Session, worker: Profile, share_id: uuid.UUID) -> None:
    share = db.get(PassportShare, share_id)
    if share is None or share.worker_id != worker.id:
        raise NotFoundError("This link was not found.", code="passport_link_invalid")
    if share.revoked_at is None:
        share.revoked_at = utcnow()
        db.commit()


def open_share(db: Session, token: str) -> Passport:
    """What a person with the link sees, without logging in."""
    share = db.scalar(select(PassportShare).where(PassportShare.token_hash == hash_token(token)))
    worker = db.get(Profile, share.worker_id) if share and _works(share) else None
    if worker is None or worker.account_status != AccountStatus.ACTIVE.value:
        raise NotFoundError(
            "This link does not work any more. Ask the worker for a new one.", code="passport_link_invalid"
        )
    result = passport(
        db,
        worker,
        include_salary=share.includes_salary,
        # Links from before the worker could choose show the jobs from the app.
        sections=SECTIONS if share.sections is None else share.sections,
        job_ids=_app_jobs(db, worker) if share.jobs is None else {uuid.UUID(job_id) for job_id in share.jobs},
    )
    result.expires_at = share.expires_at
    db.execute(
        update(PassportShare)
        .where(PassportShare.id == share.id)
        .values(views=PassportShare.views + 1, last_viewed_at=utcnow())
    )
    db.commit()
    return result
