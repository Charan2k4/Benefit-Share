"""Shared records, consent, SMS and closing an account.

Applies database/migrations/0012_shared_records_and_consent.sql.

Revision ID: 0011_shared_records_and_consent
Revises: 0010_society_management
Create Date: 2026-12-26
"""

from collections.abc import Sequence

from migrations.sql_files import run_sql_file

revision: str = "0011_shared_records_and_consent"
down_revision: str | None = "0010_society_management"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    run_sql_file("migrations/0012_shared_records_and_consent.sql")


def downgrade() -> None:
    raise NotImplementedError("Restore a database backup instead: going back would delete records.")
