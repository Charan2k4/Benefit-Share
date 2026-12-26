"""Worker and employer home screens, built from real employment and salary data.

Alerts are returned as code + params + link; the frontend turns them into one
short sentence in the user's language and opens the right page when tapped.
Only things the user can act on are alerts. Status information (for example
"not verified yet") is shown where it belongs, on the profile page.
"""

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.constants import (
    AttendanceStatus,
    ConnectionRequestStatus,
    EmploymentStatus,
    HomeWorkerStatus,
    LeaveStatus,
    PlacementStatus,
    Role,
    RosterStatus,
    SocietyHomeStatus,
    WorkerResponse,
)
from app.core.dates import business_now, business_today, month_end, month_start
from app.models import AttendanceRecord, EmployerProfile, Employment, Profile
from app.repositories.employment import EmploymentRepository
from app.repositories.salary import SalaryRepository
from app.schemas.dashboard import DashboardAlert, EmployerDashboard, WorkerDashboard
from app.schemas.profile import EmployerProfileOut, ProfileOut, WorkerProfileOut
from app.services import (
    assistance,
    attendance,
    employment_letters,
    leave,
    paper_help,
    placements,
    roster,
    salary_calc,
    schedule_changes,
    schedules,
    schemes,
    society_homes,
    society_links,
    volunteers,
    work_records,
    workdays,
)
from app.services import employment as employment_service
from app.services import notifications as notification_service
from app.services import salary as salary_service
from app.services.placement_events import household_label
from app.services.profiles import get_worker_details

HOME_MESSAGES = 5


def _open_records(db: Session, employments: list[Employment], status: WorkerResponse) -> list:
    """Salary records (not cancelled) the worker has answered with `status`."""
    repo = SalaryRepository(db)
    ids = [e.id for e in employments]
    return [
        record
        for record in [*repo.transactions_for(ids), *repo.advances_for(ids)]
        if record.voided_at is None and record.worker_status == status.value
    ]


def _worker_attendance_alerts(db: Session, worker: Profile, employments: list[Employment]) -> list[DashboardAlert]:
    """Forgotten check-outs, times a household does not agree with, and leave without an answer."""
    alerts = []
    now = business_now()
    jobs = {e.id: e for e in employments}
    for record in db.scalars(
        select(AttendanceRecord)
        .where(
            AttendanceRecord.employment_id.in_(jobs),
            or_(AttendanceRecord.check_out_at.is_(None), AttendanceRecord.status == AttendanceStatus.DISPUTED.value),
            AttendanceRecord.status != AttendanceStatus.CANCELLED.value,
        )
        .order_by(AttendanceRecord.work_date)
    ):
        forgotten = workdays.is_forgotten(record, now)
        if not forgotten and record.status != AttendanceStatus.DISPUTED.value:
            continue  # still at work: shown with today's work
        alerts.append(
            DashboardAlert(
                code="worker_end_time_needed" if forgotten else "worker_attendance_disputed",
                level="warning",
                params={
                    "household": household_label(db, jobs[record.employment_id].employer_id),
                    "work_date": record.work_date.isoformat(),
                },
                link=attendance.days_page(Role.WORKER, record.employment_id, record.work_date),
            )
        )
    for request in leave.for_worker(db, worker):
        if request.status == LeaveStatus.PENDING.value:
            alerts.append(
                DashboardAlert(
                    code="worker_leave_waiting",
                    level="info",
                    params={"household": request.name, "leave_days": leave.days_param(request)},
                    link="/worker/leave",
                )
            )
    return alerts


def _worker_help_alerts(db: Session, worker: Profile) -> list[DashboardAlert]:
    """Money a household says it gave, and volunteers who wait for an answer."""
    waiting = {
        ("worker_help_to_check", assistance.WORKER_PAGE): assistance.count_unchecked(db, worker),
        ("worker_volunteer_offers", volunteers.WORKER_PAGE): paper_help.count_offers(db, worker),
    }
    return [
        DashboardAlert(code=code, level="warning", params={"count": count}, link=link)
        for (code, link), count in waiting.items()
        if count
    ]


def _agreement_alerts(db: Session, employments: list[Employment], viewer: Role) -> list[DashboardAlert]:
    """Details, a last working day or new times that wait for this person's answer."""
    questions = work_records.open_questions(db, [e.id for e in employments])
    alerts = []
    for job in employments:
        name = workdays.other_name(db, job, viewer)
        found = []
        agreement = work_records.agreement(job, bool(questions[job.id]))
        if agreement.waiting_for == viewer.value:
            if agreement.state == "disputed":
                found.append("employer_question_open")
            elif job.status == EmploymentStatus.ENDED.value and job.end_confirmed_at is None and job.ended_at:
                found.append(f"{viewer.value}_confirm_end")
            else:
                found.append("worker_check_terms")
        change = work_records.waiting_proposal(db, job.id) if job.status == EmploymentStatus.ACTIVE.value else None
        if change is not None and change.proposed_by != viewer.value:
            found.append(f"{viewer.value}_schedule_suggested")
        params = {"household" if viewer is Role.WORKER else "worker": name}
        link = work_records.page(job, viewer)
        alerts += [DashboardAlert(code=code, level="warning", params=params, link=link) for code in found]
    return alerts


def _overlapping(db: Session, active: list[Employment]) -> list[DashboardAlert]:
    """Agreed times in two homes that overlap. One message, not one for each home."""
    if len(active) < 2:
        return []
    for job in active:
        schedule = schedules.current_schedule(db, job)
        if schedule and schedule_changes.clashes(db, job.worker_id, job.id, schedule.slots):
            return [DashboardAlert(code="worker_times_overlap", level="warning", link="/worker/calendar")]
    return []


def worker_dashboard(db: Session, profile: Profile) -> WorkerDashboard:
    worker = get_worker_details(db, profile)
    repo = EmploymentRepository(db)
    employments = repo.employments_for_worker(profile.id)
    active = [e for e in employments if e.status == EmploymentStatus.ACTIVE.value]
    pending = [r for r in repo.requests_for_worker(profile.id) if r.status == ConnectionRequestStatus.PENDING.value]
    to_check = _open_records(db, employments, WorkerResponse.PENDING)

    alerts: list[DashboardAlert] = []
    if to_check:
        alerts.append(
            DashboardAlert(
                code="worker_records_to_check",
                level="warning",
                params={"count": len(to_check)},
                link=f"/worker/work/{to_check[0].employment_id}",
            )
        )
    alerts += _agreement_alerts(db, employments, Role.WORKER)
    alerts += _overlapping(db, active)
    for entry in roster.for_worker(db, profile):
        if entry.status == RosterStatus.INVITED.value:
            alerts.append(
                DashboardAlert(
                    code="worker_list_invitation",
                    level="warning",
                    params={"organisation": roster.of_entry(db, entry).name},
                    link=roster.WORKER_PAGE,
                )
            )
        alerts += [
            DashboardAlert(
                code="worker_society_work",
                level="warning",
                params={"household": home.household},
                link=society_links.WORKER_PAGE,
            )
            for home in society_links.homes_of(db, entry)
            if home.status == HomeWorkerStatus.WAITING_WORKER.value
        ]
    for placement in placements.for_worker(db, profile.id):
        if placement.status == PlacementStatus.PROPOSED.value:
            alerts.append(
                DashboardAlert(
                    code="worker_placement_offer",
                    level="warning",
                    params={"household": household_label(db, placement.employer_id)},
                    link=roster.WORKER_PAGE,
                )
            )
    alerts += _worker_help_alerts(db, profile)
    alerts += [
        DashboardAlert(
            code="worker_scheme_follow_up", level="info", params={"scheme": name}, link=f"/worker/help/schemes/{slug}"
        )
        for _, name, slug in schemes.follow_ups(db, business_today(), profile.preferred_language, profile.id)
    ]
    alerts += _worker_attendance_alerts(db, profile, employments)
    for request in pending:
        alerts.append(
            DashboardAlert(
                code="worker_request_pending",
                level="info",
                params={"household": household_label(db, request.employer_id)},
                link="/worker/work",
            )
        )
    if not profile.phone_verified:
        alerts.append(DashboardAlert(code="worker_add_phone", level="warning", link="/worker/profile"))
    if not worker.general_location:
        alerts.append(DashboardAlert(code="worker_add_location", level="info", link="/worker/profile"))

    return WorkerDashboard(
        profile=ProfileOut.model_validate(profile),
        worker=WorkerProfileOut.model_validate(worker),
        alerts=alerts,
        today=workdays.today_for(db, active, Role.WORKER),
        next_workday=workdays.next_workday(db, active),
        households=[employment_service.employment_summary(db, e, Role.WORKER) for e in active],
        this_month=salary_service.worker_month(db, profile, month_start(business_today())),
        pending_requests=len(pending),
        pending_acknowledgements=len(to_check),
        notifications=notification_service.list_for(db, profile.id, HOME_MESSAGES),
    )


def _workers_without_salary(db: Session, active: list[Employment]) -> list[Employment]:
    arrangements = SalaryRepository(db).arrangements_for([e.id for e in active])
    this_month = month_start(business_today())
    return [
        e
        for e in active
        if salary_calc.salary_for_month(
            [a for a in arrangements if a.employment_id == e.id], max(this_month, month_start(e.start_date))
        )
        is None
    ]


def _society_questions(db: Session, employer: Profile) -> list[DashboardAlert]:
    view = society_homes.household_view(db, employer)
    questions = [
        ("employer_society_worker", {"worker": link.worker})
        for link in view.workers
        if link.status == HomeWorkerStatus.WAITING_HOUSEHOLD.value
    ]
    if view.status == SocietyHomeStatus.WAITING_HOUSEHOLD.value:
        questions.insert(0, ("employer_society_invitation", {"society": view.society}))
    return [
        DashboardAlert(code=code, level="warning", params=params, link=society_homes.HOUSEHOLD_PAGE)
        for code, params in questions
    ]


def employer_dashboard(
    db: Session, profile: Profile, employer: EmployerProfile, employer_out: EmployerProfileOut
) -> EmployerDashboard:
    repo = EmploymentRepository(db)
    employments = repo.employments_for_employer(profile.id)
    active = [e for e in employments if e.status == EmploymentStatus.ACTIVE.value]
    pending_requests = len(repo.requests_for_employer(profile.id, ConnectionRequestStatus.PENDING.value))
    disputes = _open_records(db, employments, WorkerResponse.DISPUTED)
    disputed_ids = {record.employment_id for record in disputes}

    def for_worker(code: str, employment: Employment) -> DashboardAlert:
        worker_profile, _ = repo.worker_party(employment.worker_id)
        return DashboardAlert(
            code=code,
            level="warning",
            params={"worker": worker_profile.full_name},
            link=f"/employer/workers/{employment.id}",
        )

    asked = [shared for shared in assistance.for_household(db, profile) if shared.open]
    leave_requests = len(leave.for_employer(db, profile, LeaveStatus.PENDING))
    no_salary = _workers_without_salary(db, active)
    letters = employment_letters.to_create(db, employments, {e.id for e in employments} - {e.id for e in no_salary})
    waiting = {
        "employer_pending_requests": pending_requests,
        "employer_leave_waiting": leave_requests,
        "employer_attendance_waiting": sum(len(group.records) for group in attendance.waiting(db, profile)),
        "employer_assistance_waiting": sum(not (s.declined or s.promised or s.given) for s in asked),
    }
    alerts = [
        DashboardAlert(code=code, level="warning", params={"count": count}, link="/employer/requests")
        for code, count in waiting.items()
        if count
    ]
    alerts += _society_questions(db, profile)
    alerts += _agreement_alerts(db, employments, Role.EMPLOYER)
    alerts += [for_worker("employer_disputes", e) for e in employments if e.id in disputed_ids]
    alerts += [for_worker("employer_salary_not_set", e) for e in no_salary]
    alerts += [
        DashboardAlert(
            code="employer_letter_to_create",
            level="info",
            params={"worker": workdays.other_name(db, e, Role.EMPLOYER)},
            link=f"/documents/employment/{e.id}/letter",
        )
        for e in letters
    ]
    alerts += [
        DashboardAlert(
            code="employer_promise_open",
            level="info",
            params={"worker": shared.worker_name, "amount": str(shared.promised)},
            link=assistance.EMPLOYER_PAGE,
        )
        for shared in asked
        if shared.promised
    ]
    this_month = month_start(business_today())
    days_confirmed = db.scalar(
        select(func.count(AttendanceRecord.id)).where(
            AttendanceRecord.employment_id.in_([e.id for e in employments]),
            AttendanceRecord.status == AttendanceStatus.CONFIRMED.value,
            AttendanceRecord.work_date.between(this_month, month_end(this_month)),
        )
    )
    if not employer.household_address:
        alerts.append(DashboardAlert(code="employer_complete_profile", level="info", link="/employer/profile"))

    return EmployerDashboard(
        profile=ProfileOut.model_validate(profile),
        employer=employer_out,
        alerts=alerts,
        today=workdays.today_for(db, active, Role.EMPLOYER),
        connected_workers=[employment_service.employment_summary(db, e, Role.EMPLOYER) for e in active],
        this_month=salary_service.employer_month(db, profile, this_month),
        pending_requests=pending_requests,
        open_disputes=len(disputes),
        leave_requests=leave_requests,
        letters_to_create=len(letters),
        days_confirmed=days_confirmed or 0,
        notifications=notification_service.list_for(db, profile.id, HOME_MESSAGES),
    )
