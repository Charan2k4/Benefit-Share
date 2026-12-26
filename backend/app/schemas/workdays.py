"""Attendance, leave, holidays and calendars (M6).

Times in answers are local times of the household with their offset, for
example "2026-12-24T08:02:00+05:30", so a phone set to another time zone still
shows the time that was agreed.
"""

import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator

from app.core.constants import LeaveReason
from app.schemas.common import ClockTime, StrictModel, optional_text, required_text


# --------------------------------------------------------------------------- requests
class CheckIn(StrictModel):
    employment_id: uuid.UUID


class CheckOut(StrictModel):
    # Only when the worker forgot to press the button: when did you finish?
    finished_at: ClockTime | None = None


class AttendanceAdd(StrictModel):
    """A day the worker forgot to check in for. The household still has to confirm it."""

    employment_id: uuid.UUID
    work_date: date
    start_time: ClockTime
    # Earlier than start_time: the work ended on the next day.
    end_time: ClockTime
    note: optional_text(300) = None


class AttendanceCorrection(StrictModel):
    start_time: ClockTime
    # May be left out only while the worker is still at work.
    end_time: ClockTime | None = None
    note: optional_text(300) = None


class SeenRecord(StrictModel):
    """`updated_at` says which version was on the screen, so nobody confirms
    times that were changed a moment ago."""

    id: uuid.UUID
    updated_at: datetime


class AttendanceConfirm(StrictModel):
    records: Annotated[list[SeenRecord], Field(min_length=1, max_length=100)]


class AttendanceDispute(StrictModel):
    reason: required_text(300)


class ArrivalAlerts(StrictModel):
    on: bool


class Dates(StrictModel):
    start_date: date
    end_date: date

    @model_validator(mode="after")
    def _in_order(self) -> "Dates":
        if self.end_date < self.start_date:
            raise ValueError("The last day cannot be before the first day.")
        if (self.end_date - self.start_date).days >= 90:
            raise ValueError("Choose at most 90 days.")
        return self


class LeaveCreate(Dates):
    """One request per household: each family answers for itself."""

    employment_ids: Annotated[list[uuid.UUID], Field(min_length=1, max_length=20)]
    reason_kind: LeaveReason | None = None
    reason: optional_text(300) = None


class LeaveAnswer(StrictModel):
    note: optional_text(300) = None


class HolidayCreate(Dates):
    title: required_text(100)
    # Left out: a holiday for everybody who works in this household.
    employment_id: uuid.UUID | None = None


# --------------------------------------------------------------------------- responses
class VisitOut(BaseModel):
    start_time: str  # "08:00"
    end_time: str
    # Only for the worker: other homes that expect the worker at the same time.
    overlaps: list[str] = []


class NextVisit(BaseModel):
    employment_id: uuid.UUID
    name: str
    start_time: str
    end_time: str


class NextWorkday(BaseModel):
    day: date
    visits: list[NextVisit]


class AttendanceChangeOut(BaseModel):
    action: str
    check_in_at: datetime
    check_out_at: datetime | None
    note: str | None
    by: Literal["worker", "employer"] | None
    created_at: datetime


class AttendanceOut(BaseModel):
    id: uuid.UUID
    employment_id: uuid.UUID
    work_date: date
    check_in_at: datetime
    check_out_at: datetime | None
    minutes: int | None  # null while the worker is still at work
    source: str
    status: str
    worker_note: str | None
    employer_note: str | None
    late_minutes: int
    # Checked in long ago and never checked out: the worker has to say when the work ended.
    end_time_needed: bool
    updated_at: datetime
    changes: list[AttendanceChangeOut]


class DayEntry(BaseModel):
    """One job on one day: what was agreed and what happened."""

    employment_id: uuid.UUID
    visits: list[VisitOut]
    holiday: str | None
    leave: Literal["pending", "approved"] | None
    records: list[AttendanceOut]


class TodayWork(DayEntry):
    name: str  # the household (for a worker) or the worker (for a household)
    has_times: bool  # working days and times were agreed, so a day without a visit is a free day
    # Still at work, possibly since yesterday.
    open_record: AttendanceOut | None


class MonthSummary(BaseModel):
    planned_days: int  # agreed days of the whole month, without leave and holidays
    worked_days: int
    worked_minutes: int
    leave_days: int  # taken so far
    holiday_days: int  # so far
    late_days: int
    # Past agreed days without any record, counted from the first record on.
    days_without_record: int
    waiting: int  # records the household has not answered yet
    disputed: int


class CalendarJob(BaseModel):
    employment_id: uuid.UUID
    name: str
    active: bool
    summary: MonthSummary
    # Still at work now, even if that started in another month.
    open_record: AttendanceOut | None


class CalendarDay(BaseModel):
    day: date
    entries: list[DayEntry]


class CalendarOut(BaseModel):
    month: str
    today: date
    jobs: list[CalendarJob]
    days: list[CalendarDay]  # only days with something to show


class WaitingAttendance(BaseModel):
    employment_id: uuid.UUID
    worker_name: str
    records: list[AttendanceOut]


class LeaveOut(BaseModel):
    id: uuid.UUID
    employment_id: uuid.UUID
    name: str  # the household (for a worker) or the worker (for a household)
    start_date: date
    end_date: date
    reason_kind: str | None
    reason: str | None
    status: str
    response_note: str | None
    can_cancel: bool
    created_at: datetime
    decided_at: datetime | None


class HolidayOut(BaseModel):
    id: uuid.UUID
    employment_id: uuid.UUID | None
    worker_name: str | None  # null: everybody
    start_date: date
    end_date: date
    title: str
