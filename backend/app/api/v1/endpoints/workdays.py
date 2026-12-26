"""Attendance, leave, holidays and calendars (M6).

Workers write attendance and ask for leave. Households answer and add
holidays. Societies and agencies have no access to any of it.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.api.deps import DbSession, EmployerProfileDep, EmploymentPartyDep, WorkerProfileDep
from app.api.params import MonthQuery, chosen_month
from app.core.constants import LeaveStatus, Role
from app.repositories.employment import EmploymentRepository
from app.schemas.employment import EmploymentDetail
from app.schemas.workdays import (
    ArrivalAlerts,
    AttendanceAdd,
    AttendanceConfirm,
    AttendanceCorrection,
    AttendanceDispute,
    AttendanceOut,
    CalendarOut,
    CheckIn,
    CheckOut,
    HolidayCreate,
    HolidayOut,
    LeaveAnswer,
    LeaveCreate,
    LeaveOut,
    WaitingAttendance,
)
from app.services import attendance, leave, workdays
from app.services.employment import employment_detail, get_party_employment, viewer_role

worker_router = APIRouter(prefix="/worker", tags=["attendance and leave"])
employer_router = APIRouter(prefix="/employer", tags=["attendance and leave"])
shared_router = APIRouter(prefix="/employments", tags=["attendance and leave"])


# --------------------------------------------------------------------------- both sides of one employment
@shared_router.get("/{employment_id}/calendar", response_model=CalendarOut)
def employment_calendar(
    employment_id: uuid.UUID, profile: EmploymentPartyDep, db: DbSession, month: MonthQuery = None
) -> CalendarOut:
    employment = get_party_employment(db, profile, employment_id)
    return workdays.calendar(db, [employment], viewer_role(profile, employment), chosen_month(month))


# --------------------------------------------------------------------------- worker
@worker_router.get("/calendar", response_model=CalendarOut)
def my_calendar(profile: WorkerProfileDep, db: DbSession, month: MonthQuery = None) -> CalendarOut:
    """All households in one calendar, with a summary of the month for each of them."""
    jobs = EmploymentRepository(db).employments_for_worker(profile.id)
    return workdays.calendar(db, jobs, Role.WORKER, chosen_month(month))


@worker_router.post("/attendance/check-in", response_model=AttendanceOut, status_code=status.HTTP_201_CREATED)
def check_in(data: CheckIn, profile: WorkerProfileDep, db: DbSession) -> AttendanceOut:
    return attendance.check_in(db, profile, data.employment_id)


@worker_router.post("/attendance", response_model=AttendanceOut, status_code=status.HTTP_201_CREATED)
def add_attendance(data: AttendanceAdd, profile: WorkerProfileDep, db: DbSession) -> AttendanceOut:
    return attendance.add(db, profile, data)


@worker_router.post("/attendance/{record_id}/check-out", response_model=AttendanceOut)
def check_out(record_id: uuid.UUID, data: CheckOut, profile: WorkerProfileDep, db: DbSession) -> AttendanceOut:
    return attendance.check_out(db, profile, record_id, data.finished_at)


@worker_router.post("/attendance/{record_id}/correct", response_model=AttendanceOut)
def correct_attendance(
    record_id: uuid.UUID, data: AttendanceCorrection, profile: WorkerProfileDep, db: DbSession
) -> AttendanceOut:
    return attendance.correct(db, profile, record_id, data)


@worker_router.post("/attendance/{record_id}/cancel", status_code=status.HTTP_204_NO_CONTENT)
def cancel_attendance(record_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> None:
    attendance.cancel(db, profile, record_id)


@worker_router.get("/leave", response_model=list[LeaveOut])
def my_leave(profile: WorkerProfileDep, db: DbSession) -> list[LeaveOut]:
    return leave.for_worker(db, profile)


@worker_router.post("/leave", response_model=list[LeaveOut], status_code=status.HTTP_201_CREATED)
def ask_for_leave(data: LeaveCreate, profile: WorkerProfileDep, db: DbSession) -> list[LeaveOut]:
    return leave.ask(db, profile, data)


@worker_router.post("/leave/{request_id}/cancel", response_model=LeaveOut)
def cancel_leave(request_id: uuid.UUID, profile: WorkerProfileDep, db: DbSession) -> LeaveOut:
    return leave.cancel(db, profile, request_id)


# --------------------------------------------------------------------------- employer
@employer_router.get("/calendar", response_model=CalendarOut)
def household_calendar(profile: EmployerProfileDep, db: DbSession, month: MonthQuery = None) -> CalendarOut:
    jobs = EmploymentRepository(db).employments_for_employer(profile.id)
    return workdays.calendar(db, jobs, Role.EMPLOYER, chosen_month(month))


@employer_router.get("/attendance/waiting", response_model=list[WaitingAttendance])
def attendance_waiting(profile: EmployerProfileDep, db: DbSession) -> list[WaitingAttendance]:
    return attendance.waiting(db, profile)


@employer_router.post("/attendance/confirm")
def confirm_attendance(data: AttendanceConfirm, profile: EmployerProfileDep, db: DbSession) -> dict[str, int]:
    return {"confirmed": attendance.confirm(db, profile, data.records)}


@employer_router.post("/attendance/{record_id}/dispute", response_model=AttendanceOut)
def dispute_attendance(
    record_id: uuid.UUID, data: AttendanceDispute, profile: EmployerProfileDep, db: DbSession
) -> AttendanceOut:
    return attendance.dispute(db, profile, record_id, data.reason)


@employer_router.post("/attendance/{record_id}/reopen", response_model=AttendanceOut)
def undo_confirmation(record_id: uuid.UUID, profile: EmployerProfileDep, db: DbSession) -> AttendanceOut:
    """Take back a confirmation, so the times can be corrected."""
    return attendance.reopen(db, profile, record_id)


@employer_router.put("/employments/{employment_id}/arrival-alerts", response_model=EmploymentDetail)
def set_arrival_alerts(
    employment_id: uuid.UUID, data: ArrivalAlerts, profile: EmployerProfileDep, db: DbSession
) -> EmploymentDetail:
    """Switch the messages about late arrivals of this worker on or off."""
    employment = attendance.set_arrival_alerts(db, profile, employment_id, data.on)
    return employment_detail(db, employment, Role.EMPLOYER)


@employer_router.get("/leave", response_model=list[LeaveOut])
def leave_requests(
    profile: EmployerProfileDep, db: DbSession, status: Annotated[LeaveStatus | None, Query()] = None
) -> list[LeaveOut]:
    return leave.for_employer(db, profile, status)


@employer_router.post("/leave/{request_id}/approve", response_model=LeaveOut)
def approve_leave(request_id: uuid.UUID, data: LeaveAnswer, profile: EmployerProfileDep, db: DbSession) -> LeaveOut:
    return leave.answer(db, profile, request_id, approve=True, note=data.note)


@employer_router.post("/leave/{request_id}/reject", response_model=LeaveOut)
def reject_leave(request_id: uuid.UUID, data: LeaveAnswer, profile: EmployerProfileDep, db: DbSession) -> LeaveOut:
    return leave.answer(db, profile, request_id, approve=False, note=data.note)


@employer_router.get("/holidays", response_model=list[HolidayOut])
def household_holidays(profile: EmployerProfileDep, db: DbSession) -> list[HolidayOut]:
    return leave.holidays(db, profile)


@employer_router.post("/holidays", response_model=HolidayOut, status_code=status.HTTP_201_CREATED)
def add_holiday(data: HolidayCreate, profile: EmployerProfileDep, db: DbSession) -> HolidayOut:
    return leave.add_holiday(db, profile, data)


@employer_router.post("/holidays/{holiday_id}/cancel", status_code=status.HTTP_204_NO_CONTENT)
def cancel_holiday(holiday_id: uuid.UUID, profile: EmployerProfileDep, db: DbSession) -> None:
    leave.cancel_holiday(db, profile, holiday_id)
