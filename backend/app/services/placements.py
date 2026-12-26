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
* Leave and the stand-in for it belong together: the agency notes the leave,
  asks another worker, and when the first worker is back the stand-in ends.
"""

import uuid
from datetime import date

from sqlalchemy import exists, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import OPEN_PLACEMENTS, PlacementStatus, Role, RosterStatus
from app.core.dates import business_today, month_end, month_start, to_business
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.models import AgencyProfile, Placement, Profile, ReplacementRequest
from app.models.base import utcnow
from app.repositories.employment import EmploymentRepository
from app.schemas.organisation import (
    MonthlyPlacements,
    PlacedPeriod,
    PlacementCreate,
    PlacementLeave,
    PlacementOut,
    PlannedPlacement,
    ReplacementRequestCreate,
    ReplacementRequestOut,
)
from app.services import employment as employment_service
from app.services import roster, schedules
from app.services.notifications import notify
from app.services.placement_events import (
    close,
    close_open_replacements,
    household_label,
    log,
    names,
    tell_agency,
)
from app.services.spreadsheet import csv_text

WORKER_PAGE = roster.WORKER_PAGE
HOUSEHOLD_PAGE = "/employer/workers"
LIST_LENGTH = 200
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
def _query(db: Session, *conditions, limit: int | None = LIST_LENGTH) -> list[Placement]:
    return list(db.scalars(select(Placement).where(*conditions).order_by(Placement.created_at.desc()).limit(limit)))


def for_agency(db: Session, agency_id: uuid.UUID, *, limit: int | None = LIST_LENGTH) -> list[Placement]:
    return _query(db, Placement.agency_id == agency_id, limit=limit)


def for_worker(db: Session, worker_id: uuid.UUID) -> list[Placement]:
    return _query(db, Placement.worker_id == worker_id)


def for_household(db: Session, employer_id: uuid.UUID) -> list[Placement]:
    return _query(db, Placement.employer_id == employer_id, Placement.status.in_(VISIBLE_TO_HOUSEHOLD))


def placement_out(db: Session, placement: Placement, viewer: Role) -> PlacementOut:
    agency = db.get(AgencyProfile, placement.agency_id)
    party = EmploymentRepository(db).employer_party(placement.employer_id)
    replaces = db.get(Placement, placement.replaces_id) if placement.stand_in and placement.replaces_id else None
    return PlacementOut(
        id=placement.id,
        status=placement.status,
        agency_name=agency.company_name,
        agency_phone=agency.contact_phone,
        worker_name=db.get(Profile, placement.worker_id).full_name,
        household=employment_service.household_preview(party),
        work_description=placement.work_description,
        work_schedule=placement.work_schedule,
        work_days=schedules.from_mask(placement.work_days) if placement.work_days else None,
        start_date=placement.start_date,
        message=placement.message,
        leave_from=placement.leave_from,
        leave_until=placement.leave_until,
        stand_in=placement.stand_in,
        stand_in_until=placement.stand_in_until,
        stands_in_for=db.get(Profile, replaces.worker_id).full_name if replaces else None,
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
    request = _agency_replacement(db, agency, data.replacement_request_id) if data.replacement_request_id else None
    replaced = db.get(Placement, request.placement_id) if request else None
    employer_id = replaced.employer_id if replaced else None
    if data.household_code is not None:
        household = employment_service.lookup_household(db, agency, data.household_code)[0]
        if employer_id not in (None, household.id):
            raise ValidationFailedError(
                "This Household Code belongs to a different household than the replacement request.",
                code="different_household",
            )
        employer_id = household.id
    entry = roster.get_entry(db, organisation, data.roster_id)
    if entry.status != RosterStatus.ACTIVE.value:
        raise ConflictError("The worker must accept your invitation first.", code="worker_not_on_list")
    if replaced is not None and entry.worker_id == replaced.worker_id:
        raise ConflictError("Choose a different worker as the replacement.", code="same_worker")

    placement = Placement(
        agency_id=agency.id,
        roster_id=entry.id,
        worker_id=entry.worker_id,
        employer_id=employer_id,
        status=PlacementStatus.PROPOSED.value,
        work_description=data.work_description,
        work_schedule=data.work_schedule,
        work_days=schedules.to_mask(data.work_days) if data.work_days else None,
        start_date=data.start_date,
        message=data.message,
        replaces_id=replaced.id if replaced else None,
        stand_in=request.stand_in if request else False,
        stand_in_until=request.needed_until if request and request.stand_in else None,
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
        {"agency": organisation.name, "household": household_label(db, employer_id)},
        WORKER_PAGE,
    )
    log(db, agency, "placement_proposed", placement)
    return _save(db, placement)


def set_days(db: Session, agency: Profile, placement_id: uuid.UUID, days: list[int]) -> Placement:
    """The days the agency planned. They are its own note: what counts is agreed by worker and household."""
    placement = _locked(db, placement_id, Placement.agency_id, agency)
    _require_status(placement, *OPEN_PLACEMENTS)
    if placement.work_days != schedules.to_mask(days):
        placement.work_days = schedules.to_mask(days)
        log(db, agency, "placement_days_changed", placement)
    return _save(db, placement)


def set_leave(db: Session, agency: Profile, placement_id: uuid.UUID, data: PlacementLeave) -> Placement:
    placement = _locked(db, placement_id, Placement.agency_id, agency)
    _require_status(placement, *RUNNING)
    changed = (placement.leave_from, placement.leave_until) != (data.leave_from, data.leave_until)
    placement.status = PlacementStatus.ON_LEAVE.value
    placement.leave_from = data.leave_from
    placement.leave_until = data.leave_until
    if changed:
        who = {"agency": db.get(AgencyProfile, agency.id).company_name, **names(db, placement)}
        params = {**who, "from_date": data.leave_from.isoformat()}
        notify(db, placement.employer_id, "placement_on_leave", params, HOUSEHOLD_PAGE)
        notify(db, placement.worker_id, "placement_leave_noted", params, WORKER_PAGE)
        log(db, agency, "placement_on_leave", placement)
    _find_stand_in(db, agency, placement, data)
    return _save(db, placement)


def _open_request(db: Session, placement: Placement) -> ReplacementRequest | None:
    return db.scalar(
        select(ReplacementRequest).where(
            ReplacementRequest.placement_id == placement.id, ReplacementRequest.status == "open"
        )
    )


def _find_stand_in(db: Session, agency: Profile, placement: Placement, data: PlacementLeave) -> None:
    """The leave and the search for a stand-in carry the same dates."""
    request = _open_request(db, placement)
    if request is not None:
        if request.stand_in:
            request.needed_from, request.needed_until = data.leave_from, data.leave_until
        return
    if data.find_stand_in:
        db.add(
            ReplacementRequest(
                placement_id=placement.id,
                requested_by="agency",
                stand_in=True,
                reason=data.note or "On leave",
                needed_from=data.leave_from,
                needed_until=data.leave_until,
            )
        )
        log(db, agency, "stand_in_needed", placement)


def end_leave(db: Session, agency: Profile, placement_id: uuid.UUID) -> Placement:
    """The worker is back. Whoever came instead is told that the time is over."""
    placement = _locked(db, placement_id, Placement.agency_id, agency)
    _require_status(placement, PlacementStatus.ON_LEAVE.value)
    placement.status = PlacementStatus.ACTIVE.value
    placement.leave_from = placement.leave_until = None
    request = _open_request(db, placement)
    if request is not None and request.stand_in:
        close_open_replacements(db, placement, "closed")
    stand_ins = select(Placement).where(
        Placement.replaces_id == placement.id, Placement.stand_in, Placement.status.in_(OPEN_PLACEMENTS)
    )
    for stand_in in list(db.scalars(stand_ins.with_for_update())):
        _close_from_agency(db, agency, stand_in, None)
    params = {"agency": db.get(AgencyProfile, agency.id).company_name, **names(db, placement)}
    notify(db, placement.employer_id, "placement_back", params, HOUSEHOLD_PAGE)
    log(db, agency, "placement_back", placement)
    return _save(db, placement)


def close_by_agency(db: Session, agency: Profile, placement_id: uuid.UUID, reason: str | None) -> Placement:
    """Take back a proposal, or end a running placement. The employment itself is
    between the worker and the household and stays as it is."""
    placement = _locked(db, placement_id, Placement.agency_id, agency)
    _require_status(placement, *OPEN_PLACEMENTS)
    _close_from_agency(db, agency, placement, reason)
    return _save(db, placement)


def _close_from_agency(db: Session, agency: Profile, placement: Placement, reason: str | None) -> None:
    running = placement.status in RUNNING
    told_household = running or placement.status == PlacementStatus.ACCEPTED.value
    close(placement, PlacementStatus.ENDED if running else PlacementStatus.CANCELLED, reason)
    close_open_replacements(db, placement, "closed")
    agency_name = db.get(AgencyProfile, agency.id).company_name
    code = "placement_ended_by_agency" if running else "placement_withdrawn"
    params = {"agency": agency_name, **names(db, placement)}
    notify(db, placement.worker_id, code, params, WORKER_PAGE)
    if told_household:
        notify(db, placement.employer_id, code, params, HOUSEHOLD_PAGE)
    log(db, agency, "placement_ended" if running else "placement_cancelled", placement)


# --------------------------------------------------------------------------- the agency's plan and its monthly count
def _state_on(placement: Placement, day: date) -> str:
    if placement.start_date is not None and placement.start_date > day:
        return "not_started"
    if (
        placement.leave_from is not None
        and placement.leave_from <= day
        and (placement.leave_until is None or day <= placement.leave_until)
    ):
        return "on_leave"
    if placement.work_days is None:
        return "days_unknown"
    return "planned" if day.isoweekday() in schedules.from_mask(placement.work_days) else "day_off"


def count_planned(placements: list[Placement], day: date) -> int:
    """Different workers who are planned for that day."""
    return len({p.worker_id for p in placements if p.status in RUNNING and _state_on(p, day) == "planned"})


def working_today(db: Session, agency_id: uuid.UUID) -> list[PlannedPlacement]:
    order = ("planned", "days_unknown", "on_leave", "day_off", "not_started")
    today = business_today()
    plan = [
        PlannedPlacement(state=_state_on(p, today), placement=placement_out(db, p, Role.STAFFING_AGENCY))
        for p in _query(db, Placement.agency_id == agency_id, Placement.status.in_(RUNNING), limit=None)
    ]
    return sorted(plan, key=lambda item: (order.index(item.state), item.placement.worker_name.casefold()))


def _period(placement: Placement, month: date) -> tuple[date, date | None, int] | None:
    """First day, last day (None: still placed) and the calendar days in the month. None: not placed then."""
    if placement.activated_at is None:
        return None
    first = placement.start_date or to_business(placement.activated_at).date()
    last = max(to_business(placement.closed_at).date(), first) if placement.closed_at else None
    start, end = max(first, month), min(last or month_end(month), month_end(month))
    if start > end or first > business_today():
        return None
    return first, last, (end - start).days + 1


def count_placed(placements: list[Placement], month: date) -> int:
    return len({p.worker_id for p in placements if _period(p, month) is not None})


def monthly(db: Session, agency_id: uuid.UUID, month: date) -> MonthlyPlacements:
    rows, workers, households = [], set(), set()
    for placement in for_agency(db, agency_id, limit=None):
        period = _period(placement, month)
        if period is None:
            continue
        first, last, days = period
        workers.add(placement.worker_id)
        households.add(placement.employer_id)
        who = names(db, placement)
        rows.append(
            PlacedPeriod(
                placement_id=placement.id,
                worker_name=who["worker"],
                household=who["household"],
                first_day=first,
                last_day=last,
                days=days,
                stand_in=placement.stand_in,
            )
        )
    rows.sort(key=lambda row: (row.worker_name.casefold(), row.first_day))
    return MonthlyPlacements(
        month=month,
        workers=len(workers),
        households=len(households),
        started=sum(month_start(row.first_day) == month for row in rows),
        ended=sum(row.last_day is not None and month_start(row.last_day) == month for row in rows),
        placements=rows,
    )


def monthly_csv(db: Session, agency_id: uuid.UUID, month: date) -> str:
    report = monthly(db, agency_id, month)
    header = ["Worker", "Household", "Placed from", "Placed until", "Days in this month", "Stand-in"]
    return csv_text(
        [
            header,
            *(
                [r.worker_name, r.household, r.first_day, r.last_day, r.days, "yes" if r.stand_in else "no"]
                for r in report.placements
            ),
            [],
            ["Workers placed this month", report.workers],
            ["This file holds no wages. BenefitShare never shows wages to agencies."],
        ]
    )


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


def _replacements(db: Session, agency_id: uuid.UUID, *conditions):
    return (
        select(ReplacementRequest)
        .join(Placement, Placement.id == ReplacementRequest.placement_id)
        .where(Placement.agency_id == agency_id, *conditions)
    )


def open_replacements(db: Session, agency_id: uuid.UUID) -> list[ReplacementRequest]:
    waiting = _replacements(db, agency_id, ReplacementRequest.status == "open")
    return list(db.scalars(waiting.order_by(ReplacementRequest.created_at)))


def closed_replacements(db: Session, agency_id: uuid.UUID) -> list[ReplacementRequest]:
    """The newest ones first."""
    closed = _replacements(db, agency_id, ReplacementRequest.status != "open")
    return list(db.scalars(closed.order_by(ReplacementRequest.closed_at.desc()).limit(LIST_LENGTH)))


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
    if request.requested_by == "household":
        agency_name = db.get(AgencyProfile, agency.id).company_name
        notify(db, placement.employer_id, "replacement_refused", {"agency": agency_name}, HOUSEHOLD_PAGE)
    log(db, agency, "replacement_refused", placement)
    db.commit()
    db.refresh(request)
    return request


def replacement_out(db: Session, request: ReplacementRequest) -> ReplacementRequestOut:
    placement = db.get(Placement, request.placement_id)
    party = EmploymentRepository(db).employer_party(placement.employer_id)
    filled = db.get(Placement, request.filled_placement_id) if request.filled_placement_id else None
    offers = _query(
        db,
        Placement.replaces_id == placement.id,
        Placement.status.in_((PlacementStatus.PROPOSED.value, PlacementStatus.ACCEPTED.value)),
    )
    return ReplacementRequestOut(
        id=request.id,
        placement_id=request.placement_id,
        status=request.status,
        requested_by=request.requested_by,
        stand_in=request.stand_in,
        reason=request.reason,
        needed_from=request.needed_from,
        needed_until=request.needed_until,
        created_at=request.created_at,
        closed_at=request.closed_at,
        close_note=request.close_note,
        worker_name=db.get(Profile, placement.worker_id).full_name,
        filled_by=db.get(Profile, filled.worker_id).full_name if filled else None,
        offered_to=[db.get(Profile, offer.worker_id).full_name for offer in offers] if request.status == "open" else [],
        household=employment_service.household_preview(party),
        work_description=placement.work_description,
    )
