# Database (Supabase PostgreSQL)

The schema for M1–M5 lives in five SQL files. They are applied in this order,
either by Alembic (recommended) or by hand in the Supabase SQL Editor.

| Order | File | What it does | Alembic revision |
|---|---|---|---|
| 1 | [migrations/0001_initial_schema.sql](migrations/0001_initial_schema.sql) | M1–M3 tables, keys, constraints, indexes, `updated_at` triggers | `0001_baseline` |
| 2 | [policies/0002_row_level_security.sql](policies/0002_row_level_security.sql) | M1–M3 Row Level Security, privileges, protection triggers | `0001_baseline` |
| 3 | [migrations/0003_employment.sql](migrations/0003_employment.sql) | M4: household fields + connection code, `connection_requests`, `employments`, `notifications` | `0002_employment` |
| 4 | [migrations/0004_salary.sql](migrations/0004_salary.sql) | M5: `salary_arrangements`, `salary_advances`, `salary_transactions`, immutability triggers | `0003_salary` |
| 5 | [policies/0005_employment_salary_rls.sql](policies/0005_employment_salary_rls.sql) | RLS for the six M4/M5 tables (read-only, own rows; nothing for society admins) | `0003_salary` |
| – | *(Alembic only)* | Removes API-role grants from Alembic's own `alembic_version` table | `0004_lock_alembic_version` |

Every file is additive (it creates, never drops) and runs inside a transaction:
if anything fails, nothing changes. The backend test suite applies exactly these
files to a real PostgreSQL database (`TEST_DATABASE_URL=… pytest`).

## Apply: option A, Alembic (recommended)

```bash
cd backend && source .venv/bin/activate    # Windows: .venv\Scripts\activate
alembic upgrade head      # applies only the revisions that are missing
alembic current           # expect: 0004_lock_alembic_version (head)
```

## Apply: option B, by hand in the SQL Editor

1. Supabase dashboard → **SQL Editor** → **New query**.
2. Paste and **Run** each file above, in order (1 → 5). Each should end with
   *Success. No rows returned.*
3. Tell Alembic the schema is already there so it never re-applies it:
   `cd backend && alembic stamp 0003_salary && alembic upgrade head`
   (the final `upgrade` only runs the small `alembic_version` lock-down).

If you previously applied only files 1–2 by hand and stamped `0001_baseline`,
just run `alembic upgrade head`: it applies files 3–5.

## Verify

Run in the SQL Editor (all read-only):

```sql
-- 1. 12 application tables (+ alembic_version), every one with RLS enabled
select tablename, rowsecurity from pg_tables where schemaname = 'public' order by 1;

-- 2. 14 policies; the M4/M5 tables have SELECT policies only
select tablename, policyname, cmd from pg_policies where schemaname = 'public' order by 1, 2;

-- 3. Browser roles: SELECT only (on 11 tables), never on invitations or alembic_version
select table_name, grantee, string_agg(privilege_type, ',') from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon', 'authenticated') group by 1, 2 order by 1;

-- 4. Salary records are protected by triggers (expect 3 *_guard triggers)
select event_object_table, trigger_name from information_schema.triggers
where trigger_name like '%guard%';

-- 5. Migration state
select version_num from public.alembic_version;   -- 0004_lock_alembic_version
```

## Tables

```
auth.users (Supabase)
   │ 1:1, on delete cascade
profiles ──────────────┬─────────────── society_members ─── societies
 role, account_status  ├─ worker_profiles                        │
                       └─ employer_profiles ── society_id (nullable) ┘
                           household_name, household_size, household_address,
                           connection_code (8 chars, unique)
society_invitations: token stored only as SHA-256 hash, single-use, expiring

connection_requests  worker_id → employer_id, status pending/approved/rejected/cancelled
                     (at most one pending request per worker + household)
employments          worker_id, employer_id, work_description, start/end date,
                     schedule, payment_day, status active/ended,
                     employer_confirmed_at, worker_acknowledged_at
                     (at most one active employment per worker + household)
notifications        user_id, code, params (jsonb), link, read_at

salary_arrangements  employment_id, monthly_amount, effective_from (1st of a month)
                     append-only: a new row changes the salary from that month on
salary_advances      employment_id, amount, given_on, status, client_reference,
                     worker_status, voided_at/void_reason
salary_transactions  employment_id, type salary_payment / advance_deduction / bonus /
                     adjustment, amount, period_month, transaction_date,
                     payment_method, advance_id, client_reference,
                     worker_status, voided_at/void_reason
```

Key design decisions:

* **A household is the employer account** (1:1). Household details are columns
  on `employer_profiles`, so there is no second table to keep in sync.
* **Requests and employments are separate tables.** An employment exists only
  after the employer approves and confirms the terms; history is never overwritten.
* **Money is `numeric(12,2)`**, never floating point; amounts are capped at ₹1 crore.
* **Records are immutable.** Triggers (`private.salary_record_guard`) block any
  change to amounts, dates, types or links, block un-voiding, and make salary
  arrangements append-only. Corrections are made by voiding with a reason.
* **Idempotency.** Each money form sends a `client_reference` UUID that is unique
  per employment, so a double-click or a retry cannot record money twice.
* **One deduction per advance per month** (partial unique index), and a deduction
  must point to an advance of the same employment (composite foreign key).
* **Text + CHECK constraints** instead of ENUM types: adding a value is a one-line migration.

## Security model in one paragraph

The browser holds the Supabase publishable key, which is public by design. RLS
plus revoked privileges mean that key cannot change any application data through
Supabase's REST API. Signed-in users can only *read* their own rows: their
profile, requests and employments they are a party to, their notifications, and
salary rows of their own employments (`private.is_employment_party`). Society
administrators get **no** policy on any employment or salary table. All writes go
through the FastAPI backend, which connects as the `postgres` role (bypassing
RLS) and checks authorization on every endpoint.

## Adding tables in later milestones

`0002` changes Supabase's default privileges so **new tables start locked**. For
each new table: enable RLS, add only the grants and policies it needs, add a
numbered SQL file here, and an Alembic revision that runs it (see
`backend/migrations/versions/0003_salary.py`).

## Undo (development projects only)

Alembic can step back M5 and M4 on a **development** database (this deletes
their data): `alembic downgrade 0001_baseline`. The baseline itself is not
reversible from Alembic on purpose. Never run a downgrade against production.
