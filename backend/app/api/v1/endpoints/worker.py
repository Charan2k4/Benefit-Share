"""Worker-only endpoints. Every route requires role = worker and only ever
touches the caller's own records."""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Query, status

from app.api.deps import DbSession, WorkerProfileDep
from app.core.constants import Role
from app.core.dates import business_today, month_start, parse_month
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
from app.schemas.profile import ProfileOut, WorkerProfileOut, WorkerProfileResponse, WorkerProfileUpdate
from app.schemas.salary import ConsolidatedMonth, WorkerResponseRequest
from app.services import dashboards
from app.services import employment as employment_service
from app.services import profiles as profile_service
from app.services import salary as salary_service

router = APIRouter(prefix="/worker", tags=["worker"])

MonthQuery = Annotated[str | None, Query(pattern=r"^\d{4}-(0[1-9]|1[0-2])$", description="YYYY-MM")]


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
def preview_household(request: HouseholdLookupRequest, _: WorkerProfileDep, db: DbSession) -> HouseholdPreview:
    """Shows who a code belongs to (name, household name, society/city) before sending a request."""
    return employment_service.household_preview(employment_service.lookup_household(db, request.code))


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


# --------------------------------------------------------------------------- M5: earnings
@router.get("/earnings", response_model=ConsolidatedMonth)
def my_earnings(profile: WorkerProfileDep, db: DbSession, month: MonthQuery = None) -> ConsolidatedMonth:
    """Consolidated earnings for one month across all households (default: this month)."""
    chosen = parse_month(month) if month else month_start(business_today())
    return salary_service.worker_month(db, profile, chosen)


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
