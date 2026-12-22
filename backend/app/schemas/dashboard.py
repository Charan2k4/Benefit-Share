"""Dashboard payloads. All figures come from the database; attendance,
welfare and volunteer sections arrive with later milestones (M6+)."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from app.schemas.employment import EmploymentSummary, NotificationList
from app.schemas.profile import EmployerProfileOut, ProfileOut, WorkerProfileOut
from app.schemas.salary import ConsolidatedMonth, TransactionOut
from app.schemas.society import SocietyOut


class DashboardAlert(BaseModel):
    # The frontend translates alerts by code, so the API stays language-neutral.
    code: str
    level: Literal["info", "warning", "success"]


class RecentRecord(BaseModel):
    """A recent salary record with the name of the other party."""

    employment_id: uuid.UUID
    counterpart_name: str
    transaction: TransactionOut


class WorkerDashboard(BaseModel):
    profile: ProfileOut
    worker: WorkerProfileOut
    alerts: list[DashboardAlert]
    households: list[EmploymentSummary]  # active employments only
    this_month: ConsolidatedMonth  # earnings across all households
    recent_records: list[RecentRecord]
    pending_requests: int
    pending_acknowledgements: int
    notifications: NotificationList


class EmployerDashboard(BaseModel):
    profile: ProfileOut
    employer: EmployerProfileOut
    alerts: list[DashboardAlert]
    connected_workers: list[EmploymentSummary]  # active employments only
    this_month: ConsolidatedMonth  # this employer's own workers only
    recent_records: list[RecentRecord]
    pending_requests: int
    open_disputes: int
    notifications: NotificationList


class SocietyStats(BaseModel):
    registered_workers: int
    active_workers: int
    pending_workers: int
    housekeeping_staff: int
    affiliated_households: int
    administrators: int
    # M4: counts only. No names, salaries or payment information.
    workers_in_households: int
    active_employments: int


class AffiliatedHousehold(BaseModel):
    """Only a display name, a date and a worker COUNT: no contact or financial data."""

    full_name: str
    affiliated_since: datetime
    active_workers: int


class SocietyDashboard(BaseModel):
    profile: ProfileOut
    society: SocietyOut
    stats: SocietyStats
    affiliated_households: list[AffiliatedHousehold]
    alerts: list[DashboardAlert]
