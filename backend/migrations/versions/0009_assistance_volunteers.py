"""Help with money and volunteers for papers.

Applies database/migrations/0010_assistance_volunteers.sql.

Revision ID: 0009_assistance_volunteers
Revises: 0008_schemes_plan_passport
Create Date: 2026-12-24
"""

from collections.abc import Sequence

from migrations.sql_files import run_sql_file

revision: str = "0009_assistance_volunteers"
down_revision: str | None = "0008_schemes_plan_passport"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    run_sql_file("migrations/0010_assistance_volunteers.sql")


def downgrade() -> None:
    raise NotImplementedError("Restore a database backup instead: going back would delete records.")
