"""Staffing-agency-only endpoints, always limited to the agency's own list and placements."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.deps import AgencyProfileDep, DbSession
from app.api.files import csv_file
from app.api.params import MonthQuery, chosen_month
from app.core.constants import Role
from app.schemas.dashboard import AgencyDashboard
from app.schemas.employment import HouseholdLookupRequest, HouseholdPreview
from app.schemas.organisation import (
    AgencyProfileOut,
    AgencyProfileUpdate,
    AuditEntryOut,
    EndReason,
    MonthlyPlacements,
    PlacementCreate,
    PlacementDays,
    PlacementLeave,
    PlacementOut,
    PlannedPlacement,
    ReplacementRequestOut,
    RosterInvite,
    RosterWorkerOut,
)
from app.services import agencies, audit, placements, roster
from app.services import employment as employment_service

router = APIRouter(prefix="/agency", tags=["agency"])


@router.get("/dashboard", response_model=AgencyDashboard)
def agency_dashboard(profile: AgencyProfileDep, db: DbSession) -> AgencyDashboard:
    return agencies.dashboard(db, profile)


@router.get("/profile", response_model=AgencyProfileOut)
def read_agency(profile: AgencyProfileDep, db: DbSession) -> AgencyProfileOut:
    return agencies.agency_out(db, profile, agencies.get_agency(db, profile))


@router.patch("/profile", response_model=AgencyProfileOut)
def update_agency(update: AgencyProfileUpdate, profile: AgencyProfileDep, db: DbSession) -> AgencyProfileOut:
    return agencies.agency_out(db, profile, agencies.update_agency(db, profile, update))


# --------------------------------------------------------------------------- worker list
@router.get("/workers", response_model=list[RosterWorkerOut])
def my_workers(profile: AgencyProfileDep, db: DbSession) -> list[RosterWorkerOut]:
    organisation = agencies.as_organisation(db, profile)
    return [roster.entry_out(db, entry) for entry in roster.entries(db, organisation)]


@router.post("/workers", response_model=RosterWorkerOut, status_code=status.HTTP_201_CREATED)
def invite_worker(data: RosterInvite, profile: AgencyProfileDep, db: DbSession) -> RosterWorkerOut:
    """Ask a worker, by mobile number, to join the list. The worker decides."""
    return roster.entry_out(db, roster.invite(db, profile, agencies.as_organisation(db, profile), data))


@router.post("/workers/{entry_id}/end", response_model=RosterWorkerOut)
def remove_worker(entry_id: uuid.UUID, data: EndReason, profile: AgencyProfileDep, db: DbSession) -> RosterWorkerOut:
    organisation = agencies.as_organisation(db, profile)
    return roster.entry_out(db, roster.end_entry(db, profile, organisation, entry_id, data.reason))


# --------------------------------------------------------------------------- placements
@router.post("/households/preview", response_model=HouseholdPreview)
def preview_household(request: HouseholdLookupRequest, profile: AgencyProfileDep, db: DbSession) -> HouseholdPreview:
    """Who a Household Code belongs to: names and society only."""
    return employment_service.household_preview(employment_service.lookup_household(db, profile, request.code))


@router.get("/placements", response_model=list[PlacementOut])
def my_placements(profile: AgencyProfileDep, db: DbSession) -> list[PlacementOut]:
    return [placements.placement_out(db, p, Role.STAFFING_AGENCY) for p in placements.for_agency(db, profile.id)]


@router.post("/placements", response_model=PlacementOut, status_code=status.HTTP_201_CREATED)
def propose_placement(data: PlacementCreate, profile: AgencyProfileDep, db: DbSession) -> PlacementOut:
    placement = placements.propose(db, profile, agencies.as_organisation(db, profile), data)
    return placements.placement_out(db, placement, Role.STAFFING_AGENCY)


@router.put("/placements/{placement_id}/days", response_model=PlacementOut)
def plan_days(placement_id: uuid.UUID, data: PlacementDays, profile: AgencyProfileDep, db: DbSession) -> PlacementOut:
    """The agency's own note of the working days, for "Working today"."""
    placement = placements.set_days(db, profile, placement_id, data.work_days)
    return placements.placement_out(db, placement, Role.STAFFING_AGENCY)


@router.post("/placements/{placement_id}/leave", response_model=PlacementOut)
def placement_leave(
    placement_id: uuid.UUID, data: PlacementLeave, profile: AgencyProfileDep, db: DbSession
) -> PlacementOut:
    """The worker is away. With `find_stand_in` the same step opens the search for somebody else."""
    return placements.placement_out(db, placements.set_leave(db, profile, placement_id, data), Role.STAFFING_AGENCY)


@router.post("/placements/{placement_id}/back", response_model=PlacementOut)
def placement_back(placement_id: uuid.UUID, profile: AgencyProfileDep, db: DbSession) -> PlacementOut:
    return placements.placement_out(db, placements.end_leave(db, profile, placement_id), Role.STAFFING_AGENCY)


@router.post("/placements/{placement_id}/end", response_model=PlacementOut)
def end_placement(placement_id: uuid.UUID, data: EndReason, profile: AgencyProfileDep, db: DbSession) -> PlacementOut:
    placement = placements.close_by_agency(db, profile, placement_id, data.reason)
    return placements.placement_out(db, placement, Role.STAFFING_AGENCY)


@router.get("/replacement-requests", response_model=list[ReplacementRequestOut])
def replacement_requests(
    profile: AgencyProfileDep, db: DbSession, closed: Annotated[bool, Query(description="Earlier ones instead")] = False
) -> list[ReplacementRequestOut]:
    find = placements.closed_replacements if closed else placements.open_replacements
    return [placements.replacement_out(db, request) for request in find(db, profile.id)]


@router.post("/replacement-requests/{request_id}/refuse", response_model=ReplacementRequestOut)
def refuse_replacement(
    request_id: uuid.UUID, data: EndReason, profile: AgencyProfileDep, db: DbSession
) -> ReplacementRequestOut:
    return placements.replacement_out(db, placements.refuse_replacement(db, profile, request_id, data.reason))


# --------------------------------------------------------------------------- today, and the month for the bill
@router.get("/working-today", response_model=list[PlannedPlacement])
def working_today(profile: AgencyProfileDep, db: DbSession) -> list[PlannedPlacement]:
    """Who is planned for today. An agency never sees whether somebody arrived."""
    return placements.working_today(db, profile.id)


@router.get("/reports/monthly", response_model=MonthlyPlacements)
def monthly_report(profile: AgencyProfileDep, db: DbSession, month: MonthQuery = None) -> MonthlyPlacements:
    return placements.monthly(db, profile.id, chosen_month(month))


@router.get("/reports/monthly.csv", response_class=Response)
def monthly_file(profile: AgencyProfileDep, db: DbSession, month: MonthQuery = None) -> Response:
    chosen = chosen_month(month)
    return csv_file(placements.monthly_csv(db, profile.id, chosen), f"placements-{chosen:%Y-%m}")


# --------------------------------------------------------------------------- history
@router.get("/history", response_model=list[AuditEntryOut])
def history(
    profile: AgencyProfileDep, db: DbSession, offset: Annotated[int, Query(ge=0, le=10_000)] = 0
) -> list[AuditEntryOut]:
    """Everything that happened with this agency's workers and placements."""
    return [AuditEntryOut.model_validate(entry) for entry in audit.history(db, profile.id, offset=offset)]
