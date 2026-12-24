"""Government schemes, money plan and Employment Passport.

Applies database/migrations/0009_schemes_money_plan_passport.sql.
Afterwards run `python -m app.cli load-schemes`.

Revision ID: 0008_schemes_plan_passport
Revises: 0007_attendance_leave
Create Date: 2026-12-24
"""

from collections.abc import Sequence

from migrations.sql_files import run_sql_file

revision: str = "0008_schemes_plan_passport"
down_revision: str | None = "0007_attendance_leave"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    run_sql_file("migrations/0009_schemes_money_plan_passport.sql")


def downgrade() -> None:
    raise NotImplementedError("Restore a database backup instead: going back would delete records.")
