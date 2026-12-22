"""Row Level Security, tested as Supabase's REST API would run queries.

PostgREST switches to the `anon` or `authenticated` role and sets the JWT
claims for each request. These tests do the same against the real policies
in database/policies, so they prove the browser's anon key cannot be used to
bypass the backend.
"""

import json
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, ProgrammingError

from tests.conftest import requires_postgres

pytestmark = requires_postgres


def _as(engine, role: str, user_id: uuid.UUID | None = None):
    conn = engine.connect()
    trans = conn.begin()
    claims = json.dumps({"sub": str(user_id), "role": role}) if user_id else json.dumps({"role": role})
    conn.execute(text("select set_config('request.jwt.claims', :c, true)"), {"c": claims})
    conn.execute(text(f"set local role {role}"))
    return conn, trans


def _query(engine, role, user_id, sql, params=None):
    conn, trans = _as(engine, role, user_id)
    try:
        return conn.execute(text(sql), params or {}).fetchall()
    finally:
        trans.rollback()
        conn.close()


@pytest.fixture
def two_workers(onboard):
    return onboard("worker", full_name="Worker One"), onboard("worker", full_name="Worker Two")


def test_anon_cannot_read_any_table(engine, two_workers):
    for table in [
        "profiles",
        "worker_profiles",
        "employer_profiles",
        "societies",
        "society_members",
        "society_invitations",
    ]:
        with pytest.raises(ProgrammingError):
            _query(engine, "anon", None, f"select * from public.{table}")


def test_user_reads_only_own_profile(engine, two_workers):
    first, _ = two_workers
    rows = _query(engine, "authenticated", first.id, "select id, full_name from public.profiles")
    assert [(r.id, r.full_name) for r in rows] == [(first.id, "Worker One")]


def test_user_can_update_own_harmless_fields(engine, two_workers):
    first, _ = two_workers
    rows = _query(
        engine,
        "authenticated",
        first.id,
        "update public.profiles set full_name = 'Renamed' where id = :id returning full_name",
        {"id": first.id},
    )
    assert rows[0].full_name == "Renamed"


def test_user_cannot_update_someone_elses_profile(engine, two_workers):
    first, second = two_workers
    rows = _query(
        engine,
        "authenticated",
        first.id,
        "update public.profiles set full_name = 'Hacked' where id = :id returning id",
        {"id": second.id},
    )
    assert rows == []


@pytest.mark.parametrize(
    "column,value", [("role", "society_admin"), ("account_status", "active"), ("email", "x@y.com")]
)
def test_user_cannot_change_role_status_or_email(engine, two_workers, column, value):
    first, _ = two_workers
    with pytest.raises(DBAPIError):
        _query(
            engine,
            "authenticated",
            first.id,
            f"update public.profiles set {column} = :v where id = :id",
            {"v": value, "id": first.id},
        )


def test_user_cannot_insert_profiles_or_self_verify(engine, make_user, two_workers):
    first, _ = two_workers
    newcomer = make_user()
    with pytest.raises(DBAPIError):
        _query(
            engine,
            "authenticated",
            newcomer.id,
            "insert into public.profiles (id, full_name, email, role) values (:id, 'Me', 'me@x.com', 'society_admin')",
            {"id": newcomer.id},
        )
    with pytest.raises(DBAPIError):
        _query(
            engine,
            "authenticated",
            first.id,
            "update public.worker_profiles set verification_status = 'verified' where user_id = :id",
            {"id": first.id},
        )


def test_invitations_are_invisible_to_api_users(engine, society_admin):
    with pytest.raises(ProgrammingError):
        _query(engine, "authenticated", society_admin.id, "select * from public.society_invitations")


def test_society_admin_sees_only_own_society(engine, db, society, society_admin):
    from app.models import Society

    other = Society(society_name="Blue Ridge", address="Hitech City", city="Hyderabad", state="Telangana")
    db.add(other)
    db.commit()
    rows = _query(engine, "authenticated", society_admin.id, "select id from public.societies")
    assert [r.id for r in rows] == [society.id]


def test_society_admin_cannot_read_other_users_profiles(engine, society_admin, two_workers):
    rows = _query(engine, "authenticated", society_admin.id, "select id from public.profiles")
    assert [r.id for r in rows] == [society_admin.id]


def test_employer_cannot_change_society_directly(engine, onboard, society):
    employer = onboard("employer")
    with pytest.raises(DBAPIError):
        _query(
            engine,
            "authenticated",
            employer.id,
            "update public.employer_profiles set society_id = :s where user_id = :id",
            {"s": society.id, "id": employer.id},
        )
