"""Row Level Security and history protection for M4/M5 tables (PostgreSQL only).

Queries run as Supabase's `anon` / `authenticated` roles with JWT claims set,
exactly like PostgREST does for requests made with the browser's key.
"""

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, ProgrammingError

from tests.conftest import month_param, requires_postgres, this_month
from tests.test_row_level_security import _query

pytestmark = requires_postgres

TABLES = [
    "connection_requests",
    "employments",
    "notifications",
    "salary_arrangements",
    "salary_advances",
    "salary_transactions",
]


@pytest.fixture
def world(client, onboard, connect, society_admin):
    """Two employers, one shared worker, one worker per employer, with money records."""
    worker = onboard("worker", full_name="Shared Worker")
    employer_a = onboard("employer", full_name="Employer A")
    employer_b = onboard("employer", full_name="Employer B")
    job_a = connect(worker, employer_a, salary=5000, start_date=this_month())
    job_b = connect(worker, employer_b, salary=3000, start_date=this_month())
    for employer, job in [(employer_a, job_a), (employer_b, job_b)]:
        response = client.post(
            f"/api/v1/employer/employments/{job}/payments",
            json={
                "amount": 1000,
                "payment_date": this_month().isoformat(),
                "period_month": month_param(this_month()),
                "payment_method": "cash",
                "client_reference": str(uuid.uuid4()),
            },
            headers=employer.headers,
        )
        assert response.status_code == 201
        client.post(
            f"/api/v1/employer/employments/{job}/advances",
            json={"amount": 200, "given_on": this_month().isoformat(), "client_reference": str(uuid.uuid4())},
            headers=employer.headers,
        )
    return {
        "worker": worker,
        "a": employer_a,
        "b": employer_b,
        "job_a": uuid.UUID(job_a),
        "job_b": uuid.UUID(job_b),
        "admin": society_admin,
    }


def test_rls_enabled_on_every_new_table(engine, world):
    with engine.connect() as conn:
        rows = conn.execute(
            text("select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename = any(:t)"),
            {"t": TABLES},
        ).fetchall()
    assert {r.tablename: r.rowsecurity for r in rows} == dict.fromkeys(TABLES, True)


@pytest.mark.parametrize("table", TABLES)
def test_anon_cannot_read(engine, world, table):
    with pytest.raises(ProgrammingError):
        _query(engine, "anon", None, f"select * from public.{table}")


def test_worker_reads_own_records_across_all_employers(engine, world):
    worker = world["worker"]
    jobs = _query(engine, "authenticated", worker.id, "select id from public.employments")
    assert {r.id for r in jobs} == {world["job_a"], world["job_b"]}
    txns = _query(engine, "authenticated", worker.id, "select employment_id from public.salary_transactions")
    assert {r.employment_id for r in txns} == {world["job_a"], world["job_b"]}


def test_employer_reads_only_own_employment_and_money(engine, world):
    employer_a = world["a"]
    for table, column in [
        ("employments", "id"),
        ("salary_transactions", "employment_id"),
        ("salary_advances", "employment_id"),
        ("salary_arrangements", "employment_id"),
    ]:
        rows = _query(engine, "authenticated", employer_a.id, f"select {column} as e from public.{table}")
        assert {r.e for r in rows} == {world["job_a"]}, table
    requests = _query(engine, "authenticated", employer_a.id, "select employer_id from public.connection_requests")
    assert {r.employer_id for r in requests} == {employer_a.id}


@pytest.mark.parametrize("table", TABLES)
def test_society_admin_sees_no_employment_or_salary_rows(engine, world, table):
    assert _query(engine, "authenticated", world["admin"].id, f"select * from public.{table}") == []


def test_notifications_are_private(engine, world):
    rows = _query(engine, "authenticated", world["worker"].id, "select user_id from public.notifications")
    assert rows and {r.user_id for r in rows} == {world["worker"].id}


@pytest.mark.parametrize(
    "sql",
    [
        "insert into public.salary_transactions (employment_id, transaction_type, amount, period_month,"
        " transaction_date, payment_method, client_reference) values (:job, 'salary_payment', 1, :m, :m, 'cash',"
        " gen_random_uuid())",
        "update public.salary_transactions set amount = 1 where employment_id = :job",
        "delete from public.salary_transactions where employment_id = :job",
        "update public.employments set status = 'ended' where id = :job",
        "insert into public.connection_requests (worker_id, employer_id) values (:uid, :uid)",
    ],
)
def test_browser_keys_cannot_write_money_or_employment(engine, world, sql):
    worker = world["worker"]
    with pytest.raises(DBAPIError):
        _query(engine, "authenticated", worker.id, sql, {"job": world["job_a"], "m": this_month(), "uid": worker.id})


# --------------------------------------------------------------------------- history protection triggers
def test_recorded_amounts_cannot_be_rewritten_even_by_the_backend(engine, world):
    with engine.begin() as conn, pytest.raises(DBAPIError, match="cannot be changed"):
        conn.execute(text("update public.salary_transactions set amount = 1"))
    with engine.begin() as conn, pytest.raises(DBAPIError, match="append-only"):
        conn.execute(text("update public.salary_arrangements set monthly_amount = 1"))
    with engine.begin() as conn, pytest.raises(DBAPIError, match="cannot be changed"):
        conn.execute(text("update public.salary_advances set amount = 1"))


def test_voided_record_cannot_be_restored(engine, world):
    with engine.begin() as conn:
        conn.execute(text("update public.salary_transactions set voided_at = now(), void_reason = 'test'"))
    with engine.begin() as conn, pytest.raises(DBAPIError, match="cannot be restored"):
        conn.execute(text("update public.salary_transactions set voided_at = null, void_reason = null"))


def test_database_rejects_second_active_employment_for_same_pair(engine, world):
    with engine.begin() as conn, pytest.raises(DBAPIError):
        conn.execute(
            text(
                "insert into public.employments (worker_id, employer_id, work_description, start_date,"
                " employer_confirmed_at) values (:w, :e, 'Duplicate', current_date, now())"
            ),
            {"w": world["worker"].id, "e": world["a"].id},
        )


def test_database_rejects_deduction_of_another_employments_advance(engine, world):
    with engine.connect() as conn:
        advance_b = conn.execute(
            text("select id from public.salary_advances where employment_id = :j"), {"j": world["job_b"]}
        ).scalar_one()
    with engine.begin() as conn, pytest.raises(DBAPIError):
        conn.execute(
            text(
                "insert into public.salary_transactions (employment_id, transaction_type, amount, period_month,"
                " transaction_date, advance_id, client_reference) values (:job, 'advance_deduction', 100, :m, :m,"
                " :adv, gen_random_uuid())"
            ),
            {"job": world["job_a"], "m": this_month(), "adv": advance_b},
        )
