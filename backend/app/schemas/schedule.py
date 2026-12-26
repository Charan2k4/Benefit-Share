"""Agreed working days and times. Used for hourly pay, late arrivals and calendars."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.common import ClockTime, StrictModel, optional_text

# 1 = Monday ... 7 = Sunday (ISO).
Weekday = Annotated[int, Field(ge=1, le=7)]


class SlotIn(StrictModel):
    """One visit, for example Monday to Saturday from 08:00 to 11:00."""

    weekdays: Annotated[list[Weekday], Field(min_length=1, max_length=7)]
    start_time: ClockTime
    # Earlier than start_time: the visit ends on the next day.
    end_time: ClockTime

    @field_validator("weekdays")
    @classmethod
    def _once_and_in_order(cls, value: list[int]) -> list[int]:
        return sorted(set(value))

    @model_validator(mode="after")
    def _times_differ(self) -> "SlotIn":
        if self.start_time == self.end_time:
            raise ValueError("The start and end time cannot be the same.")
        return self


class ScheduleTimes(StrictModel):
    slots: Annotated[list[SlotIn], Field(min_length=1, max_length=14)]
    # How late somebody may arrive before it counts as late.
    grace_minutes: Annotated[int, Field(ge=0, le=120)] = 15


class ScheduleCreate(ScheduleTimes):
    effective_from: date


class ScheduleProposal(StrictModel):
    """New times that one side suggests. They count after the other side said yes."""

    slots: Annotated[list[SlotIn], Field(min_length=1, max_length=14)]
    # Only the household decides about this. Left out: as before.
    grace_minutes: Annotated[int | None, Field(default=None, ge=0, le=120)] = None
    effective_from: date
    note: optional_text(300) = None


class ScheduleAnswer(StrictModel):
    accept: bool
    note: optional_text(300) = None


class ClashQuestion(StrictModel):
    slots: Annotated[list[SlotIn], Field(min_length=1, max_length=14)]


class SlotOut(BaseModel):
    weekdays: list[int]
    start_time: str  # "08:00"
    end_time: str


class ScheduleOut(BaseModel):
    effective_from: date
    grace_minutes: int
    slots: list[SlotOut]
    hours_per_week: Decimal
    # hours_per_week x 52 weeks / 12 months
    hours_per_month: Decimal


class Clash(BaseModel):
    """Two homes at the same time on one day of the week."""

    household: str  # the other home
    weekday: int
    start_time: str  # the time that belongs to both
    end_time: str


class ScheduleChangeOut(BaseModel):
    id: uuid.UUID
    proposed_by: Literal["worker", "employer"]
    effective_from: date
    grace_minutes: int
    slots: list[SlotOut]
    note: str | None
    status: str
    answer: str | None
    created_at: datetime
    decided_at: datetime | None
    # Only for the worker: these times overlap with work in another home.
    clashes: list[Clash] = []
