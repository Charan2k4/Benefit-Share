"""Private storage bucket for copies of papers.

Applies database/migrations/0013_private_file_storage.sql.

Revision ID: 0012_private_file_storage
Revises: 0011_shared_records_and_consent
Create Date: 2026-12-26
"""

from collections.abc import Sequence

from migrations.sql_files import run_sql_file

revision: str = "0012_private_file_storage"
down_revision: str | None = "0011_shared_records_and_consent"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    run_sql_file("migrations/0013_private_file_storage.sql")


def downgrade() -> None:
    raise NotImplementedError("Restore a database backup instead: going back would delete records.")
