"""Worker-only endpoints. Every route requires role = worker and only ever
touches the caller's own records."""

import uuid
from typing import Literal

from fastapi import APIRouter, status

from app.api.deps import DbSession, WorkerProfileDep
from app.api.params import MonthQuery, chosen_month
from app.core.constants import Role
from app.repositories.employment import EmploymentRepository
from app.schemas.dashboard import WorkerDashboard
from app.schemas.employment import (
    ConnectionRequestCreate,
    ConnectionRequestOut,
    EmploymentDetail,
    EmploymentSummary,
    HouseholdLookupRequest,
    HouseholdPreview,
)
from app.schemas.organisation import EndReason, PlacementOut, WorkerOrganisationOut
from app.schemas.profile import ProfileOut, WorkerProfileOut, WorkerProfileResponse, WorkerProfileUpdate
from app.schemas.salary import ConsolidatedMonth, WorkerResponseRequest
from app.schemas.society import YesNo
from app.services import dashboards, placements, roster, society_links
from app.services import employment as employment_service
from app.services import profiles as profile_service
from app.services import salary as salary_service

router = APIRouter(prefix="/worker", tags=["worker"])


@router.get("/profile", response_model=WorkerProfileResponse)
def read_worker_profile(profile: WorkerProfileDep, db: DbSession) -> WorkerProfileResponse:
    worker = profile_service.get_worker_details(db, profile)
    return WorkerProfileResponse(
        profile=ProfileOut.model_validate(profile), worker=WorkerProfileOut.model_validate(worker)
    )


@router.patch("/profile", response_model=WorkerProfileOut)
def update_worker_profile(update: WorkerProfileUpdate, profile: WorkerProfileDep, db: DbSession) -> WorkerProfileOut:
    return WorkerProfileOut.model_validate(profile_service.update_worker(db, profile, update))


@router.get("/dashboard", response_model=WorkerDashboard)
def worker_dashboard(profile: WorkerProfileDep, db: DbSession) -> WorkerDashboard:
    return dashboards.worker_dashboard(db, profile)


# --------------------------------------------------------------------------- M4: connections
@router.post("/households/preview", response_model=HouseholdPreview)
def preview_household(request: HouseholdLookupRequest, profile: WorkerProfileDep, db: DbSession) -> HouseholdPreview:
    """Shows who a code belongs to (name, household name, society/city) before sending a request."""
    return employment_service.household_preview(employment_service.lookup_household(db, profile, request.code))


@router.post("/connection-requests", response_model=ConnectionRequestOut, status_code=status.HTTP_201_CREATED)
def send_connection_request(
    request: ConnectionRequestCreate, profile: WorkerProfileDep, db: DbSession
) -> ConnectionRequestOut:
    created = employment_service.create_request(db, profile, request.code, request.message)
    return employment_service.request_out_for_worker(db, created)


@router.get("/connection-requests", response_model=list[ConnectionRequestOut])
def my_connection_requests(profile: WorkerProfileDep, db: DbSession) -> list[ConnectionRequestOut]:
    return [
        employment_service.request_out_for_worker(db, r)
        for r in EmploymentRepository(db).requests_for_worker(profile.id)
    ]


@router.post("/connection-requests/{request_id}/cancel", response_model=ConnectionRequestOut)
def cancel_connection_request(request_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> ConnectionRequestOut:
    return employment_service.request_out_for_worker(db, employment_service.cancel_request(db, profile, request_id))


@router.get("/employments", response_model=list[EmploymentSummary])
def my_employments(profile: WorkerProfileDep, db: DbSession) -> list[EmploymentSummary]:
    """All households this worker works (or worked) for: the consolidated view."""
    return [
        employment_service.employment_summary(db, e, Role.WORKER)
        for e in EmploymentRepository(db).employments_for_worker(profile.id)
    ]


@router.post("/employments/{employment_id}/acknowledge", response_model=EmploymentDetail)
def acknowledge_employment(employment_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> EmploymentDetail:
    employment = employment_service.acknowledge_employment(db, profile, employment_id)
    return employment_service.employment_detail(db, employment, Role.WORKER)


# --------------------------------------------------------------------------- agencies and societies
@router.get("/organisations", response_model=list[WorkerOrganisationOut])
def my_organisations(profile: WorkerProfileDep, db: DbSession) -> list[WorkerOrganisationOut]:
    """Agencies and societies that have (or want) this worker on their list."""
    return [roster.worker_view(db, entry) for entry in roster.for_worker(db, profile)]


@router.post("/organisations/{entry_id}/accept", response_model=WorkerOrganisationOut)
def accept_organisation(entry_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> WorkerOrganisationOut:
    return roster.worker_view(db, roster.answer(db, profile, entry_id, accept=True))


@router.post("/organisations/{entry_id}/decline", response_model=WorkerOrganisationOut)
def decline_organisation(entry_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> WorkerOrganisationOut:
    return roster.worker_view(db, roster.answer(db, profile, entry_id, accept=False))


@router.post("/organisations/{entry_id}/leave", response_model=WorkerOrganisationOut)
def leave_organisation(
    entry_id: uuid.UUID, data: EndReason, profile: WorkerProfileDep, db: DbSession
) -> WorkerOrganisationOut:
    return roster.worker_view(db, roster.leave(db, profile, entry_id, data.reason))


@router.post("/homes/{link_id}/answer", status_code=status.HTTP_204_NO_CONTENT)
def answer_home(link_id: uuid.UUID, data: YesNo, profile: WorkerProfileDep, db: DbSession) -> None:
    """A society asks: do you work in this home?"""
    society_links.answer(db, profile, link_id, accept=data.accept)


@router.post("/homes/{link_id}/end", status_code=status.HTTP_204_NO_CONTENT)
def end_home(link_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> None:
    society_links.end(db, profile, link_id)


@router.get("/placements", response_model=list[PlacementOut])
def my_placements(profile: WorkerProfileDep, db: DbSession) -> list[PlacementOut]:
    return [placements.placement_out(db, p, Role.WORKER) for p in placements.for_worker(db, profile.id)]


@router.post("/placements/{placement_id}/accept", response_model=PlacementOut)
def accept_placement(placement_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> PlacementOut:
    """Say yes to an agency's offer. The household still has to approve."""
    return placements.placement_out(db, placements.accept(db, profile, placement_id), Role.WORKER)


@router.post("/placements/{placement_id}/decline", response_model=PlacementOut)
def decline_placement(
    placement_id: uuid.UUID, data: EndReason, profile: WorkerProfileDep, db: DbSession
) -> PlacementOut:
    return placements.placement_out(db, placements.decline(db, profile, placement_id, data.reason), Role.WORKER)


# --------------------------------------------------------------------------- M5: earnings
@router.get("/earnings", response_model=ConsolidatedMonth)
def my_earnings(profile: WorkerProfileDep, db: DbSession, month: MonthQuery = None) -> ConsolidatedMonth:
    """Consolidated earnings for one month across all households (default: this month)."""
    return salary_service.worker_month(db, profile, chosen_month(month))


@router.post("/salary-records/{kind}/{record_id}/respond")
def respond_to_salary_record(
    kind: Literal["transactions", "advances"],
    record_id: uuid.UUID,
    response: WorkerResponseRequest,
    profile: WorkerProfileDep,
    db: DbSession,
) -> dict:
    """Acknowledge or dispute a payment, deduction, bonus, adjustment or advance."""
    record = salary_service.respond(db, profile, kind, record_id, response)
    return {"id": record.id, "worker_status": record.worker_status, "worker_note": record.worker_note}
