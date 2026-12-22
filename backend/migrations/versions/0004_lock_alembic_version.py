"""Lock down Alembic's own bookkeeping table.

Supabase's default privileges grant API roles (anon, authenticated) some
rights on every new table in `public`, including `alembic_version`, which
Alembic creates itself. RLS does not cover TRUNCATE, so remove every grant
and keep RLS on with no policies: only the backend's database role can see it.

Revision ID: 0004_lock_alembic_version
Revises: 0003_salary
Create Date: 2026-12-21
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0004_lock_alembic_version"
down_revision: str | None = "0003_salary"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# The API roles exist on Supabase; plain PostgreSQL (local tests) may not have them.
LOCK = """
alter table public.alembic_version enable row level security;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on table public.alembic_version from %I', r);
    end if;
  end loop;
end
$$;
"""


def upgrade() -> None:
    op.execute(LOCK)


def downgrade() -> None:
    # Nothing to restore: the removed grants were never needed.
    pass
