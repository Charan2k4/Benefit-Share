"""Sample accounts for development: complete, valid, and never mixed with real ones."""

import json
import uuid

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import func, select

from app import cli
from app.core.config import Settings, get_settings
from app.core.dates import add_months
from app.core.errors import AppError
from app.integrations.supabase_admin import SupabaseAdmin
from app.models import Employment, Profile
from app.services import demo
from tests.conftest import AppUser, make_token, notification_codes, save_login, this_month

API = "/api/v1"


class FakeProject:
    """Supabase's admin API, writing to the test copy of auth.users."""

    def __init__(self, engine) -> None:
        self.logins: dict[str, uuid.UUID] = {}
        self.deleted: list[str] = []
        self.refuse = ""

        def handler(request: httpx.Request) -> httpx.Response:
            if request.method == "DELETE":
                self.deleted.append(request.url.path.split("/")[-1])
                return httpx.Response(200, json={})
            body = json.loads(request.content)
            contact = body.get("email") or body["phone"]
            if contact == self.refuse:
                return httpx.Response(422, json={"error_code": "phone_exists"})
            user_id = self.logins[contact] = uuid.uuid4()
            save_login(engine, user_id, email=body.get("email"), phone=body.get("phone"))
            return httpx.Response(200, json={"id": str(user_id)})

        settings = get_settings().model_copy(update={"supabase_secret_key": SecretStr("test-secret")})
        self.admin = SupabaseAdmin(settings, httpx.Client(transport=httpx.MockTransport(handler)))

    def sign_in(self, contact: str) -> AppUser:
        user_id = self.logins[contact]
        return AppUser(id=user_id, email=None, phone=None, token=make_token(user_id, None))


@pytest.fixture
def project(engine) -> FakeProject:
    return FakeProject(engine)


def test_the_demo_accounts_are_ready_to_use(client, db, project):
    logins = demo.seed(db, get_settings(), project.admin)
    assert len(logins.password) >= 16

    worker = project.sign_in("919000000001")
    last_month = client.get(f"{API}/worker/dashboard", headers=worker.headers)
    assert last_month.status_code == 200
    assert len(client.get(f"{API}/worker/employments", headers=worker.headers).json()) == 2

    employer = project.sign_in(demo.EMAILS["employer"])
    jobs = client.get(f"{API}/employer/employments", headers=employer.headers).json()
    assert {job["worker"]["full_name"] for job in jobs} == {"Lakshmi Devi (demo)", "Sunita Yadav (demo)"}
    assert "leave_requested" in notification_codes(client, employer)

    society = client.get(f"{API}/society/dashboard", headers=project.sign_in(demo.EMAILS["society"]).headers).json()
    assert society["stats"]["homes"] == 1 and len(society["ending_checks"]) == 1
    agency_user = project.sign_in(demo.EMAILS["agency"])
    agency = client.get(f"{API}/agency/workers", headers=agency_user.headers).json()
    assert [entry["name"] for entry in agency] == ["Sunita Yadav (demo)"]
    requests = client.get(f"{API}/agency/replacement-requests", headers=agency_user.headers).json()
    assert [request["stand_in"] for request in requests] == [True]


def test_the_amounts_of_the_story_fit_together(client, db, project):
    """The same money, seen from both sides and on every page."""
    demo.seed(db, get_settings(), project.admin)
    worker, employer = project.sign_in("919000000001"), project.sign_in(demo.EMAILS["employer"])
    last_month = f"{add_months(this_month(), -1):%Y-%m}"
    mine = client.get(f"{API}/worker/earnings?month={last_month}", headers=worker.headers).json()
    kumar = next(row for row in mine["rows"] if row["summary"]["due"] == "6000.00")["summary"]
    assert (kumar["payments"], kumar["confirmed"], kumar["waiting"]) == ("5000.00", "4000.00", "1000.00")
    assert kumar["outstanding"] == "1000.00"
    theirs = client.get(f"{API}/employer/salary-overview?month={last_month}", headers=employer.headers).json()
    assert kumar in [row["summary"] for row in theirs["rows"]]


# --------------------------------------------------------------------------- the demo website
@pytest.fixture
def demo_site(db, project, monkeypatch):
    monkeypatch.setattr(get_settings(), "demo_mode", True)
    demo.seed(db, get_settings(), project.admin)


def visit(client, role) -> dict[str, str]:
    session = client.post(f"{API}/demo/session", json={"role": role}).json()
    return {"Authorization": f"Bearer {session['access_token']}"}


def test_visitors_look_around_without_a_password_and_change_nothing(client, demo_site):
    people = client.get(f"{API}/demo/people").json()
    assert {person["role"]: person["name"] for person in people} == {
        "worker": "Lakshmi Devi",  # the whole site says that it shows sample data
        "employer": "Ravi Kumar",
        "society_admin": "Anita Shah",
        "staffing_agency": "Asha Verma",
    }
    areas = {"worker": "worker", "employer": "employer", "society_admin": "society", "staffing_agency": "agency"}
    for role, area in areas.items():
        headers = visit(client, role)
        assert client.get(f"{API}/{area}/dashboard", headers=headers).status_code == 200
        change = client.patch(f"{API}/me/profile", json={"full_name": "Somebody Else"}, headers=headers)
        assert (change.status_code, change.json()["error"]["code"]) == (403, "demo_read_only")
    assert (
        client.post(f"{API}/me/deletion", json={"understood": True}, headers=visit(client, "worker")).status_code == 403
    )


def test_the_demo_door_is_closed_everywhere_else(client, demo_site, monkeypatch):
    headers = visit(client, "worker")
    assert client.get(f"{API}/me", headers=headers).status_code == 200
    monkeypatch.setattr(get_settings(), "demo_mode", False)
    assert client.get(f"{API}/demo/people").status_code == 404
    assert client.post(f"{API}/demo/session", json={"role": "worker"}).status_code == 404
    assert client.get(f"{API}/me", headers=headers).status_code == 401


def test_a_production_server_refuses_the_demo_mode():
    with pytest.raises(ValueError, match="DEMO_MODE"):
        Settings(ENVIRONMENT="production", demo_mode=True)


def test_other_accounts_stay_as_they_are(db, onboard, project):
    real = onboard("worker", login_phone="+919000000002", full_name="Real Person")
    with pytest.raises(AppError, match="already there"):
        demo.seed(db, get_settings(), project.admin)
    assert project.logins == {}
    assert db.scalars(select(Profile.id)).all() == [real.id]


def test_nothing_happens_in_production(db, project):
    production = get_settings().model_copy(update={"environment": "production"})
    with pytest.raises(AppError, match="production"):
        demo.seed(db, production, project.admin)
    assert project.logins == {}


def test_a_refused_login_leaves_nothing_behind(db, project):
    project.refuse = "919000000002"
    with pytest.raises(AppError, match="refused to create the login"):
        demo.seed(db, get_settings(), project.admin)
    assert sorted(project.deleted) == sorted(str(user_id) for user_id in project.logins.values())
    assert db.scalar(select(func.count()).select_from(Employment)) == 0


def test_the_command_asks_first(db, capsys):
    assert cli.main(["seed-demo"]) == 2
    assert "--confirm" in capsys.readouterr().err
    assert db.scalar(select(func.count()).select_from(Profile)) == 0
