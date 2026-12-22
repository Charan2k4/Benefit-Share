"""M4 employment management: database/migrations/0003_employment.sql.

Adds household fields + connection code to employer_profiles and the
connection_requests, employments and notifications tables.

Revision ID: 0002_employment
Revises: 0001_baseline
Create Date: 2026-12-20
"""

from collections.abc import Sequence

from alembic import op

from migrations.sql_files import run_sql_file

revision: str = "0002_employment"
down_revision: str | None = "0001_baseline"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    run_sql_file("migrations/0003_employment.sql")


def downgrade() -> None:
    # Development only: deletes all employment data.
    op.execute("drop table if exists public.notifications, public.employments, public.connection_requests cascade")
    op.execute(
        "alter table public.employer_profiles drop column if exists household_name, "
        "drop column if exists household_size, drop column if exists connection_code"
    )
