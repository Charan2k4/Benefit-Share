"""Sample accounts for trying out the app on a development project.

`python -m app.cli seed-demo --confirm` creates NEW logins (names end with
"(demo)") and lets them use the application through its own API, so the sample
data obeys the same rules as everybody's data. Accounts that already exist are
never read, changed or deleted, and it refuses to run in production.
"""

import logging
import secrets
import uuid
from dataclasses import dataclass
from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_authenticated_user
from app.core.config import Settings
from app.core.dates import add_months, business_today, month_start
from app.core.errors import AppError, ConflictError
from app.core.security import AuthenticatedUser
from app.integrations.supabase_admin import SupabaseAdmin
from app.models import Profile
from app.services import applications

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


@dataclass(frozen=True)
class DemoLogins:
    emails: dict[str, str]
    password: str
    phones: tuple[str, str]


class _Demo:
    """Sends requests to the application as one of the demo people."""

    def __init__(self, client: TestClient, users: dict[str, uuid.UUID]) -> None:
        self._client, self._users = client, users
        self._acting = next(iter(users.values()))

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
    for who, name, place in [("worker", "Lakshmi (demo)", "Madhapur"), ("worker 2", "Sunita (demo)", "Kondapur")]:
        demo.post(who, "/onboarding", {"account_type": "worker", "full_name": name, "general_location": place})
    for who, name in [("employer", "Ravi Kumar (demo)"), ("employer 2", "Meera Iyer (demo)")]:
        demo.post(who, "/onboarding", {"account_type": "employer", "full_name": name})
    applicants = [
        (
            "society",
            {
                "kind": "society",
                "applicant_name": "Anita Shah (demo)",
                "organisation_name": "Green Meadows (demo)",
                "address": "Plot 12, MG Road",
                "state": "Telangana",
            },
        ),
        (
            "agency",
            {
                "kind": "staffing_agency",
                "applicant_name": "Asha Verma (demo)",
                "organisation_name": "Helping Hands (demo)",
                "service_areas": ["Madhapur", "Kondapur"],
            },
        ),
    ]
    for who, details in applicants:
        body = {"contact_phone": "040 1234 5678", "city": "Hyderabad", **details}
        application = demo.post(who, "/onboarding/application", body)
        applications.approve(db, uuid.UUID(application["id"]))


def _work_in_homes(demo: _Demo) -> dict[tuple[str, str], str]:
    """Both workers work for the first household, Lakshmi also for the second one."""
    start = add_months(month_start(business_today()), -1).isoformat()
    codes = {}
    for who, name in [("employer", "Kumar family (demo)"), ("employer 2", "Iyer family (demo)")]:
        demo.call(who, "PATCH", "/employer/profile", {"household_name": name})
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


def _salary_and_days(demo: _Demo, jobs: dict[tuple[str, str], str]) -> None:
    today = business_today()
    last_month = add_months(month_start(today), -1)
    job = jobs["worker", "employer"]

    def record(employer: str, employment: str, kind: str, body: dict):
        return demo.post(
            employer, f"/employer/employments/{employment}/{kind}", {**body, "client_reference": str(uuid.uuid4())}
        )

    def pay(employer: str, employment: str, amount: int, method: str):
        body = {"amount": amount, "payment_date": today.isoformat(), "payment_method": method}
        return record(employer, employment, "payments", {**body, "period_month": f"{last_month:%Y-%m}"})

    pay("employer", job, 4000, "cash")
    pay("employer", jobs["worker 2", "employer"], 9000, "upi")
    pay("employer 2", jobs["worker", "employer 2"], 3000, "upi")
    record("employer", job, "advances", {"amount": 1000, "given_on": today.isoformat(), "reason": "School fees"})
    record("employer", job, "bonuses", {"amount": 500, "bonus_date": today.isoformat(), "reason": "Festival"})

    # The three working days before today, still to be confirmed by the household.
    day, added = today, 0
    while added < 3 and day > last_month:
        day -= timedelta(days=1)
        if day.isoweekday() in EVERY_DAY_BUT_SUNDAY:
            times = {"work_date": day.isoformat(), "start_time": "08:05", "end_time": "10:00"}
            demo.post("worker", "/worker/attendance", {"employment_id": job, **times})
            added += 1
    leave_day = (today + timedelta(days=7)).isoformat()
    leave = {"employment_ids": [job], "start_date": leave_day, "end_date": leave_day, "reason": "Wedding in the family"}
    demo.post("worker", "/worker/leave", leave)

    spent = {"kind": "expense", "category": "food", "amount": 850, "entry_date": today.isoformat()}
    demo.post("worker", "/worker/money-plan/entries", {**spent, "client_reference": str(uuid.uuid4())})
    demo.post("worker", "/worker/money-plan/goals", {"name": "School fees", "target_amount": 5000})


def _organisations(demo: _Demo, phones: tuple[str, str]) -> None:
    society_id = demo.call("society", "GET", "/society/profile")["id"]
    demo.call("employer", "PATCH", "/employer/profile", {"society_id": society_id, "society_unit": "402"})
    home = demo.call("society", "GET", "/society/households")[0]
    demo.post("society", f"/society/households/{home['id']}/answer", {"accept": True})
    # Two questions that Sunita can answer.
    demo.post("society", "/society/workers", {"name": "Sunita (demo)", "phone": phones[1]})
    demo.post("agency", "/agency/workers", {"name": "Sunita (demo)", "phone": phones[1]})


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
    demo = _Demo(TestClient(app), users)
    app.dependency_overrides[get_authenticated_user] = demo.user
    _open_accounts(demo, db)
    jobs = _work_in_homes(demo)
    _salary_and_days(demo, jobs)
    _organisations(demo, phones)
    return DemoLogins(EMAILS, password, phones)
