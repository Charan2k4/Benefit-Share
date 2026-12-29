"""Operator, office helper and volunteer accounts.

Applies database/migrations/0014_roles_and_office_helpers.sql.

Revision ID: 0013_roles_and_office_helpers
Revises: 0012_private_file_storage
Create Date: 2026-12-28
"""

from collections.abc import Sequence

from migrations.sql_files import run_sql_file

revision: str = "0013_roles_and_office_helpers"
down_revision: str | None = "0012_private_file_storage"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    run_sql_file("migrations/0014_roles_and_office_helpers.sql")


def downgrade() -> None:
    raise NotImplementedError("Restore a database backup instead: going back would delete records.")
