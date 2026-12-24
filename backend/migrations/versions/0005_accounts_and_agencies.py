"""Phone accounts, approved organisations, staffing agencies, audit history.

Applies database/migrations/0006_accounts_and_agencies.sql.

Revision ID: 0005_accounts_agencies
Revises: 0004_lock_alembic_version
Create Date: 2026-12-23
"""

from collections.abc import Sequence

from migrations.sql_files import run_sql_file

revision: str = "0005_accounts_agencies"
down_revision: str | None = "0004_lock_alembic_version"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    run_sql_file("migrations/0006_accounts_and_agencies.sql")


def downgrade() -> None:
    raise NotImplementedError("Restore a database backup instead: going back would delete account data.")
