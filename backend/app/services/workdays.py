"""What was agreed and what happened, day by day.

Everything here is worked out from the agreed times, leave, holidays and
attendance records. Nothing is stored, so leave or a holiday that is approved
later also corrects the days before.

Late arrivals
* A visit is one agreed time on one day, for example Monday 08:00 to 11:00.
* A check-in belongs to the first visit that has not ended yet.
* Only the first check-in of a visit can be late, and only after the agreed
  grace minutes.
* Never late: on a holiday, on approved leave, or when the times were entered
  after the visit had already started.
"""

import uuid
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from functools import cached_property

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.constants import AttendanceStatus, EmploymentStatus, LeaveStatus, Role
from app.core.dates import at_business_time, business_now, format_month, month_end, to_business
from app.models import (
    AttendanceRecord,
    Employment,
    HouseholdHoliday,
    LeaveRequest,
    Profile,
    WorkSchedule,
)
from app.schemas.workdays import (
    AttendanceChangeOut,
    AttendanceOut,
    CalendarDay,
    CalendarJob,
    CalendarOut,
    DayEntry,
    MonthSummary,
    NextVisit,
    NextWorkday,
    TodayWork,
    VisitOut,
)
from app.services import schedules as schedule_service
from app.services.placement_events import household_label

ONE_DAY = timedelta(days=1)
# After this time somebody who is still "at work" simply forgot to check out.
LONGEST_VISIT = timedelta(hours=16)
# How far the home page looks for the next day of work.
LOOK_AHEAD_DAYS = 14


# --------------------------------------------------------------------------- rules
@dataclass(frozen=True)
class Visit:
    start: datetime
    end: datetime
    grace: timedelta
    agreed_before: bool  # the times were known before the visit started


def is_forgotten(record: AttendanceRecord, now: datetime) -> bool:
    return record.check_out_at is None and now - to_business(record.check_in_at) >= LONGEST_VISIT


def minutes_of(record: AttendanceRecord) -> int | None:
    if record.check_out_at is None:
        return None
    return int((to_business(record.check_out_at) - to_business(record.check_in_at)).total_seconds() // 60)


class WorkHistory:
    """One job over a period of days."""

    def __init__(
        self,
        employment: Employment,
        schedules: list[WorkSchedule],
        holidays: list[HouseholdHoliday],
        leave: list[LeaveRequest],
        records: list[AttendanceRecord],
        first_record_on: date | None,
        now: datetime,
    ) -> None:
        self.employment = employment
        self.records = sorted(records, key=lambda r: to_business(r.check_in_at))
        self._schedules = schedules
        self._holidays = holidays
        self._leave = leave
        self._first_record_on = first_record_on
        self._now = now

    # ----------------------------------------------------------------- one day
    def works_on(self, day: date) -> bool:
        return self.employment.start_date <= day <= (self.employment.end_date or date.max)

    def visits(self, day: date) -> list[Visit]:
        """The agreed times of that day, earliest first."""
        schedule = schedule_service.schedule_on(self._schedules, day) if self.works_on(day) else None
        if schedule is None:
            return []
        found = []
        for slot in schedule_service.slots_on([schedule], day):
            start = at_business_time(day, slot.start_time)
            found.append(
                Visit(
                    start=start,
                    end=start + timedelta(minutes=schedule_service.slot_minutes(slot)),
                    grace=timedelta(minutes=schedule.grace_minutes),
                    agreed_before=to_business(schedule.created_at) <= start,
                )
            )
        return found

    def holiday(self, day: date) -> HouseholdHoliday | None:
        if not self.works_on(day):
            return None
        return next((h for h in self._holidays if h.start_date <= day <= h.end_date), None)

    def leave(self, day: date) -> LeaveRequest | None:
        return next((item for item in self._leave if item.start_date <= day <= item.end_date), None)

    def is_off(self, day: date) -> bool:
        """A holiday, or leave the household approved."""
        leave = self.leave(day)
        return self.holiday(day) is not None or (leave is not None and leave.status == LeaveStatus.APPROVED.value)

    def records_on(self, day: date) -> list[AttendanceRecord]:
        return [r for r in self.records if r.work_date == day]

    # ----------------------------------------------------------------- arrivals
    @cached_property
    def _visit_of(self) -> dict[uuid.UUID, Visit]:
        """The visit each check-in belongs to: the first one that has not ended yet."""
        found = {}
        for record in self.records:
            checked_in = to_business(record.check_in_at)
            today = checked_in.date()
            candidates = [*self.visits(today - ONE_DAY), *self.visits(today)]  # yesterday's may run past midnight
            visit = next((v for v in candidates if v.end > checked_in), None)
            if visit is not None:
                found[record.id] = visit
        return found

    @cached_property
    def _late(self) -> dict[uuid.UUID, Visit]:
        late, arrived = {}, set()
        for record in self.records:
            visit = self._visit_of.get(record.id)
            if visit is None or visit.start in arrived:
                continue
            arrived.add(visit.start)
            delay = to_business(record.check_in_at) - visit.start
            if visit.agreed_before and delay > visit.grace and not self.is_off(visit.start.date()):
                late[record.id] = visit
        return late

    def visit_missed_by(self, record: AttendanceRecord) -> Visit | None:
        """The visit for which this check-in was late, if it was."""
        return self._late.get(record.id)

    def late_minutes(self, record: AttendanceRecord) -> int:
        visit = self._late.get(record.id)
        return int((to_business(record.check_in_at) - visit.start).total_seconds() // 60) if visit else 0

    def _end_of(self, record: AttendanceRecord) -> datetime:
        if record.check_out_at is not None:
            return to_business(record.check_out_at)
        if not is_forgotten(record, self._now):
            return self._now
        visit = self._visit_of.get(record.id)
        return visit.end if visit else to_business(record.check_in_at)

    def attended(self, visit: Visit) -> bool:
        """Was the worker checked in during any part of this visit?"""
        return any(to_business(r.check_in_at) < visit.end and self._end_of(r) > visit.start for r in self.records)

    # ----------------------------------------------------------------- answers
    def record_out(self, record: AttendanceRecord) -> AttendanceOut:
        people = {self.employment.worker_id: "worker", self.employment.employer_id: "employer"}
        return AttendanceOut(
            id=record.id,
            employment_id=record.employment_id,
            work_date=record.work_date,
            check_in_at=to_business(record.check_in_at),
            check_out_at=to_business(record.check_out_at) if record.check_out_at else None,
            minutes=minutes_of(record),
            source=record.source,
            status=record.status,
            worker_note=record.worker_note,
            employer_note=record.employer_note,
            late_minutes=self.late_minutes(record),
            end_time_needed=is_forgotten(record, self._now),
            updated_at=to_business(record.updated_at),
            changes=[
                AttendanceChangeOut(
                    action=change.action,
                    check_in_at=to_business(change.check_in_at),
                    check_out_at=to_business(change.check_out_at) if change.check_out_at else None,
                    note=change.note,
                    by=people.get(change.changed_by),
                    created_at=to_business(change.created_at),
                )
                for change in record.changes
            ],
        )

    def _entry_fields(self, day: date) -> dict:
        holiday, leave = self.holiday(day), self.leave(day)
        return {
            "employment_id": self.employment.id,
            "visits": [VisitOut(start_time=f"{v.start:%H:%M}", end_time=f"{v.end:%H:%M}") for v in self.visits(day)],
            "holiday": holiday.title if holiday else None,
            "leave": leave.status if leave else None,
            "records": [self.record_out(r) for r in self.records_on(day)],
        }

    def entry(self, day: date) -> DayEntry | None:
        """None: nothing was planned and nothing happened."""
        entry = DayEntry(**self._entry_fields(day))
        return entry if entry.visits or entry.holiday or entry.leave or entry.records else None

    def open_record(self) -> AttendanceOut | None:
        record = next((r for r in self.records if r.check_out_at is None), None)
        return self.record_out(record) if record else None

    def today_work(self, name: str) -> TodayWork:
        return TodayWork(
            **self._entry_fields(self._now.date()),
            name=name,
            has_times=bool(self._schedules),
            open_record=self.open_record(),
        )

    def summary(self, month: date) -> MonthSummary:
        today = self._now.date()
        days = [month + ONE_DAY * n for n in range(month_end(month).day)]
        # Without agreed times every day counts for leave and holidays.
        work_days = [d for d in days if self.works_on(d) and (self.visits(d) or not self._schedules)]
        so_far = [d for d in work_days if d <= today]
        planned = [d for d in work_days if self.visits(d) and not self.is_off(d)]
        records = [r for r in self.records if r.work_date in days]
        disputed = [r for r in records if r.status == AttendanceStatus.DISPUTED.value]
        finished = [r for r in records if r.check_out_at is not None and r.status != AttendanceStatus.DISPUTED.value]
        on_holiday = {d for d in so_far if self.holiday(d)}
        return MonthSummary(
            planned_days=len(planned),
            worked_days=len({r.work_date for r in finished}),
            worked_minutes=sum(minutes_of(r) or 0 for r in finished),
            leave_days=len([d for d in so_far if d not in on_holiday and self.is_off(d)]),
            holiday_days=len(on_holiday),
            late_days=len({r.work_date for r in records if self.late_minutes(r)}),
            days_without_record=len(
                [
                    d
                    for d in planned
                    if self._first_record_on
                    and self._first_record_on < d < today
                    and not any(self.attended(v) for v in self.visits(d))
                    and not self.records_on(d)
                ]
            ),
            waiting=len([r for r in finished if r.status == AttendanceStatus.PENDING.value]),
            disputed=len(disputed),
        )


# --------------------------------------------------------------------------- database
def _by_employment(rows: Iterable, employments: list[Employment]) -> dict[uuid.UUID, list]:
    grouped: dict[uuid.UUID, list] = {e.id: [] for e in employments}
    for row in rows:
        grouped[row.employment_id].append(row)
    return grouped


def load(
    db: Session, employments: list[Employment], first: date, last: date, now: datetime | None = None
) -> dict[uuid.UUID, WorkHistory]:
    """The history of every job from `first` to `last` (with a few queries, not a few per job)."""
    if not employments:
        return {}
    ids = [e.id for e in employments]
    records = db.scalars(
        select(AttendanceRecord).where(
            AttendanceRecord.employment_id.in_(ids),
            AttendanceRecord.status != AttendanceStatus.CANCELLED.value,
            or_(
                # One day more on each side: work may run past midnight.
                AttendanceRecord.work_date.between(first - ONE_DAY, last + ONE_DAY),
                AttendanceRecord.check_out_at.is_(None),
            ),
        )
    )
    leave = db.scalars(
        select(LeaveRequest).where(
            LeaveRequest.employment_id.in_(ids),
            LeaveRequest.status.in_([LeaveStatus.PENDING.value, LeaveStatus.APPROVED.value]),
            LeaveRequest.end_date >= first - ONE_DAY,
            LeaveRequest.start_date <= last,
        )
    )
    holidays = list(
        db.scalars(
            select(HouseholdHoliday).where(
                HouseholdHoliday.employer_id.in_({e.employer_id for e in employments}),
                HouseholdHoliday.cancelled_at.is_(None),
                HouseholdHoliday.end_date >= first - ONE_DAY,
                HouseholdHoliday.start_date <= last,
            )
        )
    )
    first_records = dict(
        db.execute(
            select(AttendanceRecord.employment_id, func.min(AttendanceRecord.work_date))
            .where(AttendanceRecord.employment_id.in_(ids), AttendanceRecord.status != AttendanceStatus.CANCELLED.value)
            .group_by(AttendanceRecord.employment_id)
        ).all()
    )
    records_of, leave_of = _by_employment(records, employments), _by_employment(leave, employments)
    schedules_of = schedule_service.schedules_for(db, ids)
    return {
        e.id: WorkHistory(
            employment=e,
            schedules=schedules_of[e.id],
            holidays=[h for h in holidays if h.employer_id == e.employer_id and h.employment_id in (None, e.id)],
            leave=leave_of[e.id],
            records=records_of[e.id],
            first_record_on=first_records.get(e.id),
            now=now or business_now(),
        )
        for e in employments
    }


# --------------------------------------------------------------------------- pages
def other_name(db: Session, employment: Employment, viewer: Role) -> str:
    """How the other side is called: the household for a worker, the worker for a household."""
    if viewer is Role.EMPLOYER:
        return db.get(Profile, employment.worker_id).full_name
    return household_label(db, employment.employer_id)


def _mark_overlaps(entries: list[DayEntry], names: dict[uuid.UUID, str], day: date, histories: dict) -> None:
    """Two homes expect the worker at the same time. Only for the worker: a home never learns about other homes."""
    planned = [
        (entry, shown, visit)
        for entry in entries
        if not histories[entry.employment_id].is_off(day)
        for shown, visit in zip(entry.visits, histories[entry.employment_id].visits(day), strict=True)
    ]
    for entry, shown, visit in planned:
        shown.overlaps = sorted(
            {
                names[other.employment_id]
                for other, _, theirs in planned
                if other is not entry and visit.start < theirs.end and theirs.start < visit.end
            }
        )


def next_workday(db: Session, employments: list[Employment]) -> NextWorkday | None:
    """The next day with agreed times that have not passed yet, without holidays and approved leave."""
    now = business_now()
    today = now.date()
    histories = load(db, employments, today, today + ONE_DAY * LOOK_AHEAD_DAYS, now)
    for day in (today + ONE_DAY * n for n in range(LOOK_AHEAD_DAYS + 1)):
        visits = [
            (visit, employment)
            for employment in employments
            if not histories[employment.id].is_off(day)
            for visit in histories[employment.id].visits(day)
            if visit.end > now
        ]
        if visits:
            visits.sort(key=lambda found: found[0].start)
            return NextWorkday(
                day=day,
                visits=[
                    NextVisit(
                        employment_id=employment.id,
                        name=other_name(db, employment, Role.WORKER),
                        start_time=f"{visit.start:%H:%M}",
                        end_time=f"{visit.end:%H:%M}",
                    )
                    for visit, employment in visits
                ],
            )
    return None


def today_for(db: Session, employments: list[Employment], viewer: Role) -> list[TodayWork]:
    today = business_now().date()
    histories = load(db, employments, today, today)
    items = [histories[e.id].today_work(other_name(db, e, viewer)) for e in employments]
    if viewer is Role.WORKER:
        _mark_overlaps(items, {i.employment_id: i.name for i in items}, today, histories)
    # People at work first, then in the order of the day.
    return sorted(
        items,
        key=lambda i: (i.open_record is None, i.visits[0].start_time if i.visits else "99", i.name.casefold()),
    )


def _during(employments: list[Employment], month: date) -> Iterator[Employment]:
    for employment in employments:
        if employment.start_date <= month_end(month) and (employment.end_date or date.max) >= month:
            yield employment


def calendar(db: Session, employments: list[Employment], viewer: Role, month: date) -> CalendarOut:
    jobs = list(_during(employments, month))
    last = month_end(month)
    histories = load(db, jobs, month, last)
    names = {e.id: other_name(db, e, viewer) for e in jobs}
    days = []
    for day in (month + ONE_DAY * n for n in range(last.day)):
        entries = [entry for e in jobs if (entry := histories[e.id].entry(day))]
        if entries:
            if viewer is Role.WORKER:
                _mark_overlaps(entries, names, day, histories)
            entries.sort(key=lambda i: i.visits[0].start_time if i.visits else "99")
            days.append(CalendarDay(day=day, entries=entries))
    return CalendarOut(
        month=format_month(month),
        today=business_now().date(),
        jobs=[
            CalendarJob(
                employment_id=e.id,
                name=names[e.id],
                active=e.status == EmploymentStatus.ACTIVE.value,
                summary=histories[e.id].summary(month),
                open_record=histories[e.id].open_record(),
            )
            for e in jobs
        ],
        days=days,
    )
