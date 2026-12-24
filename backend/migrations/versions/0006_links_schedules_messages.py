"""Household Code expiry, working times, overtime, message preferences and delivery log.

Applies database/migrations/0007_household_links_schedules_messages.sql.

Revision ID: 0006_links_schedules
Revises: 0005_accounts_agencies
Create Date: 2026-12-24
"""

from collections.abc import Sequence

from migrations.sql_files import run_sql_file

revision: str = "0006_links_schedules"
down_revision: str | None = "0005_accounts_agencies"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    run_sql_file("migrations/0007_household_links_schedules_messages.sql")


def downgrade() -> None:
    raise NotImplementedError("Restore a database backup instead: going back would delete records.")
