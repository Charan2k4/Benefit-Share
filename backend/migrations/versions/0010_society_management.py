"""Society management: buildings, homes, who works where, checks.

Applies database/migrations/0011_society_management.sql.

Revision ID: 0010_society_management
Revises: 0009_assistance_volunteers
Create Date: 2026-12-24
"""

from collections.abc import Sequence

from migrations.sql_files import run_sql_file

revision: str = "0010_society_management"
down_revision: str | None = "0009_assistance_volunteers"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    run_sql_file("migrations/0011_society_management.sql")


def downgrade() -> None:
    raise NotImplementedError("Restore a database backup instead: going back would delete records.")
