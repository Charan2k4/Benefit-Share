"""Workers on a society's list, its own housekeeping staff, and checks (M9).

* The list itself works like an agency's (roster.py): the worker must say yes.
* Housekeeping staff work for the society. That is the relationship
  'housekeeping_staff' on the same list, with the job, the times and the first
  day. BenefitShare does not store what the society pays: administrators change,
  and salaries are private.
* A check says what was looked at and when. Never the number of a document.
"""

import re
import uuid

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import (
    CheckKind,
    OrganisationKind,
    RosterStatus,
    SocietyHomeStatus,
    VerificationStatus,
)
from app.core.dates import business_today
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.models import (
    OrganisationWorker,
    Profile,
    Society,
    SocietyHomeWorker,
    SocietyHousehold,
    WorkerCheck,
    WorkerProfile,
)
from app.models.base import utcnow
from app.schemas.society import CheckCreate, SocietyWorkerOut, StaffInvite, StaffUpdate
from app.services import audit, roster, society_homes, society_links
from app.services.notifications import notify
from app.services.rate_limits import limit_action
from app.services.roster import Organisation

STAFF = "housekeeping_staff"
# Aadhaar, PAN-like and card numbers: eight digits or more, also written in groups.
_LONG_NUMBER = re.compile(r"\d(?:[\s./-]?\d){7,}")
_PAN = re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b", re.IGNORECASE)


def as_organisation(society: Society) -> Organisation:
    return Organisation(OrganisationKind.SOCIETY, society.id, society.society_name)


# --------------------------------------------------------------------------- list
def worker_out(db: Session, entry: OrganisationWorker) -> SocietyWorkerOut:
    return SocietyWorkerOut(
        **roster.entry_out(db, entry).model_dump(),
        relationship=entry.relationship,
        job_title=entry.job_title,
        work_schedule=entry.work_schedule,
        start_date=entry.start_date,
        homes=society_links.homes_of(db, entry),
        checks=society_links.checks_of(db, entry),
    )


def workers(db: Session, society: Society) -> list[SocietyWorkerOut]:
    return [worker_out(db, entry) for entry in roster.entries(db, as_organisation(society))]


def invite_staff(db: Session, admin: Profile, society: Society, data: StaffInvite) -> OrganisationWorker:
    return roster.invite(
        db,
        admin,
        as_organisation(society),
        data,
        relationship=STAFF,
        job_title=data.job_title,
        work_schedule=data.work_schedule,
        start_date=data.start_date,
    )


def _active_entry(db: Session, society: Society, entry_id: uuid.UUID) -> OrganisationWorker:
    entry = roster.get_entry(db, as_organisation(society), entry_id, lock=True)
    if entry.status != RosterStatus.ACTIVE.value:
        raise ConflictError("The worker must first agree to be on your list.", code="worker_not_on_list")
    return entry


def _log(db: Session, admin: Profile, society: Society, action: str, entry: OrganisationWorker) -> None:
    name = roster.entry_name(db, entry)
    audit.record(db, admin, action, "organisation_worker", entry.id, organisation_id=society.id, worker=name)


def update_staff(
    db: Session, admin: Profile, society: Society, entry_id: uuid.UUID, data: StaffUpdate
) -> OrganisationWorker:
    """Job, times or first day changed. The person is told."""
    entry = _active_entry(db, society, entry_id)
    if entry.relationship != STAFF:
        raise NotFoundError("This person is not on your staff list.", code="staff_not_found")
    new = (data.job_title, data.work_schedule, data.start_date)
    if new != (entry.job_title, entry.work_schedule, entry.start_date):
        entry.job_title, entry.work_schedule, entry.start_date = new
        notify(db, entry.worker_id, "staff_changed", {"society": society.society_name}, roster.WORKER_PAGE)
        _log(db, admin, society, "staff_changed", entry)
        db.commit()
        db.refresh(entry)
    return entry


# --------------------------------------------------------------------------- who works where
def propose_home(
    db: Session, admin: Profile, society: Society, entry_id: uuid.UUID, home_id: uuid.UUID
) -> OrganisationWorker:
    limit_action(db, "society_link", admin.id, tries=100, minutes=24 * 60)
    entry = _active_entry(db, society, entry_id)
    home = society_homes.get_home(db, society, home_id)
    if home.status != SocietyHomeStatus.CONFIRMED.value:
        raise ConflictError("This home does not belong to your society yet.", code="home_not_confirmed")
    link = SocietyHomeWorker(id=uuid.uuid4(), household_id=home.id, roster_id=entry.id)
    db.add(link)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError("This home is already noted for this worker.", code="home_link_exists") from exc
    who = society_links.names(db, link)
    params = {"society": society.society_name, "household": who["household"]}
    notify(db, entry.worker_id, "society_work_ask_worker", params, society_links.WORKER_PAGE)
    audit.record(db, admin, "work_proposed", "society_home_worker", link.id, organisation_id=society.id, **who)
    db.commit()
    return entry


def end_link(db: Session, admin: Profile, society: Society, link_id: uuid.UUID) -> OrganisationWorker:
    link = db.get(SocietyHomeWorker, link_id, with_for_update=True, populate_existing=True)
    if link is None or db.get(SocietyHousehold, link.household_id).society_id != society.id:
        raise NotFoundError("This question was not found.", code="home_link_not_found")
    if link.status not in society_links.OPEN:
        raise ConflictError("This has already ended.", code="home_link_closed")
    society_links.end_by_society(db, admin, link)
    db.commit()
    return db.get(OrganisationWorker, link.roster_id)


# --------------------------------------------------------------------------- checks
def record_check(
    db: Session, admin: Profile, society: Society, entry_id: uuid.UUID, data: CheckCreate
) -> OrganisationWorker:
    entry = _active_entry(db, society, entry_id)
    if data.checked_on > business_today():
        raise ValidationFailedError("The date cannot be in the future.", code="future_date")
    if data.note and (_LONG_NUMBER.search(data.note) or _PAN.search(data.note)):
        raise ValidationFailedError("Please do not write the number of a document.", code="check_note_number")
    check = WorkerCheck(
        roster_id=entry.id,
        kind=data.kind.value,
        checked_on=data.checked_on,
        valid_until=data.valid_until,
        note=data.note,
        recorded_by=admin.id,
    )
    db.add(check)
    _after_check(db, entry)
    notify(db, entry.worker_id, "check_recorded", {"society": society.society_name}, roster.WORKER_PAGE)
    _log(db, admin, society, "check_recorded", entry)
    db.commit()
    return entry


def void_check(db: Session, admin: Profile, society: Society, check_id: uuid.UUID, reason: str) -> OrganisationWorker:
    check = db.get(WorkerCheck, check_id, with_for_update=True, populate_existing=True)
    entry = db.get(OrganisationWorker, check.roster_id) if check else None
    if entry is None or entry.society_id != society.id:
        raise NotFoundError("This check was not found.", code="check_not_found")
    if check.voided_at is not None:
        raise ConflictError("This check was already cancelled.", code="check_cancelled")
    check.voided_at = utcnow()
    check.void_reason = reason
    _after_check(db, entry)
    _log(db, admin, society, "check_cancelled", entry)
    db.commit()
    return entry


def _after_check(db: Session, entry: OrganisationWorker) -> None:
    """A worker counts as checked while at least one society's identity check stands."""
    db.flush()
    standing = db.scalar(
        select(func.count())
        .select_from(WorkerCheck)
        .join(OrganisationWorker, OrganisationWorker.id == WorkerCheck.roster_id)
        .where(
            OrganisationWorker.worker_id == entry.worker_id,
            WorkerCheck.kind == CheckKind.IDENTITY.value,
            WorkerCheck.voided_at.is_(None),
        )
    )
    status = VerificationStatus.VERIFIED if standing else VerificationStatus.UNVERIFIED
    db.get(WorkerProfile, entry.worker_id).verification_status = status.value
