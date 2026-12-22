# Milestone report: M1 to M5

Status as of 2026-12-21. Checks were run on Windows 11 (Node 22, Python 3.11)
against a local PostgreSQL 16 test server and the project's live Supabase
database (PostgreSQL 17). Commands for macOS are in the README.

**Verification summary**

| Check | Result |
|---|---|
| Backend lint and format (`ruff check .`, `ruff format --check`) | clean |
| Backend tests on SQLite (`pytest`) | 155 passed, 38 skipped (PostgreSQL-only) |
| Backend tests on PostgreSQL 16 with the real SQL files, triggers and RLS | **193 passed** |
| Models ↔ migrations (`alembic check`, local and Supabase) | "No new upgrade operations detected" |
| Alembic upgrade from empty → head, downgrade to baseline, upgrade again (local) | OK |
| Frontend lint / type check | clean / clean |
| Frontend tests (`npm test`) | **80 passed** (9 files) |
| Production build (`npm run build`) | succeeds; no secret or service_role key in the bundle |
| **Supabase: migrations applied** (`alembic upgrade head`) | revisions 0001 → 0004 applied; `alembic_version` = `0004_lock_alembic_version` |
| Supabase: schema verified (read-only queries) | 12 app tables + `alembic_version`, RLS on all 13, 14 policies, 14 triggers, browser roles SELECT-only on 11 tables, nothing on invitations or `alembic_version` |
| Supabase REST API with the publishable key | every read and insert on salary, employment, notification and profile tables refused (`42501`) |
| Live smoke test (uvicorn + Vite against Supabase) | `/health` ok; `/health/ready` database ok, auth configured; 401 without and with a forged token; proxy works; unknown origin gets no CORS header |

**Not verified here:** real accounts on Supabase. The project has no users yet,
and Supabase's built-in mailer only delivers to project team members, so the
email-confirmation step could not be completed from here. All flows are covered
end-to-end against PostgreSQL with real JWT verification
(`tests/test_end_to_end.py`), but the README's *Manual end-to-end check* should
be run once on the real project. The new M4/M5 pages were not visually
checked in a browser; their responsive layout uses the same components and
grid patterns as the M3 pages, which were checked at 360 px and 1280 px.

---

## M1: Project setup

| # | Checkpoint | Result | Key files |
|---|---|---|---|
| M1.1 | GitHub repository | Local git repository with `.gitignore` (secrets excluded). **No remote and no commits yet**: see README / final report for commands | `.gitignore` |
| M1.2 | React + Vite frontend | Done | `frontend/` |
| M1.3 | FastAPI backend | Done | `backend/app/main.py` |
| M1.4 | Supabase database | Done: schema applied with Alembic and verified | `database/`, `backend/migrations/` |
| M1.5 | Connect frontend, backend, database | Done: Vite proxy, typed API client, health/readiness endpoints | `services/apiClient.ts`, `endpoints/health.py` |

Fixes made during the audit: backend `DATABASE_URL` with a plain `postgresql://`
prefix is now switched to psycopg 3 automatically; the frontend accepts
`VITE_SUPABASE_PUBLISHABLE_KEY` (as configured) as well as `VITE_SUPABASE_ANON_KEY`;
an API base without `/api/v1` is normalised; `DEBUG` is honoured; the app name
is BenefitShare; `frontend/.env.example` was added.

## M2: Authentication

| # | Checkpoint | Result | Tests |
|---|---|---|---|
| M2.1 | Worker registration and login | Done (email confirmation) | `auth-pages.test.tsx`, `test_onboarding.py` |
| M2.2 | Employer registration and login | Done | same |
| M2.3 | Society admin registration and login | Invitation-only (CLI or co-admin), hashed single-use tokens | `test_invitations.py` |
| M2.4 | Role-based redirection | Done; role always from `profiles.role` | `guards.test.tsx` |
| M2.5 | Protected routes and logout | Done | `guards.test.tsx`, `AuthContext.test.tsx`, `test_authorization.py` |

## M3: Profiles and dashboards

| # | Checkpoint | Result |
|---|---|---|
| M3.1–3 | Worker, employer, society profiles | Done; employer profile now also has household name and size |
| M3.4 | Worker dashboard | This month's earnings (real data), households, recent records, notifications, alerts |
| M3.5 | Employer dashboard | Working quick actions, this month's salary, connected workers, requests and questioned records, notifications |
| M3.6 | Society dashboard | Counts only, including workers in member households and active work arrangements; per-household active-worker counts; no amounts |

## M4: Employment management

| # | Checkpoint | Delivered | Tests |
|---|---|---|---|
| M4.1 | Add employer/household | Household name, size, address, society; 8-character connection code, copy and regenerate | `test_employer_gets_a_household_code…`, `test_regenerating_the_code…`, `test_household_size_is_validated` |
| M4.2 | Connection request | Worker enters code → preview (name, society, city only) → request with message; cancel while pending | `test_worker_sends_request…`, `test_preview_shows_only_public…`, `test_duplicate_pending_request_is_rejected`, `employment.test.tsx` |
| M4.3 | Approval / rejection | Approve only with explicit confirmation of work terms (optional first salary); decline with note; notifications | `test_approval_requires_explicit_confirmation`, `test_rejection_closes_request…`, `test_employer_cannot_answer_another_employers_request` |
| M4.4 | Multiple employments | Worker ↔ many households, household ↔ many workers, separate terms; one active employment per pair (DB) | `test_worker_can_work_for_several_households…`, `test_database_rejects_second_active_employment…` |
| M4.5 | Employment letters | Printable letter (reference, parties, terms, salary, confirmations); print/save as PDF | `test_confirmation_letter_uses_real_employment_data`, `test_no_letter_without…` |
| M4.6 | View and manage household details | Edit household; edit terms (worker must re-acknowledge; start date locked once money exists); end employment by either party, records kept | `test_employer_updates_terms…`, `test_either_party_can_end_employment…` |

Pages: `/worker/work`, `/worker/work/:id`, `/employer/requests`,
`/employer/workers`, `/employer/workers/:id`, `/documents/employment/:id/letter`.

## M5: Salary management

| # | Checkpoint | Delivered | Tests |
|---|---|---|---|
| M5.1 | Monthly salary per worker | Set from a month onward; full history; cannot go below what was already paid | `test_salary_changes_keep_history`, `test_salary_cannot_start_before_employment` |
| M5.2 | Record payments | Amount, date, month, method, notes; no overpayment, no future month; idempotent | `test_payment_records_all_details…`, `test_overpayment_is_refused`, `test_double_submitted_payment_is_recorded_once` |
| M5.3 | Advances | Record, deduct (once per month, never beyond remaining), waive, void; recovered/remaining shown | `test_an_advance_is_never_deducted_twice…`, `test_advance_cannot_be_over_recovered`, `test_waived_advance_stops_counting` |
| M5.4 | Bonuses | Separate from salary, reason required | `test_bonus_is_separate_from_salary`, `test_bonus_requires_a_reason` |
| M5.5 | Pending salary | due = agreed + adjustments; outstanding = due − paid − deductions, per month and across months | `test_specification_example_outstanding_is_2000`, `test_outstanding_includes_previous_unpaid_months`, `test_salary_calc.py` |
| M5.6 | Consolidated monthly earnings | Worker: all households for any month; employer: all workers | `test_worker_sees_consolidated_earnings_across_households`, `employment.test.tsx` |
| M5.7 | Monthly salary summary | Printable statement + CSV download (UTF-8 with BOM, opens in Excel) | `test_monthly_statement_json_and_csv`, `employment.test.tsx` |

Also: the worker confirms or questions every record (employer is notified);
records are immutable and corrected only by voiding with a reason (enforced by
DB triggers, tested in `test_row_level_security_m4m5.py`).

---

## Decisions worth discussing with the mentor

1. **Household = employer account (1:1).** Household fields live on
   `employer_profiles`. If one person must manage several households later, a
   `households` table can be introduced with a data migration.
2. **Connection by household code** rather than search by name or phone: it
   needs the employer's consent to share and never exposes a directory of homes.
3. **Documents rendered in the browser** (print / save as PDF) instead of server
   PDFs, because server PDF libraries cannot render Hindi correctly without
   bundling fonts. CSV is generated by the server.
4. **SQL files remain the schema source of truth; Alembic runs them.** One
   command (`alembic upgrade head`) for new setups; `alembic stamp` for people
   who apply the SQL by hand.
5. **No Supabase Storage yet:** no M1–M5 feature stores files. Private worker
   documents (M7) will need a private bucket with RLS.

## Ready for M6?

Yes, after the manual end-to-end check on the real Supabase project (README
section 7) and mentor approval. M6 was not started.
