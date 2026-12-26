"""Numbers and lists for a society (M9). Nothing about wages, and no phone numbers."""

from collections import Counter
from datetime import date, datetime, timedelta

from sqlalchemy.orm import Session

from app.core.constants import CheckKind, HomeWorkerStatus, RosterStatus, SocietyHomeStatus
from app.core.dates import business_today, month_start, to_business
from app.models import Society
from app.schemas.society import (
    BuildingNumbers,
    CheckOut,
    EndingCheck,
    HomeNumbers,
    SocietyHomeOut,
    SocietyReport,
    SocietyWorkerOut,
    StaffNumbers,
    WorkerNumbers,
)
from app.services import society_homes, society_workers
from app.services.spreadsheet import csv_text

EXPIRES_SOON = timedelta(days=30)
CONFIRMED_HOME = SocietyHomeStatus.CONFIRMED.value
ON_LIST = RosterStatus.ACTIVE.value
# Stands in every file and on every printed report. A test checks that no wage ever gets into them.
NO_WAGES = (
    "This file holds no wages. Salaries are private between the worker and the household, "
    "and BenefitShare never shows them to a society."
)


def standing(worker: SocietyWorkerOut, kind: CheckKind) -> CheckOut | None:
    """The newest check of this kind that was not cancelled."""
    return next((check for check in worker.checks if check.kind == kind.value and check.voided_at is None), None)


def police_state(worker: SocietyWorkerOut, today: date) -> str:
    check = standing(worker, CheckKind.POLICE)
    if check is None:
        return "missing"
    if check.valid_until is None or check.valid_until > today + EXPIRES_SOON:
        return "valid"
    return "ends_soon" if check.valid_until >= today else "expired"


def ending_checks(workers: list[SocietyWorkerOut], today: date) -> list[EndingCheck]:
    """Police checks that end within 30 days or have ended, the oldest date first."""
    found = [
        EndingCheck(worker_id=w.id, worker=w.name, valid_until=check.valid_until, expired=check.valid_until < today)
        for w in workers
        if police_state(w, today) in ("ends_soon", "expired") and (check := standing(w, CheckKind.POLICE))
    ]
    return sorted(found, key=lambda item: item.valid_until)


def _within(moment: datetime | None, month: date) -> bool:
    return moment is not None and month_start(to_business(moment).date()) == month


def report(db: Session, society: Society, month: date) -> SocietyReport:
    """`joined` and `left` are about the chosen month, everything else is as of today."""
    today = business_today()
    homes = society_homes.homes_out(db, society)
    people = society_workers.workers(db, society)
    confirmed = [home for home in homes if home.status == CONFIRMED_HOME]
    active = [person for person in people if person.status == ON_LIST]
    police = Counter(police_state(person, today) for person in active)
    identity = sum(standing(person, CheckKind.IDENTITY) is not None for person in active)
    staff = Counter(person.job_title or "" for person in active if person.relationship == society_workers.STAFF)

    per_building: dict[str | None, list[SocietyHomeOut]] = {b.name: [] for b in society_homes.buildings(db, society)}
    for home in confirmed:
        per_building.setdefault(home.building, []).append(home)

    return SocietyReport(
        month=month,
        homes=HomeNumbers(
            confirmed=len(confirmed),
            waiting=sum(home.status in society_homes.OPEN for home in homes) - len(confirmed),
            joined=sum(_within(home.confirmed_at, month) for home in homes),
            left=sum(home.status == SocietyHomeStatus.ENDED.value and _within(home.closed_at, month) for home in homes),
        ),
        buildings=[
            BuildingNumbers(name=name, homes=len(group), workers=sum(home.active_workers or 0 for home in group))
            for name, group in per_building.items()
        ],
        workers=WorkerNumbers(
            on_list=len(active),
            staff=sum(staff.values()),
            waiting=sum(person.status == RosterStatus.INVITED.value for person in people),
            joined=sum(
                person.status in (ON_LIST, RosterStatus.ENDED.value) and _within(person.responded_at, month)
                for person in people
            ),
            left=sum(
                person.status == RosterStatus.ENDED.value
                and person.responded_at is not None
                and _within(person.ended_at, month)
                for person in people
            ),
            identity_checked=identity,
            identity_missing=len(active) - identity,
            police_valid=police["valid"],
            police_ends_soon=police["ends_soon"],
            police_expired=police["expired"],
            police_missing=police["missing"],
        ),
        staff=[StaffNumbers(job_title=job, people=count) for job, count in sorted(staff.items())],
    )


# --------------------------------------------------------------------------- files for a spreadsheet
def _day(moment: datetime | None) -> date | None:
    return to_business(moment).date() if moment else None


def workers_csv(db: Session, society: Society) -> str:
    header = ["Name", "Type", "Job", "Status", "On the list since", "Homes", "Identity checked on"]
    header += ["Police check on", "Police check valid until"]
    rows = []
    for person in society_workers.workers(db, society):
        if person.status not in (RosterStatus.INVITED.value, ON_LIST):
            continue
        identity, police = standing(person, CheckKind.IDENTITY), standing(person, CheckKind.POLICE)
        homes = [home.household for home in person.homes if home.status == HomeWorkerStatus.CONFIRMED.value]
        rows.append(
            [
                person.name,
                "Housekeeping staff" if person.relationship == society_workers.STAFF else "Worker",
                person.job_title,
                "On the list" if person.status == ON_LIST else "Waiting for an answer",
                _day(person.responded_at),
                "; ".join(homes),
                identity.checked_on if identity else None,
                police.checked_on if police else None,
                police.valid_until if police else None,
            ]
        )
    return csv_text([header, *rows, [], [NO_WAGES]])


def homes_csv(db: Session, society: Society) -> str:
    rows = [
        [home.building, home.unit, home.name, home.contact, _day(home.confirmed_at), home.active_workers]
        for home in society_homes.homes_out(db, society)
        if home.status == CONFIRMED_HOME
    ]
    rows.sort(key=lambda row: (str(row[0] or ""), str(row[1] or "")))
    header = ["Building", "Flat", "Household", "Contact person", "Since", "People working there"]
    return csv_text([header, *rows, [], [NO_WAGES]])
