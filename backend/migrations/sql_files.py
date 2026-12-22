"""Helper for Alembic revisions that apply the reviewed SQL files in database/.

The SQL files are the single source of truth for the schema (they are also what
you paste into the Supabase SQL Editor). Each Alembic revision runs one or more
of them, so `alembic upgrade head` and the manual route produce the same schema.
The files' own BEGIN/COMMIT lines are removed: Alembic already runs each
revision inside a transaction, so a failure rolls everything back.
"""

from pathlib import Path

from alembic import op

DATABASE_DIR = Path(__file__).resolve().parents[2] / "database"


def run_sql_file(relative_path: str) -> None:
    sql = (DATABASE_DIR / relative_path).read_text(encoding="utf-8")
    body = "\n".join(line for line in sql.splitlines() if line.strip().lower() not in ("begin;", "commit;"))
    # Executed through the driver directly (simple query protocol), so multi-statement
    # scripts with $$ function bodies run exactly as in the SQL Editor.
    op.get_bind().connection.driver_connection.execute(body)
