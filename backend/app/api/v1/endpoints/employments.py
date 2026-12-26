"""Endpoints shared by the two parties of an employment (its worker and its employer).

Role check: worker or employer only (society admins get 403).
Ownership check: the service returns 404 unless the caller is THIS employment's
worker or employer, so one employer can never open another employer's records.
"""

import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy.orm import Session

from app.api.deps import DbSession, EmploymentPartyDep
from app.api.files import csv_file
from app.api.params import MonthQuery, chosen_month
from app.models import Employment, Profile
from app.schemas.employment import (
    EmploymentDetail,
    EmploymentEnd,
    EmploymentLetterOut,
    EndingPreview,
    TimelineEntry,
)
from app.schemas.salary import EmploymentSalaryOverview, SalaryStatement
from app.schemas.schedule import ScheduleAnswer, ScheduleProposal
from app.services import employment as employment_service
from app.services import employment_endings, employment_letters, schedule_changes, work_history
from app.services import salary as salary_service

router = APIRouter(prefix="/employments", tags=["employments"])


def _detail(db: Session, employment: Employment, profile: Profile) -> EmploymentDetail:
    return employment_service.employment_detail(db, employment, employment_service.viewer_role(profile, employment))


@router.get("/{employment_id}", response_model=EmploymentDetail)
def read_employment(employment_id: uuid.UUID, profile: EmploymentPartyDep, db: DbSession) -> EmploymentDetail:
    return _detail(db, employment_service.get_party_employment(db, profile, employment_id), profile)


@router.get("/{employment_id}/timeline", response_model=list[TimelineEntry])
def employment_timeline(employment_id: uuid.UUID, profile: EmploymentPartyDep, db: DbSession) -> list[TimelineEntry]:
    """Everything that happened in this job, newest first: who entered, changed, questioned or confirmed what."""
    return work_history.timeline(db, profile, employment_id)


# --------------------------------------------------------------------------- the last day of work
@router.get("/{employment_id}/ending", response_model=EndingPreview)
def preview_ending(
    employment_id: uuid.UUID, last_day: Annotated[date, Query()], profile: EmploymentPartyDep, db: DbSession
) -> EndingPreview:
    """What is still open on a last working day. Changes nothing."""
    return employment_endings.preview(db, profile, employment_id, last_day)


@router.post("/{employment_id}/end", response_model=EmploymentDetail)
def end_employment(
    employment_id: uuid.UUID, end: EmploymentEnd, profile: EmploymentPartyDep, db: DbSession
) -> EmploymentDetail:
    return _detail(db, employment_endings.end(db, profile, employment_id, end), profile)


@router.post("/{employment_id}/end/confirm", response_model=EmploymentDetail)
def confirm_ending(employment_id: uuid.UUID, profile: EmploymentPartyDep, db: DbSession) -> EmploymentDetail:
    """The other side agrees with the last working day."""
    return _detail(db, employment_endings.confirm(db, profile, employment_id), profile)


# --------------------------------------------------------------------------- working times
@router.post("/{employment_id}/schedule-changes", response_model=EmploymentDetail)
def suggest_times(
    employment_id: uuid.UUID, data: ScheduleProposal, profile: EmploymentPartyDep, db: DbSession
) -> EmploymentDetail:
    """Suggest other working times. Nothing changes until the other side says yes."""
    return _detail(db, schedule_changes.propose(db, profile, employment_id, data), profile)


@router.post("/{employment_id}/schedule-changes/{change_id}/answer", response_model=EmploymentDetail)
def answer_times(
    employment_id: uuid.UUID, change_id: uuid.UUID, data: ScheduleAnswer, profile: EmploymentPartyDep, db: DbSession
) -> EmploymentDetail:
    employment = schedule_changes.answer(db, profile, employment_id, change_id, accept=data.accept, note=data.note)
    return _detail(db, employment, profile)


@router.post("/{employment_id}/schedule-changes/{change_id}/cancel", response_model=EmploymentDetail)
def cancel_times(
    employment_id: uuid.UUID, change_id: uuid.UUID, profile: EmploymentPartyDep, db: DbSession
) -> EmploymentDetail:
    return _detail(db, schedule_changes.cancel(db, profile, employment_id, change_id), profile)


# --------------------------------------------------------------------------- salary and papers
@router.get("/{employment_id}/salary", response_model=EmploymentSalaryOverview)
def salary_overview(employment_id: uuid.UUID, profile: EmploymentPartyDep, db: DbSession) -> EmploymentSalaryOverview:
    return salary_service.employment_overview(db, profile, employment_id)


@router.get("/{employment_id}/letter", response_model=EmploymentLetterOut)
def employment_letter(
    employment_id: uuid.UUID, profile: EmploymentPartyDep, db: DbSession, preview: bool = False
) -> EmploymentLetterOut:
    """The employment letter as it was created. `preview`: how a new one would look (household only)."""
    return employment_letters.letter(db, profile, employment_id, preview=preview)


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
