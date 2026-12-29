"""Sample accounts: for a development project, and for the demo website (DEMO_MODE).

`python -m app.cli seed-demo --confirm` creates NEW logins and lets them use the
application through its own API, so the sample data obeys the same rules as
everybody's data. Accounts that already exist are never read, changed or
deleted, and it refuses to run in production.

Names end with "(demo)", so nobody mistakes them for real people. Only the demo
website leaves that out: there the whole site says that it shows sample data.

The story: Lakshmi works for the Kumar and the Iyer family. Sunita works for the
Kumar family, came to the Iyer family through an agency, and goes on leave soon,
so the agency looks for a stand-in. All amounts follow from the same records.
"""

import logging
import secrets
import uuid
from dataclasses import dataclass
from datetime import date, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_authenticated_user
from app.core.config import Settings
from app.core.dates import add_months, business_today, month_start
from app.core.errors import AppError, ConflictError
from app.core.security import AuthenticatedUser
from app.integrations.supabase_admin import SupabaseAdmin
from app.models import Profile, WelfareScheme
from app.schemas.operator import SocietyCreate
from app.services import applications, invitations, operators, scheme_loader

API = "/api/v1"
# example.com belongs to nobody, so no email can reach a stranger.
EMAILS = {
    "employer": "demo.employer@example.com",
    "employer 2": "demo.employer2@example.com",
    "society": "demo.society@example.com",
    "agency": "demo.agency@example.com",
}
DEFAULT_PHONES = ("+919000000001", "+919000000002")
EVERY_DAY_BUT_SUNDAY = [1, 2, 3, 4, 5, 6]
MONTHS = 3  # how long everybody has been working already


@dataclass(frozen=True)
class DemoLogins:
    emails: dict[str, str]
    password: str
    phones: tuple[str, str]


class _Demo:
    """Sends requests to the application as one of the demo people."""

    def __init__(self, client: TestClient, users: dict[str, uuid.UUID], mark: str) -> None:
        self._client, self._users, self._mark = client, users, mark
        self._acting = next(iter(users.values()))

    def name(self, name: str) -> str:
        return f"{name}{self._mark}"

    def user(self) -> AuthenticatedUser:
        return AuthenticatedUser(user_id=self._acting, email=None)

    def call(self, who: str, method: str, path: str, body: dict | None = None):
        self._acting = self._users[who]
        response = self._client.request(method, f"{API}{path}", json=body)
        if response.status_code >= 400:
            raise AppError(f"The demo data is not complete: {method} {path} answered {response.text}")
        return response.json() if response.content else None

    def post(self, who: str, path: str, body: dict | None = None):
        return self.call(who, "POST", path, body)


def _create_logins(admin: SupabaseAdmin, phones: tuple[str, str], password: str) -> dict[str, uuid.UUID]:
    """All of them or none."""
    users: dict[str, uuid.UUID] = {}
    try:
        for who, email in EMAILS.items():
            users[who] = admin.create_user(email=email, password=password)
        for who, phone in zip(("worker", "worker 2"), phones, strict=True):
            users[who] = admin.create_user(phone=phone)
    except AppError:
        for user_id in users.values():
            admin.delete_user(user_id)
        raise
    return users


def _open_accounts(demo: _Demo, db: Session) -> None:
    agreed = {"accept_terms": True}
    for who, name, place in [("worker", "Lakshmi Devi", "Madhapur"), ("worker 2", "Sunita Yadav", "Kondapur")]:
        body = {"account_type": "worker", "full_name": demo.name(name), "general_location": place, **agreed}
        demo.post(who, "/onboarding", body)
    for who, name in [("employer", "Ravi Kumar"), ("employer 2", "Meera Iyer")]:
        demo.post(who, "/onboarding", {"account_type": "employer", "full_name": demo.name(name), **agreed})
    society = operators.create_society(
        db,
        SocietyCreate(
            society_name=demo.name("Green Meadows"), address="Plot 12, MG Road", city="Hyderabad", state="Telangana"
        ),
    )
    invitation = invitations.create_invitation(
        db, society_id=society.id, email=EMAILS["society"], created_by=None, ttl_hours=1, frontend_url=""
    )
    joining = {"full_name": demo.name("Anita Shah"), "invitation_token": invitation.token, **agreed}
    demo.post("society", "/onboarding/society-admin", joining)
    details = {
        "kind": "staffing_agency",
        "applicant_name": demo.name("Asha Verma"),
        "organisation_name": demo.name("Helping Hands"),
        "service_areas": ["Madhapur", "Kondapur"],
        "contact_phone": "040 1234 5678",
        "city": "Hyderabad",
    }
    application = demo.post("agency", "/onboarding/application", details)
    applications.approve(db, uuid.UUID(application["id"]))


def _work_in_homes(demo: _Demo) -> dict[tuple[str, str], str]:
    """Both workers work for the first household, Lakshmi also for the second one."""
    start = add_months(month_start(business_today()), -MONTHS).isoformat()
    codes = {}
    for who, name, address in [
        ("employer", "Kumar family", "Flat 402, Tower A, Green Meadows"),
        ("employer 2", "Iyer family", "Flat 110, Tower B, Green Meadows"),
    ]:
        demo.call(who, "PATCH", "/employer/profile", {"household_name": demo.name(name), "household_address": address})
        codes[who] = demo.call(who, "GET", "/employer/profile")["employer"]["household_code"]
    jobs = {}
    for worker, employer, work, salary, start_time, end_time in [
        ("worker", "employer", "Cooking and cleaning", 6000, "08:00", "10:00"),
        ("worker", "employer 2", "Cleaning", 3000, "11:00", "12:00"),
        ("worker 2", "employer", "Looking after grandmother", 9000, "10:00", "16:00"),
    ]:
        request = demo.post(worker, "/worker/connection-requests", {"code": codes[employer]})
        slot = {"weekdays": EVERY_DAY_BUT_SUNDAY, "start_time": start_time, "end_time": end_time}
        terms = {
            "work_description": work,
            "start_date": start,
            "payment_day": 5,
            "monthly_salary": salary,
            "schedule": {"slots": [slot]},
            "confirm_details": True,
        }
        job = demo.post(employer, f"/employer/connection-requests/{request['id']}/approve", terms)
        demo.post(worker, f"/worker/employments/{job['id']}/acknowledge")
        jobs[worker, employer] = job["id"]
    return jobs


def _salary(demo: _Demo, jobs: dict[tuple[str, str], str]) -> None:
    """Older months are paid and confirmed. Last month Lakshmi still gets 1000 from the Kumar family,
    1000 waits for her answer, and Sunita says that 500 of her payment did not arrive."""
    today = business_today()
    this_month = month_start(today)
    lakshmi, sunita = jobs["worker", "employer"], jobs["worker 2", "employer"]
    iyer = jobs["worker", "employer 2"]

    def record(employer: str, job: str, kind: str, body: dict) -> str:
        body = {**body, "client_reference": str(uuid.uuid4())}
        return demo.post(employer, f"/employer/employments/{job}/{kind}", body)["id"]

    def answer(worker: str, kind: str, record_id: str, **body) -> None:
        body = {"response": "acknowledged", **body}
        demo.post(worker, f"/worker/salary-records/{kind}s/{record_id}/respond", body)

    def pay(employer: str, job: str, amount: int, month: date, method: str) -> str:
        paid_on = min(add_months(month, 1) + timedelta(days=4), today)
        body = {"amount": amount, "payment_date": paid_on.isoformat(), "payment_method": method}
        return record(employer, job, "payments", {**body, "period_month": f"{month:%Y-%m}"})

    for back in range(MONTHS, 1, -1):
        month = add_months(this_month, -back)
        answer("worker", "transaction", pay("employer", lakshmi, 6000, month, "upi"))
        answer("worker", "transaction", pay("employer 2", iyer, 3000, month, "upi"))
        answer("worker 2", "transaction", pay("employer", sunita, 9000, month, "bank_transfer"))
    last = add_months(this_month, -1)
    answer("worker", "transaction", pay("employer", lakshmi, 4000, last, "cash"))
    pay("employer", lakshmi, 1000, last, "cash")
    answer("worker", "transaction", pay("employer 2", iyer, 3000, last, "upi"))
    wrong = pay("employer", sunita, 9000, last, "cash")
    answer("worker 2", "transaction", wrong, response="disputed", received_amount=8500, note="I got 8500, not 9000.")
    advance = {"amount": 1000, "given_on": today.isoformat(), "reason": "School fees"}
    answer("worker", "advance", record("employer", lakshmi, "advances", advance))
    record("employer", sunita, "bonuses", {"amount": 500, "bonus_date": today.isoformat(), "reason": "Festival"})
    demo.post("employer", f"/employer/employments/{lakshmi}/letter")


def _days(demo: _Demo, jobs: dict[tuple[str, str], str]) -> None:
    """The last working days: the older ones are confirmed, the newest one waits for the household."""
    today, job = business_today(), jobs["worker", "employer"]
    for minutes, back in enumerate(range(7, 0, -1)):
        day = today - timedelta(days=back)
        if day.isoweekday() not in EVERY_DAY_BUT_SUNDAY:
            continue
        waiting = demo.call("employer", "GET", "/employer/attendance/waiting")
        seen = [{"id": r["id"], "updated_at": r["updated_at"]} for group in waiting for r in group["records"]]
        if seen:
            demo.post("employer", "/employer/attendance/confirm", {"records": seen})
        times = {"work_date": day.isoformat(), "start_time": f"08:0{minutes}", "end_time": "10:00"}
        demo.post("worker", "/worker/attendance", {"employment_id": job, **times})
    for days_ahead, reason_kind, reason in [(7, "family", "Wedding in the family"), (21, "personal", None)]:
        leave_day = (today + timedelta(days=days_ahead)).isoformat()
        body = {"employment_ids": [job], "start_date": leave_day, "end_date": leave_day, "reason_kind": reason_kind}
        requests = demo.post("worker", "/worker/leave", {**body, **({"reason": reason} if reason else {})})
        if days_ahead == 21:
            demo.post("employer", f"/employer/leave/{requests[0]['id']}/approve", {})


def _help(demo: _Demo, db: Session, jobs: dict[tuple[str, str], str]) -> None:
    """Money plan, a scheme application, a loan the household offers to give, and a shared passport."""
    today = business_today()
    job = jobs["worker", "employer"]

    def once() -> dict:
        return {"client_reference": str(uuid.uuid4())}

    spent_on = today.isoformat()
    for category, amount in [("food", 2850), ("rent", 3500), ("travel", 400)]:
        spent = {"kind": "expense", "category": category, "amount": amount, "entry_date": spent_on}
        demo.post("worker", "/worker/money-plan/entries", {**spent, **once()})
    demo.post("worker", "/worker/money-plan/goals", {"name": "School fees", "target_amount": 5000})
    goal = demo.call("worker", "GET", "/worker/money-plan")["savings"]["goals"][0]["id"]
    saved = {"direction": "put_in", "amount": 1500, "entry_date": spent_on, "goal_id": goal}
    demo.post("worker", "/worker/money-plan/savings", {**saved, **once()})

    if db.scalar(select(WelfareScheme.id).limit(1)) is None:
        scheme_loader.load(db)
    applied = {
        "status": "applied",
        "applied_on": (today - timedelta(days=20)).isoformat(),
        "follow_up_on": (today + timedelta(days=10)).isoformat(),
    }
    demo.call("worker", "PUT", "/worker/schemes/e-shram/application", applied)

    loan = {"kind": "loan", "purpose": "school", "amount": 3000, "repay_plan": "500 every month from my salary"}
    words = {"message": "The school fee is due next month."}
    demo.post("worker", "/worker/assistance", {**loan, **words, "employment_ids": [job], **once()})
    part = demo.call("employer", "GET", "/employer/assistance")[0]
    demo.post("employer", f"/employer/assistance/{part['id']}/pledge", {"amount": 2000, "note": "After the 5th."})
    passport = {"job_ids": [job], "sections": ["location", "attendance"], "days": 7, "shared_with": "New household"}
    demo.post("worker", "/worker/passport/shares", passport)


def _organisations(demo: _Demo, phones: tuple[str, str]) -> None:
    today = business_today()
    society_id = demo.call("society", "GET", "/society/profile")["id"]
    for who, flat in [("employer", "402"), ("employer 2", "110")]:
        demo.call(who, "PATCH", "/employer/profile", {"society_id": society_id, "society_unit": flat})
    homes = {home["unit"]: home for home in demo.call("society", "GET", "/society/households")}
    demo.post("society", f"/society/households/{homes['402']['id']}/answer", {"accept": True})
    demo.post("society", "/society/buildings", {"name": "Tower A"})

    sunita = {"name": demo.name("Sunita Yadav"), "phone": phones[1]}
    on_society = demo.post("society", "/society/workers", sunita)["id"]
    on_agency = demo.post("agency", "/agency/workers", sunita)["id"]
    demo.post("society", "/society/workers", {"name": demo.name("Lakshmi Devi"), "phone": phones[0]})
    for entry in demo.call("worker 2", "GET", "/worker/organisations"):
        demo.post("worker 2", f"/worker/organisations/{entry['id']}/accept")
    for kind, checked, valid in [("identity", 40, None), ("police", 345, 20)]:
        check = {"kind": kind, "checked_on": (today - timedelta(days=checked)).isoformat()}
        if valid:
            check["valid_until"] = (today + timedelta(days=valid)).isoformat()
        demo.post("society", f"/society/workers/{on_society}/checks", check)

    code = demo.call("employer 2", "GET", "/employer/profile")["employer"]["household_code"]
    placed = {"roster_id": on_agency, "household_code": code, "work_description": "Cooking in the evening"}
    placement = demo.post("agency", "/agency/placements", {**placed, "work_days": [1, 2, 3, 4, 5]})
    demo.post("worker 2", f"/worker/placements/{placement['id']}/accept")
    request = demo.call("employer 2", "GET", "/employer/connection-requests?status=pending")[0]
    terms = {
        "work_description": "Cooking in the evening",
        "start_date": (today - timedelta(days=10)).isoformat(),
        "payment_day": 5,
        "monthly_salary": 4000,
        "confirm_details": True,
    }
    job = demo.post("employer 2", f"/employer/connection-requests/{request['id']}/approve", terms)
    demo.post("worker 2", f"/worker/employments/{job['id']}/acknowledge")
    leave = {
        "leave_from": (today + timedelta(days=5)).isoformat(),
        "leave_until": (today + timedelta(days=12)).isoformat(),
    }
    demo.post("agency", f"/agency/placements/{placement['id']}/leave", {**leave, "find_stand_in": True})


def seed(db: Session, settings: Settings, admin: SupabaseAdmin, phones: tuple[str, str] = DEFAULT_PHONES) -> DemoLogins:
    if settings.is_production:
        raise AppError("This is the production system (ENVIRONMENT=production). Demo accounts do not belong here.")
    existing = Profile.email.in_(EMAILS.values()) | Profile.phone.in_(phones)
    if db.scalar(select(Profile.id).where(existing).limit(1)):
        raise ConflictError("The demo accounts, or accounts with these mobile numbers, are already there.")

    from app.main import create_app  # here, because the application itself does not need this module

    password = secrets.token_urlsafe(12)
    users = _create_logins(admin, phones, password)
    app = create_app()
    logging.getLogger("httpx").setLevel(logging.WARNING)  # otherwise every request below is printed
    demo = _Demo(TestClient(app), users, "" if settings.demo_mode else " (demo)")
    app.dependency_overrides[get_authenticated_user] = demo.user
    _open_accounts(demo, db)
    jobs = _work_in_homes(demo)
    _salary(demo, jobs)
    _days(demo, jobs)
    _organisations(demo, phones)
    _help(demo, db, jobs)
    return DemoLogins(EMAILS, password, phones)
