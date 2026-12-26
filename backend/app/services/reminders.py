"""Reminders that nobody has to press a button for.

`run()` may be called as often as you like (every minute, or once an hour from
a scheduler). Each reminder has a `dedupe_key`, and the database accepts every
key once per user, so nobody is reminded twice.
"""

import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.core.constants import (
    AttendanceSource,
    AttendanceStatus,
    EmploymentStatus,
    Role,
    TransactionType,
    WorkerResponse,
)
from app.core.dates import add_months, business_now, format_month, month_end, month_start, to_business
from app.models import AttendanceRecord, Employment, HouseholdHoliday, Profile, SalaryTransaction
from app.repositories.employment import EmploymentRepository
from app.services import attendance, leave, salary_calc, schemes, workdays
from app.services.notifications import notify_once
from app.services.placement_events import household_label
from app.services.salary import load_ledger

# Nobody is woken up by a reminder (messages about check-in come at the time of work).
MORNING = time(8, 0)
EVENING = time(18, 0)
CHECK_IN_IN_USE_DAYS = 14
# A salary day from this day on pays the same month; an earlier one pays the month before.
SAME_MONTH_FROM_DAY = 25
# "Did you get this money?" is asked once more after this many days.
ANSWER_AFTER_DAYS = 2
ANSWER_WITHIN_DAYS = 14


@dataclass(frozen=True)
class Reminder:
    user_id: uuid.UUID
    code: str
    params: dict
    link: str
    key: str


def salary_month(payment_day: int, today: date) -> date:
    """Which month is paid on this month's salary day."""
    this_month = month_start(today)
    return this_month if payment_day >= SAME_MONTH_FROM_DAY else add_months(this_month, -1)


def salary_reminders(db: Session, today: date) -> Iterator[Reminder]:
    """On the agreed salary day, if something is still to be paid for that month."""
    is_salary_day = Employment.payment_day == today.day
    if today == month_end(today):  # "31" means the last day in shorter months
        is_salary_day = Employment.payment_day >= today.day
    repo = EmploymentRepository(db)
    for employment in db.scalars(
        select(Employment).where(Employment.status == EmploymentStatus.ACTIVE.value, is_salary_day)
    ):
        month = salary_month(employment.payment_day, today)
        if not salary_calc.is_active_month(employment, month, today):
            continue
        if load_ledger(db, employment).month(month, today).outstanding <= salary_calc.ZERO:
            continue
        key = f"salary_due:{employment.id}:{format_month(month)}"
        worker, _ = repo.worker_party(employment.worker_id)
        yield Reminder(
            employment.worker_id,
            "salary_due",
            {"household": household_label(db, employment.employer_id)},
            f"/worker/work/{employment.id}",
            key,
        )
        yield Reminder(
            employment.employer_id,
            "salary_due_employer",
            {"worker_name": worker.full_name},
            f"/employer/workers/{employment.id}",
            key,
        )


def check_in_reminders(db: Session, now: datetime) -> Iterator[Reminder]:
    """Nobody has checked in although the agreed time (plus the grace minutes) has passed.

    Only for jobs where the worker used the check-in during the last two weeks:
    a family that does not use it must not be told every day that nobody came.
    Never on a holiday, on leave (asked for or approved), or when the times
    were agreed after the visit had started.
    """
    today = now.date()
    in_use = exists().where(
        AttendanceRecord.employment_id == Employment.id,
        AttendanceRecord.source == AttendanceSource.CHECK_IN.value,
        AttendanceRecord.status != AttendanceStatus.CANCELLED.value,
        AttendanceRecord.work_date >= today - timedelta(days=CHECK_IN_IN_USE_DAYS),
    )
    jobs = list(db.scalars(select(Employment).where(Employment.status == EmploymentStatus.ACTIVE.value, in_use)))
    yesterday = today - timedelta(days=1)
    for job_id, history in workdays.load(db, jobs, yesterday, today, now).items():
        for day in (yesterday, today):
            if history.holiday(day) or history.leave(day):
                continue
            for visit in history.visits(day):
                missing = visit.agreed_before and visit.start + visit.grace < now < visit.end
                if not missing or history.attended(visit):
                    continue
                job = history.employment
                agreed = {"agreed_time": f"{visit.start:%H:%M}"}
                key = f"not_checked_in:{job_id}:{visit.start:%Y-%m-%dT%H:%M}"
                household = household_label(db, job.employer_id)
                yield Reminder(
                    job.worker_id, "not_checked_in", {"household": household, **agreed}, "/worker/dashboard", key
                )
                if job.arrival_alerts:
                    worker, _ = EmploymentRepository(db).worker_party(job.worker_id)
                    yield Reminder(
                        job.employer_id,
                        "worker_not_checked_in",
                        {"worker_name": worker.full_name, **agreed},
                        attendance.days_page(Role.EMPLOYER, job_id, day),
                        key,
                    )


def holiday_reminders(db: Session, today: date) -> Iterator[Reminder]:
    """The evening before a holiday. Not for one that was only added today: the worker has just been told."""
    for holiday in db.scalars(
        select(HouseholdHoliday).where(
            HouseholdHoliday.cancelled_at.is_(None), HouseholdHoliday.start_date == today + timedelta(days=1)
        )
    ):
        if to_business(holiday.created_at).date() == today:
            continue
        household = household_label(db, holiday.employer_id)
        for job in leave.affected(db, holiday):
            yield Reminder(
                job.worker_id,
                "holiday_tomorrow",
                {"household": household, "holiday": holiday.title},
                "/worker/calendar",
                f"holiday:{holiday.id}:{job.id}",
            )


def payment_reminders(db: Session, today: date) -> Iterator[Reminder]:
    """A payment the worker has not answered for two days. One message for each payment, and none for old ones."""
    newest, oldest = today - timedelta(days=ANSWER_AFTER_DAYS), today - timedelta(days=ANSWER_WITHIN_DAYS)
    rows = db.execute(
        select(SalaryTransaction, Employment)
        .join(Employment, Employment.id == SalaryTransaction.employment_id)
        .join(Profile, Profile.id == Employment.worker_id)
        .where(
            SalaryTransaction.transaction_type == TransactionType.SALARY_PAYMENT.value,
            SalaryTransaction.voided_at.is_(None),
            SalaryTransaction.worker_status == WorkerResponse.PENDING.value,
            Profile.closed_at.is_(None),
        )
    )
    for payment, employment in rows:
        if oldest <= to_business(payment.created_at).date() <= newest:
            yield Reminder(
                employment.worker_id,
                "payment_to_confirm",
                {"household": household_label(db, employment.employer_id)},
                f"/worker/work/{employment.id}",
                f"payment_to_confirm:{payment.id}",
            )


def scheme_reminders(db: Session, today: date) -> Iterator[Reminder]:
    """The worker asked to be reminded of an application on this day."""
    for application, _, slug in schemes.follow_ups(db, today):
        yield Reminder(
            application.worker_id,
            "scheme_follow_up",
            {},  # which scheme it is stays private: it is on the page behind the link
            f"/worker/help/schemes/{slug}",
            f"scheme_follow_up:{application.id}:{application.follow_up_on.isoformat()}",
        )


def due_reminders(db: Session, now: datetime) -> list[Reminder]:
    reminders = list(check_in_reminders(db, now))
    if now.time() >= MORNING:
        reminders += salary_reminders(db, now.date())
        reminders += payment_reminders(db, now.date())
        reminders += scheme_reminders(db, now.date())
    if now.time() >= EVENING:
        reminders += holiday_reminders(db, now.date())
    return reminders


def run(db: Session, now: datetime | None = None) -> int:
    """Create the reminders that are due. Returns how many are new."""
    return sum(
        notify_once(db, r.user_id, r.code, r.params, r.link, r.key) for r in due_reminders(db, now or business_now())
    )
