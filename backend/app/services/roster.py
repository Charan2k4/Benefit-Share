"""The list of workers of a staffing agency or a society.

* The organisation enters a name and a mobile number. If a worker already uses
  that number they are asked at once; otherwise they are asked as soon as they
  sign in with it. No account is ever created for them.
* The organisation is never told whether a number already has an account.
* Nothing starts before the worker says yes, and the worker can leave any time.
* A worker can switch invitations off. The organisation sees no difference: the
  invitation waits, exactly as for a number without an account.
* Entries are closed with a status and a date, never deleted.
"""

import uuid
from dataclasses import dataclass

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import OrganisationKind, Role, RosterStatus
from app.core.errors import ConflictError, NotFoundError
from app.models import AgencyProfile, OrganisationWorker, Profile, Society
from app.models.base import utcnow
from app.repositories.profiles import ProfileRepository
from app.schemas.organisation import RosterInvite, RosterWorkerOut, WorkerOrganisationOut
from app.services import audit, society_links, society_people
from app.services.notifications import notify
from app.services.placement_events import close_for_roster_entry
from app.services.rate_limits import limit_action

WORKER_PAGE = "/worker/organisations"


@dataclass(frozen=True)
class Organisation:
    """The agency or society on whose behalf the signed-in user acts."""

    kind: OrganisationKind
    id: uuid.UUID
    name: str

    @property
    def column(self):
        is_agency = self.kind is OrganisationKind.STAFFING_AGENCY
        return OrganisationWorker.agency_id if is_agency else OrganisationWorker.society_id

    @property
    def list_page(self) -> str:
        return "/agency/workers" if self.kind is OrganisationKind.STAFFING_AGENCY else "/society/workers"


def of_entry(db: Session, entry: OrganisationWorker) -> Organisation:
    if entry.agency_id is not None:
        agency = db.get(AgencyProfile, entry.agency_id)
        return Organisation(OrganisationKind.STAFFING_AGENCY, entry.agency_id, agency.company_name)
    society = db.get(Society, entry.society_id)
    return Organisation(OrganisationKind.SOCIETY, entry.society_id, society.society_name)


def _people_in_charge(db: Session, organisation: Organisation) -> list[uuid.UUID]:
    if organisation.kind is OrganisationKind.STAFFING_AGENCY:
        return [organisation.id]
    return society_people.administrators(db, organisation.id)


def _tell_organisation(db: Session, organisation: Organisation, code: str, worker_name: str) -> None:
    for user_id in _people_in_charge(db, organisation):
        notify(db, user_id, code, {"worker_name": worker_name}, organisation.list_page)


# --------------------------------------------------------------------------- organisation side
def entries(db: Session, organisation: Organisation, relationship: str | None = None) -> list[OrganisationWorker]:
    statement = select(OrganisationWorker).where(organisation.column == organisation.id)
    if relationship:
        statement = statement.where(OrganisationWorker.relationship == relationship)
    return list(db.scalars(statement.order_by(OrganisationWorker.created_at.desc())))


def get_entry(
    db: Session, organisation: Organisation, entry_id: uuid.UUID, *, lock: bool = False
) -> OrganisationWorker:
    statement = select(OrganisationWorker).where(
        OrganisationWorker.id == entry_id, organisation.column == organisation.id
    )
    entry = db.scalar(statement.with_for_update() if lock else statement)
    if entry is None:
        raise NotFoundError("This worker is not on your list.", code="roster_entry_not_found")
    return entry


def invite(
    db: Session, actor: Profile, organisation: Organisation, data: RosterInvite, **staff_details
) -> OrganisationWorker:
    """Ask a worker to join the list. `staff_details` are the job facts for society staff."""
    limit_action(db, "roster_invite", actor.id, tries=60, minutes=24 * 60)
    owner = "agency_id" if organisation.kind is OrganisationKind.STAFFING_AGENCY else "society_id"
    entry = OrganisationWorker(
        **{owner: organisation.id},
        phone=data.phone,
        display_name=data.name,
        note=data.note,
        status=RosterStatus.INVITED.value,
        invited_by=actor.id,
        **staff_details,
    )
    worker = ProfileRepository(db).by_verified_phone(data.phone)
    if worker is not None and _wants_invitations(db, worker):
        entry.worker_id = worker.id
    db.add(entry)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError("This number is already on your list.", code="already_on_list") from exc
    if entry.worker_id is not None:
        _ask_worker(db, entry, organisation)
    audit.record(
        db, actor, "worker_invited", "organisation_worker", entry.id, organisation_id=organisation.id, worker=data.name
    )
    db.commit()
    db.refresh(entry)
    return entry


def _wants_invitations(db: Session, profile: Profile) -> bool:
    worker = ProfileRepository(db).get_worker(profile.id) if profile.role == Role.WORKER.value else None
    return worker is not None and worker.allow_invitations


def _ask_worker(db: Session, entry: OrganisationWorker, organisation: Organisation) -> None:
    notify(db, entry.worker_id, "organisation_invited", {"organisation": organisation.name}, WORKER_PAGE)


def end_entry(
    db: Session, actor: Profile, organisation: Organisation, entry_id: uuid.UUID, reason: str | None
) -> OrganisationWorker:
    entry = get_entry(db, organisation, entry_id, lock=True)
    if entry.status not in (RosterStatus.INVITED.value, RosterStatus.ACTIVE.value):
        raise ConflictError("This worker is no longer on your list.", code="roster_entry_closed")
    remove(db, actor, organisation, entry, reason)
    db.commit()
    db.refresh(entry)
    return entry


def remove(
    db: Session, actor: Profile, organisation: Organisation, entry: OrganisationWorker, reason: str | None
) -> None:
    """The organisation ends it. Adds to the caller's transaction."""
    was_active = entry.status == RosterStatus.ACTIVE.value
    name = entry_name(db, entry)
    _close(db, entry, actor, "organisation", reason)
    if was_active:
        notify(db, entry.worker_id, "organisation_removed_you", {"organisation": organisation.name}, WORKER_PAGE)
    audit.record(
        db, actor, "worker_removed", "organisation_worker", entry.id, organisation_id=organisation.id, worker=name
    )


def _close(db: Session, entry: OrganisationWorker, actor: Profile, by: str, reason: str | None) -> None:
    entry.status = RosterStatus.ENDED.value
    entry.ended_at = utcnow()
    entry.ended_by = by
    entry.end_reason = reason
    close_for_roster_entry(db, entry, actor, reason)
    society_links.close_for_entry(db, entry, actor)


def entry_name(db: Session, entry: OrganisationWorker) -> str:
    """The worker's own name once they accepted; before that, what the organisation typed."""
    if entry.worker_id is not None and entry.status in (RosterStatus.ACTIVE.value, RosterStatus.ENDED.value):
        return db.get(Profile, entry.worker_id).full_name
    return entry.display_name


def entry_out(db: Session, entry: OrganisationWorker) -> RosterWorkerOut:
    worker = ProfileRepository(db).get_worker(entry.worker_id) if entry.status == RosterStatus.ACTIVE.value else None
    return RosterWorkerOut(
        id=entry.id,
        name=entry_name(db, entry),
        phone=entry.phone,
        status=entry.status,
        note=entry.note,
        invited_at=entry.created_at,
        responded_at=entry.responded_at,
        ended_at=entry.ended_at,
        ended_by=entry.ended_by,
        end_reason=entry.end_reason,
        general_location=worker.general_location if worker and worker.share_location else None,
        verification_status=worker.verification_status if worker else None,
    )


# --------------------------------------------------------------------------- worker side
def link_invitations(db: Session, profile: Profile) -> None:
    """Called when a worker's number is confirmed: show invitations sent to that number.
    Adds to the caller's transaction; does not commit."""
    if not profile.phone_verified or not _wants_invitations(db, profile):
        return
    waiting = db.scalars(
        select(OrganisationWorker).where(
            OrganisationWorker.phone == profile.phone,
            OrganisationWorker.worker_id.is_(None),
            OrganisationWorker.status == RosterStatus.INVITED.value,
        )
    )
    for entry in list(waiting):
        entry.worker_id = profile.id
        _ask_worker(db, entry, of_entry(db, entry))


def unlink_invitations(db: Session, profile: Profile) -> None:
    """The worker moved to a new number: unanswered invitations stay with the old number."""
    db.execute(
        update(OrganisationWorker)
        .where(OrganisationWorker.worker_id == profile.id, OrganisationWorker.status == RosterStatus.INVITED.value)
        .values(worker_id=None)
        .execution_options(synchronize_session=False)
    )


def for_worker(db: Session, worker: Profile) -> list[OrganisationWorker]:
    return list(
        db.scalars(
            select(OrganisationWorker)
            .where(OrganisationWorker.worker_id == worker.id)
            .order_by(OrganisationWorker.created_at.desc())
        )
    )


def _worker_entry(db: Session, worker: Profile, entry_id: uuid.UUID) -> OrganisationWorker:
    entry = db.scalar(
        select(OrganisationWorker)
        .where(OrganisationWorker.id == entry_id, OrganisationWorker.worker_id == worker.id)
        .with_for_update()
    )
    if entry is None:
        raise NotFoundError("This invitation was not found.", code="invitation_not_found")
    return entry


def answer(db: Session, worker: Profile, entry_id: uuid.UUID, *, accept: bool) -> OrganisationWorker:
    entry = _worker_entry(db, worker, entry_id)
    if entry.status != RosterStatus.INVITED.value:
        raise ConflictError("You have already answered this.", code="already_answered")
    organisation = of_entry(db, entry)
    entry.status = RosterStatus.ACTIVE.value if accept else RosterStatus.DECLINED.value
    entry.responded_at = utcnow()
    _tell_organisation(
        db,
        organisation,
        "list_accepted" if accept else "list_declined",
        worker.full_name if accept else entry.display_name,
    )
    audit.record(
        db,
        worker,
        "worker_accepted" if accept else "worker_declined",
        "organisation_worker",
        entry.id,
        organisation_id=organisation.id,
        worker=worker.full_name if accept else entry.display_name,
    )
    db.commit()
    db.refresh(entry)
    return entry


def leave(db: Session, worker: Profile, entry_id: uuid.UUID, reason: str | None) -> OrganisationWorker:
    """The worker leaves an agency or society. Work already agreed with a household continues."""
    entry = _worker_entry(db, worker, entry_id)
    if entry.status != RosterStatus.ACTIVE.value:
        raise ConflictError("You are not on this list.", code="roster_entry_closed")
    leave_list(db, worker, entry, reason)
    db.commit()
    db.refresh(entry)
    return entry


def leave_list(db: Session, worker: Profile, entry: OrganisationWorker, reason: str | None) -> None:
    """Adds to the caller's transaction."""
    organisation = of_entry(db, entry)
    _close(db, entry, worker, "worker", reason)
    _tell_organisation(db, organisation, "list_left", worker.full_name)
    audit.record(
        db,
        worker,
        "worker_left",
        "organisation_worker",
        entry.id,
        organisation_id=organisation.id,
        worker=worker.full_name,
    )


def worker_view(db: Session, entry: OrganisationWorker) -> WorkerOrganisationOut:
    organisation = of_entry(db, entry)
    agency = db.get(AgencyProfile, entry.agency_id) if entry.agency_id else None
    society = db.get(Society, entry.society_id) if entry.society_id else None
    return WorkerOrganisationOut(
        id=entry.id,
        kind=organisation.kind.value,
        organisation_name=organisation.name,
        city=agency.city if agency else society.city,
        contact_person=agency.contact_person if agency else None,
        contact_phone=agency.contact_phone if agency else None,
        relationship=entry.relationship,
        job_title=entry.job_title,
        work_schedule=entry.work_schedule,
        start_date=entry.start_date,
        status=entry.status,
        invited_at=entry.created_at,
        ended_at=entry.ended_at,
        homes=society_links.homes_of(db, entry) if society else [],
        checks=society_links.checks_of(db, entry) if society else [],
    )
