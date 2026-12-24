"""Rules that hold for EVERY table, including tables added later.

The browser's public Supabase key can reach the database without the backend.
These tests go through all application tables, so a new table without Row Level
Security, or with too many rights, fails here at once.
"""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError

from tests.conftest import TABLES, requires_postgres
from tests.test_agencies import accept, approve, on_list, propose
from tests.test_row_level_security import _query

pytestmark = requires_postgres

# The only columns a signed-in user may change directly, each on their own row.
DIRECT_UPDATES = {
    ("profiles", "full_name"),
    ("profiles", "preferred_language"),
    ("worker_profiles", "general_location"),
    ("worker_profiles", "profile_information"),
    ("employer_profiles", "household_address"),
    ("employer_profiles", "additional_information"),
}
# Never readable from the browser, not even one's own rows.
BACKEND_ONLY = {
    "society_invitations",
    "replacement_requests",
    "account_recovery_requests",
    "audit_logs",
    "rate_limits",
    "message_deliveries",
    "welfare_schemes",
    "welfare_scheme_texts",
    "eligibility_answers",
    "welfare_applications",
    "worker_documents",
    "money_entries",
    "savings_goals",
    "savings_entries",
    "passport_shares",
    "assistance_requests",
    "assistance_recipients",
    "assistance_pledges",
    "assistance_contributions",
    "volunteer_profiles",
    "volunteer_skills",
    "volunteer_areas",
    "paper_help_requests",
    "volunteer_matches",
    "society_buildings",
    "society_households",
    "society_home_workers",
    "worker_checks",
}


def test_row_level_security_is_on_for_every_table(engine):
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                "select relname, relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace "
                "where n.nspname = 'public' and c.relkind = 'r'"
            )
        ).fetchall()
    assert {r.relname for r in rows} >= set(TABLES)
    assert [r.relname for r in rows if not r.relrowsecurity] == []


@pytest.mark.parametrize("table", TABLES)
def test_visitors_without_login_read_nothing(engine, table):
    with pytest.raises(ProgrammingError, match="permission denied"):
        _query(engine, "anon", None, f"select * from public.{table}")


def test_signed_in_users_can_change_only_harmless_columns(engine):
    with engine.connect() as conn:
        writes = conn.execute(
            text(
                "select table_name, privilege_type from information_schema.role_table_grants "
                "where grantee in ('anon', 'authenticated') and table_schema = 'public' and privilege_type <> 'SELECT'"
            )
        ).fetchall()
        columns = conn.execute(
            text(
                "select table_name, column_name from information_schema.role_column_grants "
                "where grantee in ('anon', 'authenticated') and table_schema = 'public' and privilege_type = 'UPDATE'"
            )
        ).fetchall()
    assert writes == []
    assert {(c.table_name, c.column_name) for c in columns} == DIRECT_UPDATES


@pytest.mark.parametrize("table", sorted(BACKEND_ONLY))
def test_backend_only_tables_are_closed(engine, onboard, table):
    with pytest.raises(ProgrammingError, match="permission denied"):
        _query(engine, "authenticated", onboard("worker").id, f"select * from public.{table}")


@pytest.mark.parametrize("column", ["phone", "phone_verified_at"])
def test_browser_cannot_set_its_own_phone_number(engine, onboard, column):
    worker = onboard("worker")
    value = "'+919999999999'" if column == "phone" else "now()"
    with pytest.raises(ProgrammingError, match="permission denied"):
        _query(engine, "authenticated", worker.id, f"update public.profiles set {column} = {value}")


def test_agency_rows_are_visible_only_to_the_people_involved(engine, client, agency, onboard):
    office, other_office = agency(), agency(organisation_name="Other Agency")
    worker, employer, stranger = onboard("worker"), onboard("employer"), onboard("worker")
    placement = propose(client, office, on_list(client, office, worker), employer).json()["id"]
    accept(client, worker, placement)
    approve(client, employer)

    def count(user, table):
        return _query(engine, "authenticated", user.id, f"select count(*) from public.{table}")[0][0]

    for user, expected in [(office, 1), (worker, 1), (employer, 1), (other_office, 0), (stranger, 0)]:
        assert count(user, "placements") == expected
    # The agency's list carries its private notes: the worker reads it through the backend only.
    for user, expected in [(office, 1), (worker, 0), (employer, 0), (other_office, 0)]:
        assert count(user, "organisation_workers") == expected
    assert count(office, "agency_profiles") == count(other_office, "agency_profiles") == 1
    assert count(office, "employments") == count(office, "salary_transactions") == 0
