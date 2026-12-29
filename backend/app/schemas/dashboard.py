"""Home page payloads. All figures come from the database."""

from typing import Literal

from pydantic import BaseModel

from app.schemas.employment import EmploymentSummary
from app.schemas.notification import NotificationList
from app.schemas.organisation import AgencyProfileOut, AgencyStats, HouseholdPlacements
from app.schemas.profile import EmployerProfileOut, ProfileOut, WorkerProfileOut
from app.schemas.salary import ConsolidatedMonth
from app.schemas.society import EndingCheck, SocietyOut
from app.schemas.workdays import NextWorkday, TodayWork


class DashboardAlert(BaseModel):
    """Something the user should deal with now. The frontend translates `code`
    and fills in `params`; `link` is the page where it can be dealt with."""

    code: str
    level: Literal["info", "warning", "success"]
    params: dict[str, str | int | None] = {}
    link: str | None = None


class WorkerDashboard(BaseModel):
    profile: ProfileOut
    worker: WorkerProfileOut
    alerts: list[DashboardAlert]
    today: list[TodayWork]  # today's plan and check-in, one per household
    next_workday: NextWorkday | None  # from now on; null: no agreed times in the next two weeks
    households: list[EmploymentSummary]  # active employments only
    this_month: ConsolidatedMonth  # earnings across all households
    pending_requests: int
    pending_acknowledgements: int
    notifications: NotificationList


class EmployerDashboard(BaseModel):
    profile: ProfileOut
    employer: EmployerProfileOut
    alerts: list[DashboardAlert]
    today: list[TodayWork]  # today's plan and check-in, one per worker
    connected_workers: list[EmploymentSummary]  # active employments only
    this_month: ConsolidatedMonth  # this employer's own workers only
    pending_requests: int
    open_disputes: int
    leave_requests: int
    letters_to_create: int
    days_confirmed: int  # days of work the household confirmed this month
    notifications: NotificationList


class AgencyDashboard(BaseModel):
    """Worker names, households and placement dates. No salary, attendance or documents."""

    profile: ProfileOut
    agency: AgencyProfileOut
    stats: AgencyStats
    households: list[HouseholdPlacements]  # running placements, by household
    alerts: list[DashboardAlert]
    notifications: NotificationList


class SocietyStats(BaseModel):
    """Counts only. Nothing about salaries, payments, help or papers."""

    homes: int
    workers: int  # on the list, without the society's own staff
    staff: int
    waiting_for_worker: int
    workers_in_homes: int
    administrators: int
    helpers: int
    helpers_waiting: int


class SocietyDashboard(BaseModel):
    profile: ProfileOut
    society: SocietyOut
    stats: SocietyStats
    alerts: list[DashboardAlert]
    # Police checks that end soon or have ended, the most urgent first.
    ending_checks: list[EndingCheck]
    notifications: NotificationList
