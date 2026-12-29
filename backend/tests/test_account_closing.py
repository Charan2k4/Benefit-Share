"""Terms, privacy switches, "Your Numbers" and closing an account."""

import json
import re
import time
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import func, select

from app import cli
from app.core.config import get_settings
from app.core.constants import TERMS_VERSION
from app.integrations.supabase_admin import SupabaseAdmin
from app.models import MoneyEntry, Notification, Profile, WorkerFile
from app.models.base import utcnow
from app.services import account_deletion
from tests.conftest import make_token, notification_codes, requires_postgres
from tests.test_agencies import invite, on_list
from tests.test_salary import pay, ref

API = "/api/v1"
ASK = {"understood": True}


class Supabase:
    """Supabase's admin API, remembering what it was asked to do."""

    def __init__(self) -> None:
        self.requests: list[tuple[str, str, dict]] = []
        self.answer = 200

        def handler(request: httpx.Request) -> httpx.Response:
            self.requests.append((request.method, request.url.path, json.loads(request.content or b"{}")))
            return httpx.Response(self.answer, json={})

        settings = get_settings().model_copy(update={"supabase_secret_key": SecretStr("test-secret")})
        self.admin = SupabaseAdmin(settings, httpx.Client(transport=httpx.MockTransport(handler)))


def just_logged_in(user, seconds_ago: int = 60):
    """The token says when the password or the code was entered."""
    entered = {"amr": [{"method": "otp", "timestamp": int(time.time()) - seconds_ago}]}
    return {"Authorization": f"Bearer {make_token(user.id, user.email, extra=entered)}"}


def _when(answer: dict) -> datetime:
    """SQLite forgets the time zone; the times are in UTC."""
    when = datetime.fromisoformat(answer["scheduled_for"])
    return when if when.tzinfo else when.replace(tzinfo=UTC)


def ask(client, user, **kwargs):
    return client.post(f"{API}/me/deletion", json=ASK, headers=just_logged_in(user, **kwargs))


def close(client, db, user) -> Supabase:
    assert ask(client, user).status_code == 200
    supabase = Supabase()
    assert account_deletion.process_due(db, supabase.admin, utcnow() + timedelta(days=8)) == 1
    db.expire_all()
    return supabase


# --------------------------------------------------------------------------- terms
def test_new_accounts_agree_to_the_terms_and_old_ones_are_asked(client, onboard, db):
    asked, agreed = onboard("worker"), onboard("worker", accept_terms=True)
    assert client.get(f"{API}/me", headers=agreed.headers).json()["profile"]["needs_terms"] is False
    me = client.get(f"{API}/me", headers=asked.headers).json()
    assert me["profile"]["needs_terms"] is True and me["terms_version"] == TERMS_VERSION
    old = client.post(f"{API}/me/terms", json={"version": "2020-01"}, headers=asked.headers)
    assert old.json()["error"]["code"] == "terms_changed"
    accepted = client.post(f"{API}/me/terms", json={"version": TERMS_VERSION}, headers=asked.headers)
    assert accepted.status_code == 200
    assert client.get(f"{API}/me", headers=asked.headers).json()["profile"]["needs_terms"] is False


# --------------------------------------------------------------------------- what other people may see
def test_the_worker_decides_about_area_and_invitations(client, onboard, connect, agency):
    worker = onboard("worker", general_location="Madhapur")
    employer, office = onboard("employer"), agency()
    job = connect(worker, employer)

    def seen():
        return client.get(f"{API}/employments/{job}", headers=employer.headers).json()["worker"]["general_location"]

    assert seen() == "Madhapur"
    switches = {"share_location": False, "allow_invitations": False}
    changed = client.patch(f"{API}/worker/profile", json=switches, headers=worker.headers)
    assert changed.status_code == 200, changed.text
    assert seen() is None
    # The agency is not told that this person does not want invitations.
    invited = invite(client, office, worker.phone)
    assert (invited.status_code, invited.json()["status"]) == (201, "invited")
    assert client.get(f"{API}/worker/organisations", headers=worker.headers).json() == []
    assert "organisation_invited" not in notification_codes(client, worker)


# --------------------------------------------------------------------------- numbers
def test_your_numbers_are_counted_from_real_records(client, onboard, connect, agency, society_admin):
    worker, employer = onboard("worker"), onboard("employer")
    office = agency()
    job = connect(worker, employer, salary=5000)

    def numbers(user):
        items = client.get(f"{API}/me/numbers", headers=user.headers).json()["items"]
        return {item["code"]: item["count"] for item in items}

    assert numbers(employer)["payments_recorded"] == 0
    record = pay(client, employer, job, 5000).json()["id"]
    assert (numbers(employer)["payments_recorded"], numbers(worker)["payments_confirmed"]) == (1, 0)
    yes = {"response": "acknowledged"}
    client.post(f"{API}/worker/salary-records/transactions/{record}/respond", json=yes, headers=worker.headers)
    assert numbers(worker)["payments_confirmed"] == 1 and numbers(worker)["homes_worked_for"] == 1
    on_list(client, office, worker)
    assert numbers(office)["workers_on_list"] == 1
    assert set(numbers(society_admin)) == {"homes_joined", "workers_on_list", "work_confirmed", "checks_recorded"}


# --------------------------------------------------------------------------- asking to close the account
def test_closing_needs_a_new_login_and_a_clear_yes(client, onboard):
    worker = onboard("worker")
    path = f"{API}/me/deletion"
    assert client.post(path, json=ASK, headers=worker.headers).json()["error"]["code"] == "login_again"
    late = ask(client, worker, seconds_ago=700)
    assert (late.status_code, late.json()["error"]["code"]) == (403, "login_again")
    assert client.post(path, json={"understood": False}, headers=just_logged_in(worker)).status_code == 422
    asked, again = ask(client, worker).json(), ask(client, worker).json()
    assert asked["status"] == "pending"
    # The same day, however often somebody asks.
    assert _when(again) == _when(asked)
    assert client.get(f"{API}/me", headers=worker.headers).json()["deletion_on"] is not None
    # Changing one's mind needs nothing.
    assert client.post(f"{path}/cancel", headers=worker.headers).json()["status"] == "none"
    assert client.get(f"{API}/me", headers=worker.headers).json()["deletion_on"] is None


def test_the_page_says_what_closing_means(client, onboard, connect):
    worker, employer = onboard("worker"), onboard("employer")
    job = connect(worker, employer, salary=5000)
    pay(client, employer, job, 3000)
    shown = client.get(f"{API}/me/deletion", headers=worker.headers).json()
    assert (shown["status"], shown["active_jobs"], shown["money_open"]) == ("none", 1, "7000.00")  # two months of 5000


def test_the_only_administrator_cannot_leave_a_society_alone(client, society_admin):
    assert client.get(f"{API}/me/deletion", headers=society_admin.headers).json()["blocked"] == "last_administrator"
    assert ask(client, society_admin).json()["error"]["code"] == "last_administrator"


# --------------------------------------------------------------------------- closing
def test_a_worker_leaves_and_the_household_keeps_its_records(client, db, onboard, connect, agency):
    worker = onboard("worker", full_name="Lakshmi Devi", general_location="Madhapur", profile_information="Cooks")
    employer, office = onboard("employer"), agency()
    job = connect(worker, employer, salary=5000)
    pay(client, employer, job, 3000)
    on_list(client, office, worker)
    entry = {"kind": "expense", "category": "food", "amount": 50, "entry_date": utcnow().date().isoformat()}
    client.post(f"{API}/worker/money-plan/entries", json={**entry, "client_reference": ref()}, headers=worker.headers)

    assert ask(client, worker).status_code == 200
    assert account_deletion.process_due(db, Supabase().admin) == 0  # seven days to think about it
    supabase = Supabase()
    assert account_deletion.process_due(db, supabase.admin, utcnow() + timedelta(days=8)) == 1
    assert supabase.requests[-1] == ("DELETE", f"/auth/v1/admin/users/{worker.id}", {"should_soft_delete": True})
    db.expire_all()

    profile = db.get(Profile, worker.id)
    assert (profile.full_name, profile.phone, profile.email) == ("Deleted account", None, None)
    assert db.scalar(select(func.count()).select_from(MoneyEntry)) == 0
    assert db.scalars(select(Notification).where(Notification.user_id == worker.id)).all() == []
    # The household keeps what it may need as proof, without the person's details.
    kept = client.get(f"{API}/employments/{job}", headers=employer.headers).json()
    assert kept["status"] == "ended" and kept["worker"]["full_name"] == "Deleted account"
    assert kept["worker"]["phone"] is None and kept["worker"]["general_location"] is None
    money = client.get(f"{API}/employments/{job}/salary", headers=employer.headers).json()
    assert money["transactions"][0]["amount"] == "3000.00"
    assert "other_account_closed" in notification_codes(client, employer)
    listed = client.get(f"{API}/agency/workers", headers=office.headers)
    assert worker.phone not in listed.text and "Lakshmi" not in listed.text
    # The old session is worth nothing any more.
    assert client.get(f"{API}/worker/dashboard", headers=worker.headers).status_code in (401, 403)


@pytest.mark.parametrize("who", ["employer", "agency"])
def test_households_and_agencies_can_leave_too(client, db, onboard, connect, agency, who):
    worker, employer, office = onboard("worker"), onboard("employer", full_name="Ravi Kumar"), agency()
    job = connect(worker, employer, salary=5000)
    on_list(client, office, worker)
    leaving = employer if who == "employer" else office
    close(client, db, leaving)
    assert db.get(Profile, leaving.id).full_name == "Deleted account"
    detail = client.get(f"{API}/employments/{job}", headers=worker.headers).json()
    assert detail["status"] == ("ended" if who == "employer" else "active")
    organisations = client.get(f"{API}/worker/organisations", headers=worker.headers).json()
    assert [o["status"] for o in organisations] == (["active"] if who == "employer" else ["ended"])


def test_without_the_secret_key_the_request_waits_and_the_operator_sees_it(client, db, onboard, capsys):
    worker = onboard("worker")
    ask(client, worker)
    assert account_deletion.process_due(db, None, utcnow() + timedelta(days=8)) == 0
    assert client.get(f"{API}/me/deletion", headers=worker.headers).json()["delayed"] is True
    assert db.get(Profile, worker.id).closed_at is None
    assert cli.main(["list-deletions"]) == 0
    assert "SUPABASE_SECRET_KEY" in capsys.readouterr().out


def test_when_supabase_refuses_the_next_run_finishes_the_work(client, db, onboard):
    worker = onboard("worker")
    ask(client, worker)
    broken, later = Supabase(), utcnow() + timedelta(days=8)
    broken.answer = 500
    assert account_deletion.process_due(db, broken.admin, later) == 0
    assert account_deletion.process_due(db, Supabase().admin, later) == 1
    assert account_deletion.process_due(db, Supabase().admin, later) == 0


@requires_postgres
def test_copies_of_papers_are_removed_from_the_storage(client, db, onboard):
    from tests.test_files import upload

    worker = onboard("worker")
    path = upload(client, db, worker)
    supabase = close(client, db, worker)
    assert supabase.requests[0] == ("DELETE", "/storage/v1/object/worker-files", {"prefixes": [path]})
    assert db.scalar(select(func.count()).select_from(WorkerFile)) == 0


# --------------------------------------------------------------------------- no wages for societies and agencies
WAGE = re.compile(r"salar|wage|amount|earning|paid|payment|money|saving|advance|bonus|overtime|hourly", re.I)
# Words that belong to the organisation's own work and hold no money.
HARMLESS = {"placed", "agency_days_missing"}


def test_no_answer_for_societies_or_agencies_has_a_field_for_wages(application):
    """Looks at every field of every answer, also those that somebody adds later."""
    schema = application.openapi()
    models = schema["components"]["schemas"]
    found = set()

    def look(part, path):
        if isinstance(part, dict):
            if "$ref" in part:
                name = part["$ref"].rsplit("/", 1)[-1]
                if name not in seen:
                    seen.add(name)
                    look(models[name], name)
                return
            for field, inner in part.get("properties", {}).items():
                if WAGE.search(field) and field not in HARMLESS:
                    found.add(f"{path}.{field}")
                look(inner, f"{path}.{field}")
            for key, inner in part.items():
                if key != "properties":
                    look(inner, path)
        elif isinstance(part, list):
            for inner in part:
                look(inner, path)

    checked = 0
    for path, methods in schema["paths"].items():
        if not path.startswith(("/api/v1/society", "/api/v1/agency")):
            continue
        for method in methods.values():
            for status, answer in method["responses"].items():
                if status.startswith("2"):
                    seen: set[str] = set()
                    look(answer, path)
                    checked += 1
    assert checked > 30
    # Each person's own message settings have a switch called "money"; it holds no wages.
    assert found == set(), sorted(found)
