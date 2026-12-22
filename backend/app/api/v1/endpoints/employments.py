"""Endpoints shared by the two parties of an employment (its worker and its employer).

Role check: worker or employer only (society admins get 403).
Ownership check: the service returns 404 unless the caller is THIS employment's
worker or employer, so one employer can never open another employer's records.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.api.deps import DbSession, EmploymentPartyDep
from app.core.dates import business_today, month_start, parse_month
from app.schemas.employment import EmploymentDetail, EmploymentEnd, EmploymentLetter
from app.schemas.salary import EmploymentSalaryOverview, SalaryStatement
from app.services import employment as employment_service
from app.services import salary as salary_service

router = APIRouter(prefix="/employments", tags=["employments"])

MonthQuery = Annotated[str | None, Query(pattern=r"^\d{4}-(0[1-9]|1[0-2])$", description="YYYY-MM")]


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


def _month(month: str | None):
    return parse_month(month) if month else month_start(business_today())


@router.get("/{employment_id}/statement", response_model=SalaryStatement)
def salary_statement(
    employment_id: uuid.UUID, profile: EmploymentPartyDep, db: DbSession, month: MonthQuery = None
) -> SalaryStatement:
    return salary_service.statement(db, profile, employment_id, _month(month))


@router.get("/{employment_id}/statement.csv")
def salary_statement_csv(
    employment_id: uuid.UUID, profile: EmploymentPartyDep, db: DbSession, month: MonthQuery = None
) -> Response:
    data = salary_service.statement(db, profile, employment_id, _month(month))
    filename = f"salary-statement-{data.month}-{data.reference}.csv"
    return Response(
        content=salary_service.statement_csv(data),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
