"""Endpoints shared by the two parties of an employment (its worker and its employer).

Role check: worker or employer only (society admins get 403).
Ownership check: the service returns 404 unless the caller is THIS employment's
worker or employer, so one employer can never open another employer's records.
"""

import uuid

from fastapi import APIRouter, Response

from app.api.deps import DbSession, EmploymentPartyDep
from app.api.files import csv_file
from app.api.params import MonthQuery, chosen_month
from app.schemas.employment import EmploymentDetail, EmploymentEnd, EmploymentLetter
from app.schemas.salary import EmploymentSalaryOverview, SalaryStatement
from app.services import employment as employment_service
from app.services import salary as salary_service

router = APIRouter(prefix="/employments", tags=["employments"])


@router.get("/{employment_id}", response_model=EmploymentDetail)
def read_employment(employment_id: uuid.UUID, profile: EmploymentPartyDep, db: DbSession) -> EmploymentDetail:
    employment = employment_service.get_party_employment(db, profile, employment_id)
    return employment_service.employment_detail(db, employment, employment_service.viewer_role(profile, employment))


@router.post("/{employment_id}/end", response_model=EmploymentDetail)
def end_employment(
    employment_id: uuid.UUID, end: EmploymentEnd, profile: EmploymentPartyDep, db: DbSession
) -> EmploymentDetail:
    employment = employment_service.end_employment(db, profile, employment_id, end)
    return employment_service.employment_detail(db, employment, employment_service.viewer_role(profile, employment))


@router.get("/{employment_id}/salary", response_model=EmploymentSalaryOverview)
def salary_overview(employment_id: uuid.UUID, profile: EmploymentPartyDep, db: DbSession) -> EmploymentSalaryOverview:
    return salary_service.employment_overview(db, profile, employment_id)


@router.get("/{employment_id}/letter", response_model=EmploymentLetter)
def employment_letter(employment_id: uuid.UUID, profile: EmploymentPartyDep, db: DbSession) -> EmploymentLetter:
    """Data for the employment confirmation letter (approved employments only)."""
    return employment_service.employment_letter(db, profile, employment_id)


@router.get("/{employment_id}/statement", response_model=SalaryStatement)
def salary_statement(
    employment_id: uuid.UUID, profile: EmploymentPartyDep, db: DbSession, month: MonthQuery = None
) -> SalaryStatement:
    return salary_service.statement(db, profile, employment_id, chosen_month(month))


@router.get("/{employment_id}/statement.csv")
def salary_statement_csv(
    employment_id: uuid.UUID, profile: EmploymentPartyDep, db: DbSession, month: MonthQuery = None
) -> Response:
    data = salary_service.statement(db, profile, employment_id, chosen_month(month))
    return csv_file(salary_service.statement_csv(data), f"salary-statement-{data.month}-{data.reference}")
