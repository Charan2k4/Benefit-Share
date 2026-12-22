"""Shared test fixtures.

Two database modes:

* Default: an in-memory-style SQLite file built from the SQLAlchemy models.
  Fast, needs nothing installed.
* PostgreSQL: set TEST_DATABASE_URL to an EMPTY local Postgres database you can
  throw away (never Supabase!). The real SQL files in database/migrations and
  database/policies are applied on top of a small Supabase stand-in, so the
  actual migrations, constraints and RLS policies are tested.

Authentication is real: tests sign JWTs with a locally generated ES256 key and
the backend verifies them exactly as it verifies Supabase tokens.
"""

from __future__ import annotations

import os
import tempfile
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

TEST_SUPABASE_URL = "https://test-project.supabase.co"
POSTGRES_URL = os.environ.get("TEST_DATABASE_URL", "")
_sqlite_file = Path(tempfile.gettempdir()) / f"dhr_test_{os.getpid()}.sqlite3"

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
from sqlalchemy import event, text  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.api import deps  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.core.database import get_engine, get_session_factory  # noqa: E402
from app.core.security import TokenVerifier  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models import Base, Society  # noqa: E402

IS_POSTGRES = bool(POSTGRES_URL)
REPO_ROOT = Path(__file__).resolve().parents[2]
TABLES = [
    "salary_transactions",
    "salary_advances",
    "salary_arrangements",
    "notifications",
    "employments",
    "connection_requests",
    "society_invitations",
    "society_members",
    "employer_profiles",
    "worker_profiles",
    "profiles",
    "societies",
]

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
    files = [
        Path(__file__).parent / "sql" / "supabase_stub.sql",
        REPO_ROOT / "database" / "migrations" / "0001_initial_schema.sql",
        REPO_ROOT / "database" / "policies" / "0002_row_level_security.sql",
        REPO_ROOT / "database" / "migrations" / "0003_employment.sql",
        REPO_ROOT / "database" / "migrations" / "0004_salary.sql",
        REPO_ROOT / "database" / "policies" / "0005_employment_salary_rls.sql",
    ]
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
        def _sqlite_foreign_keys(dbapi_conn, _record):
            dbapi_conn.execute("PRAGMA foreign_keys=ON")

        Base.metadata.drop_all(eng)
        Base.metadata.create_all(eng)
    yield eng
    eng.dispose()
    if not IS_POSTGRES and _sqlite_file.exists():
        _sqlite_file.unlink(missing_ok=True)


@pytest.fixture(autouse=True)
def clean_database(engine) -> Iterator[None]:
    yield
    with engine.begin() as conn:
        if IS_POSTGRES:
            conn.execute(text(f"truncate {', '.join('public.' + t for t in TABLES)}, auth.users cascade"))
        else:
            for table in TABLES:
                conn.execute(text(f"delete from {table}"))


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
    email: str
    token: str

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}"}


_confirmed_emails: dict[uuid.UUID, bool] = {}


@pytest.fixture
def make_user(engine) -> Callable[..., AppUser]:
    """Simulates a Supabase sign-up: a row in auth.users plus a signed token."""

    def factory(email: str | None = None, *, confirmed: bool = True) -> AppUser:
        user_id = uuid.uuid4()
        email = (email or f"user-{user_id.hex[:8]}@example.com").lower()
        _confirmed_emails[user_id] = confirmed
        if IS_POSTGRES:
            with engine.begin() as conn:
                conn.execute(
                    text("insert into auth.users (id, email, email_confirmed_at) values (:id, :email, :confirmed)"),
                    {"id": user_id, "email": email, "confirmed": datetime.now(UTC) if confirmed else None},
                )
        return AppUser(id=user_id, email=email, token=make_token(user_id, email))

    return factory


# --------------------------------------------------------------------------- app
@pytest.fixture
def client(engine) -> Iterator[TestClient]:
    app = create_app()
    verifier = TokenVerifier(get_settings(), key_resolver=_test_key_resolver)
    app.dependency_overrides[deps.get_token_verifier] = lambda: verifier
    if not IS_POSTGRES:
        # SQLite has no auth.users table; answer from the simulated sign-ups.
        def fake_email_confirmed(user: deps.CurrentUser) -> bool:
            return _confirmed_emails.get(user.user_id, False)

        app.dependency_overrides[deps.get_email_confirmed] = fake_email_confirmed
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield test_client


PROFILE_DEFAULTS = {"full_name": "Test Person", "phone": "+919876543210", "preferred_language": "en"}


@pytest.fixture
def onboard(client, make_user) -> Callable[..., AppUser]:
    """Create a fully onboarded worker or employer."""

    def factory(account_type: str, **overrides) -> AppUser:
        user = make_user(overrides.pop("email", None))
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
        code = client.get("/api/v1/employer/profile", headers=employer.headers).json()["employer"]["connection_code"]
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
