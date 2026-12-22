"""M5 salary management + RLS for M4/M5 tables.

Applies database/migrations/0004_salary.sql and
database/policies/0005_employment_salary_rls.sql.

Revision ID: 0003_salary
Revises: 0002_employment
Create Date: 2026-12-20
"""

from collections.abc import Sequence

from alembic import op

from migrations.sql_files import run_sql_file

revision: str = "0003_salary"
down_revision: str | None = "0002_employment"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    run_sql_file("migrations/0004_salary.sql")
    run_sql_file("policies/0005_employment_salary_rls.sql")


def downgrade() -> None:
    # Development only: deletes all salary data. RLS on M4 tables is removed with them in 0002.
    op.execute(
        "drop table if exists public.salary_transactions, public.salary_advances, "
        "public.salary_arrangements cascade"
    )
    op.execute("drop function if exists private.salary_record_guard() cascade")
    op.execute("drop function if exists private.is_employment_party(uuid) cascade")
