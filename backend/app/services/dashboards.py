"""Worker and employer home screens, built from real employment and salary data.

Alerts are returned as codes; the frontend turns codes into translated text.
"""

from sqlalchemy.orm import Session

from app.core.constants import ConnectionRequestStatus, EmploymentStatus, Role, VerificationStatus, WorkerResponse
from app.core.dates import business_today, month_start
from app.models import EmployerProfile, Employment, Profile, WorkerProfile
from app.repositories.employment import EmploymentRepository
from app.repositories.salary import SalaryRepository
from app.schemas.dashboard import DashboardAlert, EmployerDashboard, RecentRecord, WorkerDashboard
from app.schemas.employment import NotificationList, NotificationOut
from app.schemas.profile import EmployerProfileOut, ProfileOut, WorkerProfileOut
from app.services import employment as employment_service
from app.services import notifications as notification_service
from app.services import salary as salary_service
from app.services import salary_calc
from app.services.profiles import get_worker_details

RECENT_LIMIT = 6


def worker_alerts(profile: Profile, worker: WorkerProfile) -> list[DashboardAlert]:
    alerts: list[DashboardAlert] = []
    if not worker.general_location or not profile.phone:
        alerts.append(DashboardAlert(code="worker_complete_profile", level="warning"))
    if worker.verification_status == VerificationStatus.VERIFIED.value:
        alerts.append(DashboardAlert(code="worker_verified", level="success"))
    else:
        alerts.append(DashboardAlert(code="worker_not_verified", level="info"))
    return alerts


def employer_alerts(profile: Profile, employer: EmployerProfile) -> list[DashboardAlert]:
    alerts: list[DashboardAlert] = []
    if not employer.household_address or not profile.phone:
        alerts.append(DashboardAlert(code="employer_complete_profile", level="warning"))
    if employer.society_id is None:
        alerts.append(DashboardAlert(code="employer_no_society", level="info"))
    return alerts


def _notifications(db: Session, profile: Profile) -> NotificationList:
    unread, items = notification_service.list_for(db, profile.id, limit=5)
    return NotificationList(unread=unread, items=[NotificationOut.model_validate(n) for n in items])


def _recent_records(db: Session, employments: list[Employment], viewer: Role) -> list[RecentRecord]:
    by_id = {e.id: e for e in employments}
    repo = EmploymentRepository(db)
    names: dict = {}
    records = sorted(
        (t for t in SalaryRepository(db).transactions_for(list(by_id)) if t.voided_at is None),
        key=lambda t: (t.transaction_date, t.created_at),
        reverse=True,
    )[:RECENT_LIMIT]
    result = []
    for txn in records:
        employment = by_id[txn.employment_id]
        if employment.id not in names:
            if viewer is Role.WORKER:
                names[employment.id] = repo.employer_party(employment.employer_id)[0].full_name
            else:
                names[employment.id] = repo.worker_party(employment.worker_id)[0].full_name
        result.append(
            RecentRecord(
                employment_id=employment.id,
                counterpart_name=names[employment.id],
                transaction=salary_service.transaction_out(txn),
            )
        )
    return result


def worker_dashboard(db: Session, profile: Profile) -> WorkerDashboard:
    worker = get_worker_details(db, profile)
    repo = EmploymentRepository(db)
    employments = repo.employments_for_worker(profile.id)
    active = [e for e in employments if e.status == EmploymentStatus.ACTIVE.value]
    pending_requests = sum(
        1 for r in repo.requests_for_worker(profile.id) if r.status == ConnectionRequestStatus.PENDING.value
    )
    ids = [e.id for e in employments]
    salary_repo = SalaryRepository(db)
    pending_ack = sum(
        1
        for record in [*salary_repo.transactions_for(ids), *salary_repo.advances_for(ids)]
        if record.voided_at is None and record.worker_status == WorkerResponse.PENDING.value
    )

    alerts = worker_alerts(profile, worker)
    if pending_ack:
        alerts.insert(0, DashboardAlert(code="worker_pending_acknowledgements", level="warning"))
    if pending_requests:
        alerts.append(DashboardAlert(code="worker_request_pending", level="info"))
    if not active and not pending_requests:
        alerts.append(DashboardAlert(code="worker_no_households", level="info"))

    return WorkerDashboard(
        profile=ProfileOut.model_validate(profile),
        worker=WorkerProfileOut.model_validate(worker),
        alerts=alerts,
        households=[employment_service.employment_summary(db, e, Role.WORKER) for e in active],
        this_month=salary_service.worker_month(db, profile, month_start(business_today())),
        recent_records=_recent_records(db, employments, Role.WORKER),
        pending_requests=pending_requests,
        pending_acknowledgements=pending_ack,
        notifications=_notifications(db, profile),
    )


def employer_dashboard(
    db: Session, profile: Profile, employer: EmployerProfile, employer_out: EmployerProfileOut
) -> EmployerDashboard:
    repo = EmploymentRepository(db)
    employments = repo.employments_for_employer(profile.id)
    active = [e for e in employments if e.status == EmploymentStatus.ACTIVE.value]
    pending_requests = len(repo.requests_for_employer(profile.id, ConnectionRequestStatus.PENDING.value))
    ids = [e.id for e in employments]
    salary_repo = SalaryRepository(db)
    disputes = sum(
        1
        for record in [*salary_repo.transactions_for(ids), *salary_repo.advances_for(ids)]
        if record.voided_at is None and record.worker_status == WorkerResponse.DISPUTED.value
    )
    arrangements = salary_repo.arrangements_for([e.id for e in active])
    this_month = month_start(business_today())
    salary_missing = any(
        salary_calc.salary_for_month(
            [a for a in arrangements if a.employment_id == e.id], max(this_month, month_start(e.start_date))
        )
        is None
        for e in active
    )

    alerts = employer_alerts(profile, employer)
    if pending_requests:
        alerts.insert(0, DashboardAlert(code="employer_pending_requests", level="warning"))
    if disputes:
        alerts.insert(0, DashboardAlert(code="employer_disputes", level="warning"))
    if salary_missing:
        alerts.append(DashboardAlert(code="employer_salary_not_set", level="warning"))

    return EmployerDashboard(
        profile=ProfileOut.model_validate(profile),
        employer=employer_out,
        alerts=alerts,
        connected_workers=[employment_service.employment_summary(db, e, Role.EMPLOYER) for e in active],
        this_month=salary_service.employer_month(db, profile, this_month),
        recent_records=_recent_records(db, employments, Role.EMPLOYER),
        pending_requests=pending_requests,
        open_disputes=disputes,
        notifications=_notifications(db, profile),
    )
