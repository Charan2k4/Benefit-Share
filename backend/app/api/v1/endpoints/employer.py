"""Employer-only endpoints. Every route requires role = employer, and every
employment/salary route checks that the employment belongs to the caller."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status
from sqlalchemy.orm import Session

from app.api.deps import DbSession, EmployerProfileDep
from app.api.params import MonthQuery, chosen_month
from app.core.constants import ConnectionRequestStatus, Role
from app.models import EmployerProfile
from app.repositories.employment import EmploymentRepository
from app.repositories.societies import SocietyRepository
from app.schemas.dashboard import EmployerDashboard
from app.schemas.employment import (
    ConnectionApproval,
    ConnectionRejection,
    ConnectionRequestOut,
    EmploymentDetail,
    EmploymentSummary,
    EmploymentUpdate,
    SalaryArrangementOut,
)
from app.schemas.organisation import PlacementOut, ReplacementRequestCreate, ReplacementRequestOut
from app.schemas.profile import (
    EmployerProfileOut,
    EmployerProfileResponse,
    EmployerProfileUpdate,
    ProfileOut,
    SocietySummary,
)
from app.schemas.salary import (
    AdjustmentCreate,
    AdvanceCreate,
    AdvanceDeductionCreate,
    AdvanceOut,
    BonusCreate,
    ConsolidatedMonth,
    OvertimeCreate,
    PaymentCreate,
    SalaryArrangementCreate,
    TransactionOut,
    VoidRequest,
)
from app.schemas.schedule import ScheduleCreate
from app.schemas.society import HouseholdSociety, SocietyDirectoryEntry, YesNo
from app.services import dashboards, placements, schedules, society_homes, society_links
from app.services import employment as employment_service
from app.services import profiles as profile_service
from app.services import salary as salary_service
from app.services.salary import advance_out, load_ledger, transaction_out

router = APIRouter(prefix="/employer", tags=["employer"])

StatusQuery = Annotated[ConnectionRequestStatus | None, Query()]


def employer_out(db: Session, employer: EmployerProfile) -> EmployerProfileOut:
    society = SocietyRepository(db).get(employer.society_id) if employer.society_id else None
    return EmployerProfileOut(
        household_name=employer.household_name,
        household_size=employer.household_size,
        household_address=employer.household_address,
        additional_information=employer.additional_information,
        society=SocietySummary.model_validate(society) if society else None,
        household_code=employer.connection_code,
        household_code_works=employment_service.code_works(employer),
        household_code_expires_at=employer.connection_code_expires_at,
        updated_at=employer.updated_at,
    )


# --------------------------------------------------------------------------- profile / household
@router.get("/profile", response_model=EmployerProfileResponse)
def read_employer_profile(profile: EmployerProfileDep, db: DbSession) -> EmployerProfileResponse:
    employer = profile_service.get_employer_details(db, profile)
    return EmployerProfileResponse(profile=ProfileOut.model_validate(profile), employer=employer_out(db, employer))


@router.patch("/profile", response_model=EmployerProfileOut)
def update_employer_profile(
    update: EmployerProfileUpdate, profile: EmployerProfileDep, db: DbSession
) -> EmployerProfileOut:
    return employer_out(db, profile_service.update_employer(db, profile, update))


@router.post("/household-code", response_model=EmployerProfileOut)
def new_household_code(profile: EmployerProfileDep, db: DbSession) -> EmployerProfileOut:
    """Issue a new Household Code. The old code stops working immediately."""
    employer = profile_service.get_employer_details(db, profile)
    return employer_out(db, employment_service.new_household_code(db, employer))


@router.post("/household-code/stop", response_model=EmployerProfileOut)
def stop_household_code(profile: EmployerProfileDep, db: DbSession) -> EmployerProfileOut:
    """Switch the code off (with its QR code and link) without making a new one."""
    employer = profile_service.get_employer_details(db, profile)
    return employer_out(db, employment_service.stop_household_code(db, employer))


@router.get("/societies", response_model=list[SocietyDirectoryEntry])
def list_societies(_: EmployerProfileDep, db: DbSession) -> list[SocietyDirectoryEntry]:
    """Society names and cities only, so an employer can pick their society."""
    return [SocietyDirectoryEntry.model_validate(s) for s in SocietyRepository(db).list_directory()]


@router.get("/society", response_model=HouseholdSociety)
def my_society(profile: EmployerProfileDep, db: DbSession) -> HouseholdSociety:
    """The society this home belongs to, and what the society wants to know."""
    return society_homes.household_view(db, profile)


@router.post("/society/answer", response_model=HouseholdSociety)
def answer_society(data: YesNo, profile: EmployerProfileDep, db: DbSession) -> HouseholdSociety:
    return society_homes.answer_society(db, profile, accept=data.accept)


@router.post("/society/workers/{link_id}/answer", response_model=HouseholdSociety)
def answer_home_worker(link_id: uuid.UUID, data: YesNo, profile: EmployerProfileDep, db: DbSession) -> HouseholdSociety:
    """ "Does this person work in your home?" Asked only after the worker said yes."""
    society_links.answer(db, profile, link_id, accept=data.accept)
    return society_homes.household_view(db, profile)


@router.post("/society/workers/{link_id}/end", response_model=HouseholdSociety)
def end_home_worker(link_id: uuid.UUID, profile: EmployerProfileDep, db: DbSession) -> HouseholdSociety:
    society_links.end(db, profile, link_id)
    return society_homes.household_view(db, profile)


@router.get("/dashboard", response_model=EmployerDashboard)
def employer_dashboard(profile: EmployerProfileDep, db: DbSession) -> EmployerDashboard:
    employer = profile_service.get_employer_details(db, profile)
    return dashboards.employer_dashboard(db, profile, employer, employer_out(db, employer))


# --------------------------------------------------------------------------- M4: requests
@router.get("/connection-requests", response_model=list[ConnectionRequestOut])
def incoming_requests(
    profile: EmployerProfileDep, db: DbSession, status: StatusQuery = None
) -> list[ConnectionRequestOut]:
    requests = EmploymentRepository(db).requests_for_employer(profile.id, status.value if status else None)
    return [employment_service.request_out_for_employer(db, r) for r in requests]


@router.post("/connection-requests/{request_id}/approve", response_model=EmploymentDetail)
def approve_request(
    request_id: uuid.UUID, approval: ConnectionApproval, profile: EmployerProfileDep, db: DbSession
) -> EmploymentDetail:
    employment = employment_service.approve_request(db, profile, request_id, approval)
    return employment_service.employment_detail(db, employment, Role.EMPLOYER)


@router.post("/connection-requests/{request_id}/reject", response_model=ConnectionRequestOut)
def reject_request(
    request_id: uuid.UUID, rejection: ConnectionRejection, profile: EmployerProfileDep, db: DbSession
) -> ConnectionRequestOut:
    request = employment_service.reject_request(db, profile, request_id, rejection.response_note)
    return employment_service.request_out_for_employer(db, request)


# --------------------------------------------------------------------------- M4: employments
@router.get("/employments", response_model=list[EmploymentSummary])
def my_workers(profile: EmployerProfileDep, db: DbSession) -> list[EmploymentSummary]:
    return [
        employment_service.employment_summary(db, e, Role.EMPLOYER)
        for e in EmploymentRepository(db).employments_for_employer(profile.id)
    ]


@router.patch("/employments/{employment_id}", response_model=EmploymentDetail)
def update_employment(
    employment_id: uuid.UUID, update: EmploymentUpdate, profile: EmployerProfileDep, db: DbSession
) -> EmploymentDetail:
    employment = employment_service.update_employment(db, profile, employment_id, update)
    return employment_service.employment_detail(db, employment, Role.EMPLOYER)


@router.post("/employments/{employment_id}/schedule", response_model=EmploymentDetail)
def set_schedule(
    employment_id: uuid.UUID, data: ScheduleCreate, profile: EmployerProfileDep, db: DbSession
) -> EmploymentDetail:
    """Agree on working days and times from a date. Earlier days keep the earlier times."""
    employment = schedules.set_schedule(db, profile, employment_id, data)
    return employment_service.employment_detail(db, employment, Role.EMPLOYER)


# --------------------------------------------------------------------------- staffing agencies
@router.get("/placements", response_model=list[PlacementOut])
def agency_placements(profile: EmployerProfileDep, db: DbSession) -> list[PlacementOut]:
    """Workers who came through a staffing agency."""
    return [placements.placement_out(db, p, Role.EMPLOYER) for p in placements.for_household(db, profile.id)]


@router.post(
    "/placements/{placement_id}/replacement", response_model=ReplacementRequestOut, status_code=status.HTTP_201_CREATED
)
def ask_replacement(
    placement_id: uuid.UUID, data: ReplacementRequestCreate, profile: EmployerProfileDep, db: DbSession
) -> ReplacementRequestOut:
    return placements.replacement_out(db, placements.ask_replacement(db, profile, placement_id, data))


@router.post("/placements/{placement_id}/replacement/cancel", status_code=status.HTTP_204_NO_CONTENT)
def cancel_replacement(placement_id: uuid.UUID, profile: EmployerProfileDep, db: DbSession) -> None:
    placements.cancel_replacement(db, profile, placement_id)


# --------------------------------------------------------------------------- M5: salary
@router.post(
    "/employments/{employment_id}/salary", response_model=SalaryArrangementOut, status_code=status.HTTP_201_CREATED
)
def set_monthly_salary(
    employment_id: uuid.UUID, data: SalaryArrangementCreate, profile: EmployerProfileDep, db: DbSession
) -> SalaryArrangementOut:
    return SalaryArrangementOut.model_validate(salary_service.set_salary(db, profile, employment_id, data))


@router.post(
    "/employments/{employment_id}/payments", response_model=TransactionOut, status_code=status.HTTP_201_CREATED
)
def record_payment(
    employment_id: uuid.UUID, data: PaymentCreate, profile: EmployerProfileDep, db: DbSession
) -> TransactionOut:
    return transaction_out(salary_service.record_payment(db, profile, employment_id, data))


@router.post("/employments/{employment_id}/advances", response_model=AdvanceOut, status_code=status.HTTP_201_CREATED)
def record_advance(
    employment_id: uuid.UUID, data: AdvanceCreate, profile: EmployerProfileDep, db: DbSession
) -> AdvanceOut:
    advance = salary_service.record_advance(db, profile, employment_id, data)
    return _advance_response(db, profile, employment_id, advance.id)


@router.post(
    "/employments/{employment_id}/advances/{advance_id}/deductions",
    response_model=TransactionOut,
    status_code=status.HTTP_201_CREATED,
)
def deduct_advance(
    employment_id: uuid.UUID,
    advance_id: uuid.UUID,
    data: AdvanceDeductionCreate,
    profile: EmployerProfileDep,
    db: DbSession,
) -> TransactionOut:
    return transaction_out(salary_service.deduct_advance(db, profile, employment_id, advance_id, data))


@router.post("/employments/{employment_id}/advances/{advance_id}/waive", response_model=AdvanceOut)
def waive_advance(
    employment_id: uuid.UUID, advance_id: uuid.UUID, profile: EmployerProfileDep, db: DbSession
) -> AdvanceOut:
    salary_service.waive_advance(db, profile, employment_id, advance_id)
    return _advance_response(db, profile, employment_id, advance_id)


@router.post("/employments/{employment_id}/advances/{advance_id}/void", response_model=AdvanceOut)
def void_advance(
    employment_id: uuid.UUID, advance_id: uuid.UUID, data: VoidRequest, profile: EmployerProfileDep, db: DbSession
) -> AdvanceOut:
    salary_service.void_advance(db, profile, employment_id, advance_id, data)
    return _advance_response(db, profile, employment_id, advance_id)


@router.post("/employments/{employment_id}/bonuses", response_model=TransactionOut, status_code=status.HTTP_201_CREATED)
def record_bonus(
    employment_id: uuid.UUID, data: BonusCreate, profile: EmployerProfileDep, db: DbSession
) -> TransactionOut:
    return transaction_out(salary_service.record_bonus(db, profile, employment_id, data))


@router.post(
    "/employments/{employment_id}/adjustments", response_model=TransactionOut, status_code=status.HTTP_201_CREATED
)
def record_adjustment(
    employment_id: uuid.UUID, data: AdjustmentCreate, profile: EmployerProfileDep, db: DbSession
) -> TransactionOut:
    return transaction_out(salary_service.record_adjustment(db, profile, employment_id, data))


@router.post(
    "/employments/{employment_id}/overtime", response_model=TransactionOut, status_code=status.HTTP_201_CREATED
)
def record_overtime(
    employment_id: uuid.UUID, data: OvertimeCreate, profile: EmployerProfileDep, db: DbSession
) -> TransactionOut:
    return transaction_out(salary_service.record_overtime(db, profile, employment_id, data))


@router.post("/employments/{employment_id}/transactions/{transaction_id}/void", response_model=TransactionOut)
def void_transaction(
    employment_id: uuid.UUID,
    transaction_id: uuid.UUID,
    data: VoidRequest,
    profile: EmployerProfileDep,
    db: DbSession,
) -> TransactionOut:
    return transaction_out(salary_service.void_transaction(db, profile, employment_id, transaction_id, data))


@router.get("/salary-overview", response_model=ConsolidatedMonth)
def salary_overview(profile: EmployerProfileDep, db: DbSession, month: MonthQuery = None) -> ConsolidatedMonth:
    """This employer's salary bill for one month, per worker. Only their own workers."""
    return salary_service.employer_month(db, profile, chosen_month(month))


def _advance_response(db: Session, profile, employment_id: uuid.UUID, advance_id: uuid.UUID) -> AdvanceOut:
    employment = employment_service.get_employer_employment(db, profile, employment_id)
    ledger = load_ledger(db, employment)
    advance = next(a for a in ledger.advances if a.id == advance_id)
    return advance_out(advance, ledger.transactions)
