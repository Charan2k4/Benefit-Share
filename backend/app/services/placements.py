"""Placements: a staffing agency brings one of its workers to a household.

    agency proposes -> worker accepts -> household approves -> placed

* The household gives its Household Code to the agency, so an agency can only
  propose workers to households that asked for one.
* The worker is asked first. Without a yes from the worker nothing is sent to
  the household, and the database refuses an active placement.
* The household approves with the normal request form, which creates the
  employment between worker and household. The agency is not a party to it and
  sees no salary, attendance, address or documents.
* Each side can end its own part. History is kept with statuses and dates.
"""

import uuid

from sqlalchemy import exists, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import OPEN_PLACEMENTS, PlacementStatus, Role, RosterStatus
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.models import AgencyProfile, Placement, Profile, ReplacementRequest
from app.models.base import utcnow
from app.repositories.employment import EmploymentRepository
from app.schemas.organisation import (
    PlacementCreate,
    PlacementLeave,
    PlacementOut,
    ReplacementRequestCreate,
    ReplacementRequestOut,
)
from app.services import employment as employment_service
from app.services import roster
from app.services.notifications import notify
from app.services.placement_events import (
    close,
    close_open_replacements,
    household_label,
    log,
    names,
    tell_agency,
)

WORKER_PAGE = roster.WORKER_PAGE
RUNNING = (PlacementStatus.ACTIVE.value, PlacementStatus.ON_LEAVE.value)
# A household hears about a placement only after the worker said yes.
VISIBLE_TO_HOUSEHOLD = (
    PlacementStatus.ACCEPTED.value,
    PlacementStatus.ACTIVE.value,
    PlacementStatus.ON_LEAVE.value,
    PlacementStatus.REPLACED.value,
    PlacementStatus.ENDED.value,
)


# --------------------------------------------------------------------------- read
def _query(db: Session, *conditions) -> list[Placement]:
    return list(db.scalars(select(Placement).where(*conditions).order_by(Placement.created_at.desc()).limit(200)))


def for_agency(db: Session, agency_id: uuid.UUID) -> list[Placement]:
    return _query(db, Placement.agency_id == agency_id)


def for_worker(db: Session, worker_id: uuid.UUID) -> list[Placement]:
    return _query(db, Placement.worker_id == worker_id)


def for_household(db: Session, employer_id: uuid.UUID) -> list[Placement]:
    return _query(db, Placement.employer_id == employer_id, Placement.status.in_(VISIBLE_TO_HOUSEHOLD))


def placement_out(db: Session, placement: Placement, viewer: Role) -> PlacementOut:
    agency = db.get(AgencyProfile, placement.agency_id)
    party = EmploymentRepository(db).employer_party(placement.employer_id)
    return PlacementOut(
        id=placement.id,
        status=placement.status,
        agency_name=agency.company_name,
        agency_phone=agency.contact_phone,
        worker_name=db.get(Profile, placement.worker_id).full_name,
        household=employment_service.household_preview(party),
        work_description=placement.work_description,
        work_schedule=placement.work_schedule,
        start_date=placement.start_date,
        message=placement.message,
        leave_from=placement.leave_from,
        leave_until=placement.leave_until,
        created_at=placement.created_at,
        activated_at=placement.activated_at,
        closed_at=placement.closed_at,
        close_reason=placement.close_reason,
        open_replacement=db.scalar(
            select(exists().where(ReplacementRequest.placement_id == placement.id, ReplacementRequest.status == "open"))
        )
        or False,
        employment_id=None if viewer is Role.STAFFING_AGENCY else placement.employment_id,
        roster_id=placement.roster_id if viewer is Role.STAFFING_AGENCY else None,
    )


def _locked(db: Session, placement_id: uuid.UUID, column, user: Profile) -> Placement:
    placement = db.scalar(select(Placement).where(Placement.id == placement_id, column == user.id).with_for_update())
    if placement is None:
        raise NotFoundError("This placement was not found.", code="placement_not_found")
    return placement


def _require_status(placement: Placement, *allowed: str) -> None:
    if placement.status not in allowed:
        raise ConflictError("This has changed in the meantime. Please open the page again.", code="placement_changed")


def _save(db: Session, placement: Placement) -> Placement:
    db.commit()
    db.refresh(placement)
    return placement


# --------------------------------------------------------------------------- agency
def propose(db: Session, agency: Profile, organisation: roster.Organisation, data: PlacementCreate) -> Placement:
    employer_profile, _, _ = employment_service.lookup_household(db, agency, data.household_code)
    entry = roster.get_entry(db, organisation, data.roster_id)
    if entry.status != RosterStatus.ACTIVE.value:
        raise ConflictError("The worker must accept your invitation first.", code="worker_not_on_list")
    replacement = _replacement_to_fill(db, agency, data.replacement_request_id, employer_profile.id)

    placement = Placement(
        agency_id=agency.id,
        roster_id=entry.id,
        worker_id=entry.worker_id,
        employer_id=employer_profile.id,
        status=PlacementStatus.PROPOSED.value,
        work_description=data.work_description,
        work_schedule=data.work_schedule,
        start_date=data.start_date,
        message=data.message,
        replaces_id=replacement.placement_id if replacement else None,
    )
    db.add(placement)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError(
            "There is already an open placement for this worker and household.", code="placement_exists"
        ) from exc
    notify(
        db,
        placement.worker_id,
        "placement_proposed",
        {"agency": organisation.name, "household": household_label(db, employer_profile.id)},
        WORKER_PAGE,
    )
    log(db, agency, "placement_proposed", placement)
    return _save(db, placement)


def _replacement_to_fill(
    db: Session, agency: Profile, request_id: uuid.UUID | None, employer_id: uuid.UUID
) -> ReplacementRequest | None:
    if request_id is None:
        return None
    request = _agency_replacement(db, agency, request_id)
    if db.get(Placement, request.placement_id).employer_id != employer_id:
        raise ValidationFailedError(
            "This Household Code belongs to a different household than the replacement request.",
            code="different_household",
        )
    return request


def set_leave(db: Session, agency: Profile, placement_id: uuid.UUID, data: PlacementLeave) -> Placement:
    placement = _locked(db, placement_id, Placement.agency_id, agency)
    _require_status(placement, *RUNNING)
    placement.status = PlacementStatus.ON_LEAVE.value
    placement.leave_from = data.leave_from
    placement.leave_until = data.leave_until
    log(db, agency, "placement_on_leave", placement)
    return _save(db, placement)


def end_leave(db: Session, agency: Profile, placement_id: uuid.UUID) -> Placement:
    placement = _locked(db, placement_id, Placement.agency_id, agency)
    _require_status(placement, PlacementStatus.ON_LEAVE.value)
    placement.status = PlacementStatus.ACTIVE.value
    placement.leave_from = placement.leave_until = None
    log(db, agency, "placement_back", placement)
    return _save(db, placement)


def close_by_agency(db: Session, agency: Profile, placement_id: uuid.UUID, reason: str | None) -> Placement:
    """Take back a proposal, or end a running placement. The employment itself is
    between the worker and the household and stays as it is."""
    placement = _locked(db, placement_id, Placement.agency_id, agency)
    _require_status(placement, *OPEN_PLACEMENTS)
    running = placement.status in RUNNING
    told_household = running or placement.status == PlacementStatus.ACCEPTED.value
    close(placement, PlacementStatus.ENDED if running else PlacementStatus.CANCELLED, reason)
    close_open_replacements(db, placement, "closed")
    agency_name = db.get(AgencyProfile, agency.id).company_name
    code = "placement_ended_by_agency" if running else "placement_withdrawn"
    params = {"agency": agency_name, **names(db, placement)}
    notify(db, placement.worker_id, code, params, WORKER_PAGE)
    if told_household:
        notify(db, placement.employer_id, code, params, "/employer/workers")
    log(db, agency, "placement_ended" if running else "placement_cancelled", placement)
    return _save(db, placement)


# --------------------------------------------------------------------------- worker
def accept(db: Session, worker: Profile, placement_id: uuid.UUID) -> Placement:
    placement = _locked(db, placement_id, Placement.worker_id, worker)
    _require_status(placement, PlacementStatus.PROPOSED.value)
    request = employment_service.open_request(db, worker, placement.employer_id, placement.message)
    placement.status = PlacementStatus.ACCEPTED.value
    placement.worker_accepted_at = utcnow()
    placement.connection_request_id = request.id
    tell_agency(db, "placement_accepted", placement)
    log(db, worker, "placement_accepted", placement)
    return _save(db, placement)


def decline(db: Session, worker: Profile, placement_id: uuid.UUID, reason: str | None) -> Placement:
    placement = _locked(db, placement_id, Placement.worker_id, worker)
    _require_status(placement, PlacementStatus.PROPOSED.value)
    close(placement, PlacementStatus.DECLINED, reason)
    tell_agency(db, "placement_declined", placement)
    log(db, worker, "placement_declined", placement)
    return _save(db, placement)


# --------------------------------------------------------------------------- replacement requests
def ask_replacement(
    db: Session, employer: Profile, placement_id: uuid.UUID, data: ReplacementRequestCreate
) -> ReplacementRequest:
    placement = _locked(db, placement_id, Placement.employer_id, employer)
    _require_status(placement, *RUNNING)
    request = ReplacementRequest(placement_id=placement.id, reason=data.reason, needed_from=data.needed_from)
    db.add(request)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError(
            "You have already asked for a replacement. The agency will contact you.", code="replacement_open"
        ) from exc
    tell_agency(db, "replacement_requested", placement)
    log(db, employer, "replacement_requested", placement)
    db.commit()
    db.refresh(request)
    return request


def cancel_replacement(db: Session, employer: Profile, placement_id: uuid.UUID) -> None:
    placement = _locked(db, placement_id, Placement.employer_id, employer)
    close_open_replacements(db, placement, "cancelled")
    tell_agency(db, "replacement_cancelled", placement)
    log(db, employer, "replacement_cancelled", placement)
    db.commit()


def open_replacements(db: Session, agency_id: uuid.UUID) -> list[ReplacementRequest]:
    return list(
        db.scalars(
            select(ReplacementRequest)
            .join(Placement, Placement.id == ReplacementRequest.placement_id)
            .where(Placement.agency_id == agency_id, ReplacementRequest.status == "open")
            .order_by(ReplacementRequest.created_at)
        )
    )


def _agency_replacement(db: Session, agency: Profile, request_id: uuid.UUID) -> ReplacementRequest:
    request = db.scalar(
        select(ReplacementRequest)
        .join(Placement, Placement.id == ReplacementRequest.placement_id)
        .where(ReplacementRequest.id == request_id, Placement.agency_id == agency.id)
    )
    if request is None:
        raise NotFoundError("This replacement request was not found.", code="replacement_not_found")
    if request.status != "open":
        raise ConflictError("This replacement request is closed.", code="replacement_closed")
    return request


def refuse_replacement(db: Session, agency: Profile, request_id: uuid.UUID, note: str | None) -> ReplacementRequest:
    """The agency has nobody to send. The household is told."""
    request = _agency_replacement(db, agency, request_id)
    placement = db.get(Placement, request.placement_id)
    request.status = "closed"
    request.closed_at = utcnow()
    request.close_note = note
    notify(
        db,
        placement.employer_id,
        "replacement_refused",
        {"agency": db.get(AgencyProfile, agency.id).company_name},
        "/employer/workers",
    )
    log(db, agency, "replacement_refused", placement)
    db.commit()
    db.refresh(request)
    return request


def replacement_out(db: Session, request: ReplacementRequest) -> ReplacementRequestOut:
    placement = db.get(Placement, request.placement_id)
    party = EmploymentRepository(db).employer_party(placement.employer_id)
    return ReplacementRequestOut(
        id=request.id,
        placement_id=request.placement_id,
        status=request.status,
        reason=request.reason,
        needed_from=request.needed_from,
        created_at=request.created_at,
        closed_at=request.closed_at,
        worker_name=db.get(Profile, placement.worker_id).full_name,
        household=employment_service.household_preview(party),
    )
