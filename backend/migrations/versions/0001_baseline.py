"""Baseline (M1-M3): database/migrations/0001 + database/policies/0002.

Two ways to reach this revision:
* Empty database: `alembic upgrade head` applies the SQL below.
* SQL already applied by hand in the Supabase SQL Editor: run
  `alembic stamp 0001_baseline` (or the revision matching the last file you
  applied) so Alembic does not try to create the tables again.

If the tables already exist and you run upgrade by mistake, the first CREATE
TABLE fails and the whole transaction rolls back: nothing is changed.

Revision ID: 0001_baseline
Revises:
Create Date: 2026-12-19
"""

from collections.abc import Sequence

from migrations.sql_files import run_sql_file

revision: str = "0001_baseline"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    run_sql_file("migrations/0001_initial_schema.sql")
    run_sql_file("policies/0002_row_level_security.sql")


def downgrade() -> None:
    # Deliberately not automated: it would delete every user profile.
    # See database/README.md, "Undo (development only)".
    raise NotImplementedError("Refusing to drop the baseline schema automatically.")
