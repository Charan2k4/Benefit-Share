"""Keeps placements in step with what the worker and the household decide.

A placement is the agency's view of work that a household and a worker agree
on between themselves. The employment stays theirs: ending a placement never
ends the employment, but when the employment ends, the placement ends too.

These functions add to the caller's transaction and never commit.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.constants import OPEN_PLACEMENTS, PlacementStatus
from app.models import (
    ConnectionRequest,
    Employment,
    OrganisationWorker,
    Placement,
    Profile,
    ReplacementRequest,
)
from app.models.base import utcnow
from app.repositories.employment import EmploymentRepository
from app.services import audit
from app.services.notifications import notify

AGENCY_PAGE = "/agency/placements"


def household_label(db: Session, employer_id) -> str:
    """How a household is named in a sentence: its own name, else the employer's name."""
    profile, employer, _ = EmploymentRepository(db).employer_party(employer_id)
    return employer.household_name or profile.full_name


def names(db: Session, placement: Placement) -> dict[str, str]:
    return {
        "worker": db.get(Profile, placement.worker_id).full_name,
        "household": household_label(db, placement.employer_id),
    }


def close(placement: Placement, status: PlacementStatus, reason: str | None = None) -> None:
    placement.status = status.value
    placement.closed_at = utcnow()
    placement.close_reason = reason


def log(db: Session, actor: Profile | None, action: str, placement: Placement) -> None:
    audit.record(
        db, actor, action, "placement", placement.id, organisation_id=placement.agency_id, **names(db, placement)
    )


def tell_agency(db: Session, code: str, placement: Placement) -> None:
    notify(db, placement.agency_id, code, names(db, placement), AGENCY_PAGE)


def close_open_replacements(db: Session, placement: Placement, status: str, filled_by: Placement | None = None) -> None:
    requests = db.scalars(
        select(ReplacementRequest).where(
            ReplacementRequest.placement_id == placement.id, ReplacementRequest.status == "open"
        )
    )
    for request in requests:
        request.status = status
        request.closed_at = utcnow()
        request.filled_placement_id = filled_by.id if filled_by else None


# --------------------------------------------------------------------------- connection requests
def _placement_of_request(db: Session, request: ConnectionRequest) -> Placement | None:
    return db.scalar(
        select(Placement).where(
            Placement.connection_request_id == request.id, Placement.status == PlacementStatus.ACCEPTED.value
        )
    )


def request_approved(db: Session, employer: Profile, request: ConnectionRequest, employment: Employment) -> None:
    placement = _placement_of_request(db, request)
    if placement is None:
        return
    placement.status = PlacementStatus.ACTIVE.value
    placement.activated_at = utcnow()
    placement.employment_id = employment.id
    placement.start_date = employment.start_date
    tell_agency(db, "placement_active", placement)
    log(db, employer, "placement_active", placement)

    replaced = db.get(Placement, placement.replaces_id) if placement.replaces_id else None
    if replaced is None or replaced.status not in (PlacementStatus.ACTIVE.value, PlacementStatus.ON_LEAVE.value):
        return
    if placement.stand_in:  # the worker on leave keeps the place
        close_open_replacements(db, replaced, "filled", placement)
    else:
        close(replaced, PlacementStatus.REPLACED)
        close_open_replacements(db, replaced, "filled", placement)
        notify(
            db,
            replaced.worker_id,
            "placement_replaced",
            {"household": names(db, replaced)["household"]},
            "/worker/organisations",
        )
        log(db, employer, "placement_replaced", replaced)


def request_closed(db: Session, actor: Profile, request: ConnectionRequest, status: PlacementStatus) -> None:
    """The household said no, or the worker took the request back."""
    placement = _placement_of_request(db, request)
    if placement is None:
        return
    close(placement, status)
    declined = status is PlacementStatus.DECLINED
    tell_agency(db, "placement_household_declined" if declined else "placement_cancelled", placement)
    log(db, actor, "placement_household_declined" if declined else "placement_cancelled", placement)


# --------------------------------------------------------------------------- employments and worker lists
def employment_ended(db: Session, actor: Profile, employment: Employment) -> None:
    placement = db.scalar(
        select(Placement).where(
            Placement.employment_id == employment.id,
            Placement.status.in_([PlacementStatus.ACTIVE.value, PlacementStatus.ON_LEAVE.value]),
        )
    )
    if placement is None:
        return
    close(placement, PlacementStatus.ENDED)
    close_open_replacements(db, placement, "closed")
    tell_agency(db, "placement_ended", placement)
    log(db, actor, "placement_ended", placement)


def close_for_roster_entry(db: Session, entry: OrganisationWorker, actor: Profile, reason: str | None) -> None:
    """The worker is no longer on the agency's list: close the agency's placements."""
    placements = db.scalars(
        select(Placement).where(Placement.roster_id == entry.id, Placement.status.in_(OPEN_PLACEMENTS))
    )
    for placement in list(placements):
        started = placement.activated_at is not None
        close(placement, PlacementStatus.ENDED if started else PlacementStatus.CANCELLED, reason)
        close_open_replacements(db, placement, "closed")
        log(db, actor, "placement_ended" if started else "placement_cancelled", placement)
