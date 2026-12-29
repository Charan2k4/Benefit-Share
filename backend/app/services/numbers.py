""" "Your Numbers": what a person did with BenefitShare, counted from their own rows.

Only finished things are counted. There is no comparison with other people and
no estimate, and nobody else can see these numbers.
"""

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.constants import (
    AttendanceStatus,
    HomeWorkerStatus,
    LeaveStatus,
    MatchStatus,
    Role,
    RosterStatus,
    SocietyHomeStatus,
    TransactionType,
    WelfareStatus,
    WorkerResponse,
)
from app.models import (
    AttendanceRecord,
    Employment,
    EmploymentLetter,
    LeaveRequest,
    OrganisationWorker,
    PassportShare,
    Placement,
    Profile,
    ReplacementRequest,
    SalaryTransaction,
    SocietyHomeWorker,
    SocietyHousehold,
    VolunteerMatch,
    WelfareApplication,
    WorkerCheck,
)
from app.schemas.account import NumberOut, NumbersOut
from app.services.societies import get_admin_society

ANSWERED = (LeaveStatus.APPROVED.value, LeaveStatus.REJECTED.value)
PAYMENT = SalaryTransaction.transaction_type == TransactionType.SALARY_PAYMENT.value
PAID = (PAYMENT, SalaryTransaction.voided_at.is_(None))
DAY = AttendanceRecord.status == AttendanceStatus.CONFIRMED.value


def _of_jobs(column, model, jobs, *conditions):
    return select(func.count(column)).select_from(model).where(model.employment_id.in_(jobs), *conditions)


def _worker(profile: Profile) -> dict:
    jobs = select(Employment.id).where(Employment.worker_id == profile.id)
    return {
        "homes_worked_for": select(func.count(Employment.employer_id.distinct())).where(
            Employment.worker_id == profile.id
        ),
        "days_confirmed": _of_jobs(AttendanceRecord.id, AttendanceRecord, jobs, DAY),
        "payments_confirmed": _of_jobs(
            SalaryTransaction.id,
            SalaryTransaction,
            jobs,
            *PAID,
            SalaryTransaction.worker_status == WorkerResponse.ACKNOWLEDGED.value,
        ),
        "leave_asked": _of_jobs(LeaveRequest.id, LeaveRequest, jobs),
        "applications_sent": select(func.count(WelfareApplication.id)).where(
            WelfareApplication.worker_id == profile.id,
            WelfareApplication.status != WelfareStatus.PLANNED.value,
        ),
        "passports_shared": select(func.count(PassportShare.id)).where(PassportShare.worker_id == profile.id),
    }


def _employer(profile: Profile) -> dict:
    jobs = select(Employment.id).where(Employment.employer_id == profile.id)
    return {
        "workers_joined": select(func.count(Employment.worker_id.distinct())).where(
            Employment.employer_id == profile.id
        ),
        "payments_recorded": _of_jobs(SalaryTransaction.id, SalaryTransaction, jobs, *PAID),
        "leave_answered": _of_jobs(LeaveRequest.id, LeaveRequest, jobs, LeaveRequest.status.in_(ANSWERED)),
        "days_confirmed": _of_jobs(AttendanceRecord.id, AttendanceRecord, jobs, DAY),
        "letters_created": _of_jobs(EmploymentLetter.id, EmploymentLetter, jobs),
    }


def _agency(profile: Profile) -> dict:
    placed = (Placement.agency_id == profile.id, Placement.activated_at.is_not(None))
    return {
        "workers_on_list": select(func.count(OrganisationWorker.id)).where(
            OrganisationWorker.agency_id == profile.id, OrganisationWorker.status == RosterStatus.ACTIVE.value
        ),
        "workers_placed": select(func.count(Placement.worker_id.distinct())).where(*placed),
        "homes_served": select(func.count(Placement.employer_id.distinct())).where(*placed),
        "replacements_found": select(func.count(ReplacementRequest.id))
        .join(Placement, Placement.id == ReplacementRequest.placement_id)
        .where(Placement.agency_id == profile.id, ReplacementRequest.status == "filled"),
    }


def _society(db: Session, profile: Profile) -> dict:
    society = get_admin_society(db, profile)
    on_list = select(OrganisationWorker.id).where(OrganisationWorker.society_id == society.id)
    return {
        "homes_joined": select(func.count(SocietyHousehold.id)).where(
            SocietyHousehold.society_id == society.id,
            or_(
                SocietyHousehold.status == SocietyHomeStatus.CONFIRMED.value, SocietyHousehold.confirmed_at.is_not(None)
            ),
        ),
        "workers_on_list": select(func.count(OrganisationWorker.id)).where(
            OrganisationWorker.society_id == society.id, OrganisationWorker.status == RosterStatus.ACTIVE.value
        ),
        "work_confirmed": select(func.count(SocietyHomeWorker.id)).where(
            SocietyHomeWorker.roster_id.in_(on_list), SocietyHomeWorker.status == HomeWorkerStatus.CONFIRMED.value
        ),
        "checks_recorded": select(func.count(WorkerCheck.id)).where(
            WorkerCheck.roster_id.in_(on_list), WorkerCheck.voided_at.is_(None)
        ),
    }


def _volunteer(profile: Profile) -> dict:
    mine = VolunteerMatch.volunteer_id == profile.id
    return {
        "help_offered": select(func.count(VolunteerMatch.id)).where(mine),
        "help_given": select(func.count(VolunteerMatch.id)).where(
            mine, VolunteerMatch.status.in_((MatchStatus.ACCEPTED.value, MatchStatus.DONE.value))
        ),
    }


def numbers(db: Session, profile: Profile) -> NumbersOut:
    role = Role(profile.role)
    if role is Role.SOCIETY_ADMIN:
        counts = _society(db, profile)
    else:
        by_role = {
            Role.WORKER: _worker,
            Role.EMPLOYER: _employer,
            Role.STAFFING_AGENCY: _agency,
            Role.VOLUNTEER: _volunteer,
        }
        # Office helpers and the team have no numbers of their own.
        counts = by_role[role](profile) if role in by_role else {}
    return NumbersOut(
        since=profile.created_at,
        items=[NumberOut(code=code, count=db.scalar(statement) or 0) for code, statement in counts.items()],
    )
