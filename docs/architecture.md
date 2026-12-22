# Architecture

```
 Browser (React)                       FastAPI backend                   Supabase
 ───────────────                       ───────────────                   ────────
 Supabase JS client ── sign up / log in / refresh / log out ───────────▶ Auth
        │  (anon key: public)                                              │
        │                                                                   │ JWKS (public keys)
        │  access token (JWT)                                               ▼
 apiClient ── HTTPS + Authorization: Bearer <JWT> ──▶ verify JWT ◀─── signature, iss, aud, exp
                                                      load profile (role, status)
                                                      require_roles(...)
                                                      services → repositories ──▶ PostgreSQL
                                                                                  (RLS on every table)
```

* The browser uses Supabase **only for authentication**. It never reads or writes
  application tables directly. RLS would block it anyway.
* Every application request goes to FastAPI with the user's access token.
* FastAPI verifies the token itself and loads the user's **role from the
  `profiles` table**. The browser never supplies a role that is trusted.

## Backend layers (`backend/app`)

| Folder | Responsibility | Example |
|---|---|---|
| `api/v1/endpoints/` | HTTP only: parse input, call a service, shape output | `worker.py` |
| `api/deps.py` | Authentication & authorization dependencies | `require_roles(Role.WORKER)` |
| `schemas/` | Pydantic request/response contracts (unknown fields → 422) | `ProfileUpdate` |
| `services/` | Business rules | `onboarding.py` assigns roles |
| `repositories/` | Database queries | `SocietyRepository.member_counts` |
| `models/` | SQLAlchemy tables (mirror `database/migrations`) | `Profile` |
| `core/` | Settings, DB engine, JWT verification, errors, logging | `security.py` |
| `middleware/` | Security headers, uniform error JSON | `error_handlers.py` |
| `cli.py` | Operator commands (create society, invite admin) | |

Errors always look like `{"error": {"code": "role_forbidden", "message": "…"}}`.
The frontend translates by `code` where needed.

## Frontend structure (`frontend/src`)

| Folder | Responsibility |
|---|---|
| `services/` | `supabaseClient` (auth only), `apiClient` (fetch + token + refresh-retry), `api` (typed endpoints), `authService` |
| `contexts/` | `AuthContext` (session + server-provided role), `I18nContext` |
| `components/ui/` | Design system: Button, fields, Card, Alert, EmptyState, StatCard, Badge, Spinner |
| `components/routing/` | Route guards (UX only; the backend is the security boundary) |
| `layouts/` | `AuthLayout`, `DashboardLayout` (sidebar on desktop, bottom bar on phones) |
| `pages/` | Landing, login, register, society-admin registration, verify email, onboarding, status pages |
| `dashboards/` | Worker / employer / society dashboards, profile pages, worker *Work* and *Earnings*, employer *Workers* and *Requests* (lazy-loaded per role) |
| `employment/` | Shared by worker and employer: employment detail page, salary forms, records, monthly views, money breakdown, notifications |
| `documents/` | Printable employment letter and monthly salary statement (no dashboard chrome; print / save as PDF, CSV download) |
| `hooks/` | `useAsync` (load + reload), `useSubmit` (busy + server error for one form action) |
| `i18n/` | English (source of keys) and Hindi dictionaries |
| `utils/` | Zod validation, role paths, env (rejects privileged keys), money and month formatting, idempotency keys |

## Registration & login flow

```
/register → choose Worker | Employer → form ──▶ supabase.auth.signUp (metadata = pre-fill hints only)
        ▼
/verify-email ("check your inbox")  ── user clicks email link ──▶ Supabase confirms email
        ▼                                                         redirects to /verify-email?code=…
AuthContext: session detected → GET /api/v1/me → has_profile = false
        ▼
/onboarding (pre-filled) → POST /api/v1/onboarding {account_type: worker|employer}
        │   backend: token valid? email confirmed in auth.users? no profile yet?
        │            → insert profiles(role) + worker_profiles/employer_profiles (one transaction)
        ▼
/worker/dashboard  or  /employer/dashboard

Society admin:  operator CLI → invitation link /register/society?token=…
  → POST /invitations/validate (shows society, locks email) → signUp with invited email → verify
  → /onboarding → POST /api/v1/onboarding/society-admin {invitation_token}
     backend: token hash matches, unused, unrevoked, unexpired, email matches
              → profile(role=society_admin) + society_members(admin) + mark invitation used (atomic)
```

Why profiles are created by an explicit onboarding call rather than a database
trigger on `auth.users`: a trigger would have to take the role from
`user_metadata`, which the user controls. The explicit call lets the server
decide the role.

## Session handling

* supabase-js stores the session and refreshes the access token automatically;
  a browser refresh restores it (`INITIAL_SESSION`), then `/me` is fetched again.
* If the API answers 401, `apiClient` refreshes once and retries. If it still
  fails, the user is signed out with a "session ended" message.
* The role and account status shown in the UI always come from `/me`.
  localStorage holds only the Supabase session, the display language and a
  pending invitation token, none of which grant permissions.

## Employment (M4)

```
Employer: household details + 8-character connection code (regenerable)
Worker:   POST /worker/households/preview {code}     → household name/society/city only
          POST /worker/connection-requests {code}    → connection_requests (pending)
Employer: POST /employer/connection-requests/{id}/approve
             {work_description, start_date, schedule, payment_day, monthly_salary?, confirm_details: true}
             → employments (active, employer_confirmed_at) [+ salary_arrangements] + notification
          or /reject {response_note}
Worker:   POST /worker/employments/{id}/acknowledge  → worker_acknowledged_at
Either:   POST /employments/{id}/end {end_date, reason}  (records kept; no new money records)
Either:   GET  /employments/{id}/letter               → data for the printable letter
```

* An employment can be opened only by its worker or its employer
  (`get_party_employment`); anyone else gets 404, so ids cannot be probed.
* Changing terms resets the worker's acknowledgement; the start date is locked
  once money has been recorded.
* A worker can work for many households; a household can employ many workers.
  At most one pending request and one active employment per pair (partial unique indexes).

## Salary (M5)

`services/salary_calc.py` holds the pure formulas (unit-tested on their own);
`services/salary.py` loads one employment's ledger and applies the rules.

| Rule | Where enforced |
|---|---|
| due = agreed + adjustments; outstanding = max(due − payments − deductions, 0) | `salary_calc.compute_month` |
| Salary changes apply from a month onward; history kept (append-only) | service + DB trigger |
| No payment above what is still due, no future salary month, payment not before its month | service |
| An advance is deducted at most once per month, never more than remains, never before it was given | service + partial unique index |
| A salary cannot be lowered below what was already paid for a month | service |
| Double submits never record twice | `client_reference` UUID, unique per employment; replay returns the first record |
| Records never edited; corrections by void with reason; voids cannot be undone | DB trigger `private.salary_record_guard` |
| Concurrent writes on one employment are serialised | `SELECT … FOR UPDATE` on the employment row |

Months travel as `YYYY-MM`; "today" uses the business time zone
(`BUSINESS_UTC_OFFSET_MINUTES`, India by default). Amounts are `Decimal` in
Python, `numeric(12,2)` in PostgreSQL and strings in JSON.

Read models: `GET /employments/{id}/salary` (months newest first, records,
advances with recovered/remaining), `GET /worker/earnings?month=` and
`GET /employer/salary-overview?month=` (consolidated across employments),
`GET /employments/{id}/statement?month=` and `.csv`.

Documents are rendered by the frontend from these JSON endpoints and saved with
the browser's *Print → Save as PDF*. Server-side PDF libraries lack fonts for
Devanagari and other Indian scripts; the browser renders every script correctly.

## Extending for M6 and beyond

* **New table:** add a numbered SQL file in `database/` (with RLS, grants and
  policies: new tables start locked), a model in `backend/app/models`, and an
  Alembic revision that runs the SQL (see `migrations/versions/0003_salary.py`);
  `alembic check` must report no drift.
* **New endpoint:** a router under `api/v1/endpoints`, protected with
  `WorkerProfileDep` / `EmployerProfileDep` / `SocietyAdminProfileDep` /
  `EmploymentPartyDep`; rules in `services/`, queries in `repositories/`.
* **New dashboard section:** replace the matching `comingSoon` block; add strings
  to `i18n/en.ts` (TypeScript then requires them in `hi.ts`).
* **Placeholders still waiting:** expenses (M7), hours, leave and attendance (M6),
  assistance requests and volunteers (M8), society worker registration and staff (M9).
