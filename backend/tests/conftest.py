"""Shared test fixtures.

Two database modes:

* Default: a temporary SQLite file built from the SQLAlchemy models. Fast, needs
  nothing installed. A second attached file plays the part of auth.users.
* PostgreSQL: set TEST_DATABASE_URL to an EMPTY local Postgres database you can
  throw away (never Supabase!). The real SQL files in database/migrations and
  database/policies are applied on top of a small Supabase stand-in, so the
  actual migrations, constraints and RLS policies are tested.

Authentication is real: tests sign JWTs with a locally generated ES256 key and
the backend verifies them exactly as it verifies Supabase tokens.
"""

from __future__ import annotations

import itertools
import os
import tempfile
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path

TEST_SUPABASE_URL = "https://test-project.supabase.co"
POSTGRES_URL = os.environ.get("TEST_DATABASE_URL", "")
_sqlite_file = Path(tempfile.gettempdir()) / f"benefitshare_test_{os.getpid()}.sqlite3"
_sqlite_auth_file = _sqlite_file.with_suffix(".auth.sqlite3")

# Settings are read at import time, so configure the environment first.
os.environ.update(
    {
        "ENVIRONMENT": "test",
        "APP_NAME": "BenefitShare API",
        "DEBUG": "false",
        "SUPABASE_URL": TEST_SUPABASE_URL,
        "SUPABASE_JWT_SECRET": "",
        "DATABASE_URL": POSTGRES_URL or f"sqlite:///{_sqlite_file.as_posix()}",
        "FRONTEND_URL": "http://localhost:5173",
        "CORS_ORIGINS": "http://localhost:5173",
    }
)

import jwt  # noqa: E402
import pytest  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import ec  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from pydantic import SecretStr  # noqa: E402
from sqlalchemy import Uuid, bindparam, event, select, text  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.api import deps  # noqa: E402
from app.core.config import Settings, get_settings  # noqa: E402
from app.core.database import get_engine, get_session_factory  # noqa: E402
from app.core.security import TokenVerifier  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models import Base, Notification, Society  # noqa: E402
from tests import frontend_texts  # noqa: E402

# Never read backend/.env: it holds the real project's credentials.
Settings.model_config["env_file"] = None
get_settings.cache_clear()

IS_POSTGRES = bool(POSTGRES_URL)
REPO_ROOT = Path(__file__).resolve().parents[2]
# Children before parents, so rows can be deleted in this order.
TABLES = [table.name for table in reversed(Base.metadata.sorted_tables)]

requires_postgres = pytest.mark.skipif(not IS_POSTGRES, reason="needs TEST_DATABASE_URL (local PostgreSQL)")

# --------------------------------------------------------------------------- keys
SIGNING_KEY = ec.generate_private_key(ec.SECP256R1())
OTHER_KEY = ec.generate_private_key(ec.SECP256R1())  # an attacker's key


def make_token(
    user_id: uuid.UUID,
    email: str | None,
    *,
    expires_in: timedelta = timedelta(hours=1),
    audience: str = "authenticated",
    issuer: str = f"{TEST_SUPABASE_URL}/auth/v1",
    role: str = "authenticated",
    key=None,
    algorithm: str = "ES256",
    extra: dict | None = None,
) -> str:
    now = datetime.now(UTC)
    claims = {
        "sub": str(user_id),
        "email": email,
        "aud": audience,
        "iss": issuer,
        "role": role,
        "iat": int((now - timedelta(seconds=5)).timestamp()),
        "exp": int((now + expires_in).timestamp()),
        "session_id": str(uuid.uuid4()),
        # Deliberately hostile metadata: the backend must ignore it.
        "user_metadata": {"role": "society_admin", "email_verified": True},
        **(extra or {}),
    }
    return jwt.encode(claims, key or SIGNING_KEY, algorithm=algorithm, headers={"kid": "test-key"})


def _test_key_resolver(_token: str, _header: dict):
    return SIGNING_KEY.public_key()


# --------------------------------------------------------------------------- database
def _apply_sql_migrations(engine) -> None:
    sql_dir = REPO_ROOT / "database"
    # File names start with their number, so this is the order in which they are applied.
    numbered = sorted([*sql_dir.glob("migrations/*.sql"), *sql_dir.glob("policies/*.sql")], key=lambda p: p.name)
    files = [Path(__file__).parent / "sql" / "supabase_stub.sql", *numbered]
    with engine.connect() as conn:
        conn.execute(text("drop schema if exists public cascade; create schema public;"))
        conn.execute(text("drop schema if exists private cascade; drop schema if exists auth cascade;"))
        conn.commit()
        raw = conn.connection.driver_connection
        raw.autocommit = True
        for path in files:
            raw.execute(path.read_text(encoding="utf-8"))
        raw.autocommit = False


@pytest.fixture(scope="session")
def engine():
    get_settings.cache_clear()
    eng = get_engine()
    if IS_POSTGRES:
        _apply_sql_migrations(eng)
    else:

        @event.listens_for(eng, "connect")
        def _prepare_sqlite(dbapi_conn, _record):
            dbapi_conn.execute("PRAGMA foreign_keys=ON")
            dbapi_conn.execute(f"ATTACH DATABASE '{_sqlite_auth_file.as_posix()}' AS auth")
            dbapi_conn.execute(
                "CREATE TABLE IF NOT EXISTS auth.users (id CHAR(32) PRIMARY KEY, email TEXT UNIQUE, "
                "email_confirmed_at TEXT, phone TEXT UNIQUE, phone_confirmed_at TEXT)"
            )

        Base.metadata.drop_all(eng)
        Base.metadata.create_all(eng)
    yield eng
    eng.dispose()
    if not IS_POSTGRES:
        _sqlite_file.unlink(missing_ok=True)
        _sqlite_auth_file.unlink(missing_ok=True)


@pytest.fixture(autouse=True)
def clean_database(engine) -> Iterator[None]:
    yield
    with engine.begin() as conn:
        if IS_POSTGRES:
            # Much faster than TRUNCATE. The role switches off triggers, which protect the history tables.
            deletes = "; ".join(f"delete from {table}" for table in ["auth.users", *(f"public.{t}" for t in TABLES)])
            conn.connection.driver_connection.execute(f"set local session_replication_role = replica; {deletes}")
        else:
            for table in [*TABLES, "auth.users"]:
                conn.execute(text(f"delete from {table}"))


@pytest.fixture(autouse=True)
def every_message_has_words(engine, clean_database) -> Iterator[None]:
    """Looks at what the test made the application write, before it is deleted."""
    yield
    with engine.connect() as conn:
        sent = conn.execute(select(Notification.code, Notification.params)).all()
    problems = {frontend_texts.problem("notifications", code, params) for code, params in sent} - {None}
    assert not problems, problems


@pytest.fixture
def db(engine) -> Iterator[Session]:
    session = get_session_factory()()
    try:
        yield session
    finally:
        session.close()


# --------------------------------------------------------------------------- users
@dataclass
class AppUser:
    id: uuid.UUID
    email: str | None
    phone: str | None
    token: str

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}"}


_phone_numbers = itertools.count(9_000_000_001)


def new_phone() -> str:
    """A fresh Indian mobile number, different for every test user."""
    return f"+91{next(_phone_numbers)}"


def save_login(engine, user_id: uuid.UUID, *, email: str | None, phone: str | None, confirmed: bool = True) -> None:
    """What Supabase Auth does: remember a login and whether it was confirmed.
    Like Supabase, numbers are stored without the leading '+'."""
    now = datetime.now(UTC).isoformat() if confirmed else None
    statement = text(
        "insert into auth.users (id, email, email_confirmed_at, phone, phone_confirmed_at) "
        "values (:id, :email, :email_at, :phone, :phone_at) on conflict (id) do update set "
        "email = excluded.email, email_confirmed_at = excluded.email_confirmed_at, "
        "phone = excluded.phone, phone_confirmed_at = excluded.phone_confirmed_at"
    ).bindparams(bindparam("id", type_=Uuid))
    with engine.begin() as conn:
        conn.execute(
            statement,
            {
                "id": user_id,
                "email": email,
                "email_at": now if email else None,
                "phone": phone.lstrip("+") if phone else None,
                "phone_at": now if phone else None,
            },
        )


@pytest.fixture
def make_user(engine) -> Callable[..., AppUser]:
    """Simulates signing in with Supabase: by email link, or with an SMS code (phone=...)."""

    def factory(email: str | None = None, *, phone: str | None = None, confirmed: bool = True) -> AppUser:
        user_id = uuid.uuid4()
        if email is None and phone is None:
            email = f"user-{user_id.hex[:8]}@example.com"
        email = email.lower() if email else None
        save_login(engine, user_id, email=email, phone=phone, confirmed=confirmed)
        return AppUser(id=user_id, email=email, phone=phone, token=make_token(user_id, email))

    return factory


@pytest.fixture
def change_login(engine) -> Callable[..., None]:
    """The user confirmed a new number (SMS code) or email (link) in Supabase Auth."""

    def factory(user: AppUser, *, email: str | None = None, phone: str | None = None) -> None:
        user.email, user.phone = email or user.email, phone or user.phone
        save_login(engine, user.id, email=user.email, phone=user.phone)

    return factory


# --------------------------------------------------------------------------- app
@pytest.fixture(scope="session")
def application(engine):
    app = create_app()
    verifier = TokenVerifier(get_settings(), key_resolver=_test_key_resolver)
    app.dependency_overrides[deps.get_token_verifier] = lambda: verifier
    return app


class CheckedClient(TestClient):
    """A browser that also checks that there are words for every code in an answer."""

    def request(self, *args, **kwargs):
        response = super().request(*args, **kwargs)
        if response.content and response.headers.get("content-type", "").startswith("application/json"):
            problems = frontend_texts.problems_in(response.status_code, response.json())
            assert not problems, problems
        return response


@pytest.fixture
def client(application) -> Iterator[TestClient]:
    with CheckedClient(application, raise_server_exceptions=False) as test_client:
        yield test_client


PROFILE_DEFAULTS = {"full_name": "Test Person", "preferred_language": "en"}


@pytest.fixture
def onboard(client, make_user) -> Callable[..., AppUser]:
    """A worker who signed in with an SMS code, or an employer who confirmed an email."""

    def factory(account_type: str, *, email: str | None = None, login_phone: str | None = None, **overrides):
        if account_type == "worker":
            user = make_user(email, phone=login_phone or new_phone())
        else:
            user = make_user(email)
        body = {**PROFILE_DEFAULTS, "account_type": account_type, **overrides}
        response = client.post("/api/v1/onboarding", json=body, headers=user.headers)
        assert response.status_code == 201, response.text
        return user

    return factory


@pytest.fixture
def society(db) -> Society:
    item = Society(society_name="Green Meadows", address="Plot 12, MG Road", city="Hyderabad", state="Telangana")
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@pytest.fixture
def society_admin(client, make_user, db, society) -> AppUser:
    """A society admin created through the real invitation flow."""
    from app.services.invitations import create_invitation

    user = make_user("admin@greenmeadows.example")
    created = create_invitation(
        db, society_id=society.id, email=user.email, created_by=None, ttl_hours=24, frontend_url="http://x"
    )
    response = client.post(
        "/api/v1/onboarding/society-admin",
        json={**PROFILE_DEFAULTS, "full_name": "Society Admin", "invitation_token": created.token},
        headers=user.headers,
    )
    assert response.status_code == 201, response.text
    return user


@pytest.fixture
def helper(client, make_user, society_admin) -> Callable[..., AppUser]:
    """An office helper: invited, joined, and (unless approve=False) approved with these rights."""

    def factory(*rights: str, approve: bool = True, by: AppUser | None = None, email: str | None = None) -> AppUser:
        admin = by or society_admin
        user = make_user(email)
        wanted = {right: True for right in rights}
        body = {"name": "Office Helper", "email": user.email, "rights": wanted}
        invited = client.post("/api/v1/society/helpers", json=body, headers=admin.headers)
        assert invited.status_code == 201, invited.text
        token = invited.json()["invitation_url"].split("token=")[1]
        joined = client.post(
            "/api/v1/onboarding/society-helper",
            json={**PROFILE_DEFAULTS, "full_name": "Office Helper", "invitation_token": token},
            headers=user.headers,
        )
        assert joined.status_code == 201, joined.text
        if approve:
            answered = client.post(
                f"/api/v1/society/helpers/{invited.json()['helper']['id']}/answer",
                json={"accept": True, "rights": wanted},
                headers=admin.headers,
            )
            assert answered.status_code == 200, answered.text
        return user

    return factory


VOLUNTEER_OFFER = {
    "contact_phone": "98765 43210",
    "city": "Hyderabad",
    "skills": ["ration_card"],
    "times": ["weekday_evening"],
}


@pytest.fixture
def volunteer(client, make_user) -> Callable[..., AppUser]:
    """Somebody who joined only to help with papers. Not approved yet."""

    def factory(**offer) -> AppUser:
        user = make_user()
        body = {"full_name": "Kiran Rao", "accept_terms": True, "offer": {**VOLUNTEER_OFFER, **offer}}
        response = client.post("/api/v1/onboarding/volunteer", json=body, headers=user.headers)
        assert response.status_code == 201, response.text
        return user

    return factory


@pytest.fixture
def operator(make_user, db) -> AppUser:
    """Somebody of the BenefitShare team, made the only way there is: on the server."""
    from app.services import operators

    user = make_user(f"team-{uuid.uuid4().hex[:6]}@benefitshare.example")
    operators.create(db, email=user.email, full_name="Asha Operator")
    return user


@pytest.fixture
def clock(monkeypatch) -> Callable[..., datetime]:
    """Set the time of the application, in local time. Logins keep using the real time."""
    from app.core import dates
    from app.services import schedules

    def set_to(day: date, hour: int = 12, minute: int = 0) -> datetime:
        moment = dates.at_business_time(day, time(hour, minute))

        class Clock(datetime):
            @classmethod
            def now(cls, tz=None):
                return moment.astimezone(tz)

        monkeypatch.setattr(dates, "datetime", Clock)
        monkeypatch.setattr(schedules, "utcnow", lambda: moment.astimezone(UTC))
        return moment

    return set_to


@pytest.fixture
def whatsapp(monkeypatch):
    """Switch WhatsApp on for one test."""

    def switch(mode: str = "live") -> None:
        settings = get_settings()
        monkeypatch.setattr(settings, "whatsapp_mode", mode)
        monkeypatch.setattr(settings, "whatsapp_phone_number_id", "12345")
        for name in ("whatsapp_access_token", "whatsapp_app_secret", "whatsapp_verify_token"):
            monkeypatch.setattr(settings, name, SecretStr(f"test-{name}"))

    return switch


# --------------------------------------------------------------------------- employment helpers (M4/M5)
def this_month():
    from app.core.dates import business_today, month_start

    return month_start(business_today())


def month_param(month) -> str:
    return f"{month.year:04d}-{month.month:02d}"


@pytest.fixture
def connect(client) -> Callable[..., str]:
    """Worker requests a household by code; the employer approves. Returns the employment id."""
    from app.core.dates import add_months

    def factory(worker: AppUser, employer: AppUser, *, start_date=None, salary=None, work="Cooking and cleaning"):
        code = household_code(client, employer)
        response = client.post("/api/v1/worker/connection-requests", json={"code": code}, headers=worker.headers)
        assert response.status_code == 201, response.text
        body = {
            "work_description": work,
            "start_date": (start_date or add_months(this_month(), -1)).isoformat(),
            "confirm_details": True,
        }
        if salary is not None:
            body["monthly_salary"] = salary
        approved = client.post(
            f"/api/v1/employer/connection-requests/{response.json()['id']}/approve", json=body, headers=employer.headers
        )
        assert approved.status_code == 200, approved.text
        return approved.json()["id"]

    return factory


# --------------------------------------------------------------------------- organisations
AGENCY_APPLICATION = {
    "kind": "staffing_agency",
    "applicant_name": "Asha Verma",
    "contact_phone": "040 1234 5678",
    "organisation_name": "Helping Hands Staffing",
    "city": "Hyderabad",
    "service_areas": ["Madhapur", "Gachibowli"],
    "gst_number": "36ABCDE1234F1Z5",
}


@pytest.fixture
def agency(client, make_user, db) -> Callable[..., AppUser]:
    """A staffing agency that applied and was approved by the operator."""
    from app.services import applications

    def factory(**overrides) -> AppUser:
        user = make_user()
        body = {**AGENCY_APPLICATION, **overrides}
        response = client.post("/api/v1/onboarding/application", json=body, headers=user.headers)
        assert response.status_code == 201, response.text
        applications.approve(db, uuid.UUID(response.json()["id"]))
        return user

    return factory


def household_code(client, employer: AppUser) -> str:
    return client.get("/api/v1/employer/profile", headers=employer.headers).json()["employer"]["household_code"]


def notification_codes(client, user: AppUser) -> list[str]:
    items = client.get("/api/v1/notifications?limit=50", headers=user.headers).json()["items"]
    return [item["code"] for item in items]
