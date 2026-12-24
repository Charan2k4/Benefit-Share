"""Attendance, leave and household holidays.

Applies database/migrations/0008_attendance_leave_holidays.sql.

Revision ID: 0007_attendance_leave
Revises: 0006_links_schedules
Create Date: 2026-12-24
"""

from collections.abc import Sequence

from migrations.sql_files import run_sql_file

revision: str = "0007_attendance_leave"
down_revision: str | None = "0006_links_schedules"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    run_sql_file("migrations/0008_attendance_leave_holidays.sql")


def downgrade() -> None:
    raise NotImplementedError("Restore a database backup instead: going back would delete records.")
