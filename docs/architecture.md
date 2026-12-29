# Architecture

```
 Browser, or the app                  FastAPI backend                   Supabase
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

* The browser uses Supabase **for authentication, and for copies of papers** in the private bucket `worker-files`. It never
  reads or writes application tables directly. RLS would block it anyway.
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
| `integrations/` | Calls to other services: WhatsApp, SMS, Supabase admin | `whatsapp.py` |
| `data/` | Government schemes in both languages | `welfare_schemes.json` |
| `cli.py` | Commands for the server: the first operator, schemes, reminders, sample accounts, and everything the operator's pages do | `python -m app.cli --help` |

Errors always look like `{"error": {"code": "role_forbidden", "message": "…"}}`.
The frontend translates by `code` where needed.

## Frontend structure (`frontend/src`)

| Folder | Responsibility |
|---|---|
| `services/` | `supabaseClient`, `apiClient` (requests, token, one retry), `connection` (is the server there, what was loaded last), `paperFiles`, one file of typed functions per area |
| `contexts/` | `AuthContext` (login and role from the server), `I18nContext` |
| `components/ui/` | The building blocks of every page: Button, fields, Card, Section, RowList, StatusText, Alert … |
| `components/routing/`, `layouts/` | Page guards (for convenience; the backend decides), header and menus |
| `pages/`, `account/`, `legal/` | Language choice, first page, login, registration, waiting for approval, login details, privacy, *Your numbers*, closing the account, terms and privacy policy |
| `dashboards/` | Home and profile of worker, household, society and agency |
| `operator/`, `office/` | The BenefitShare team: applications, invitations, accounts, history. Office helpers: their own pages, and the administrator's page about them |
| `employment/`, `documents/` | Household link and QR code, work details, salary, letter and statement |
| `workdays/` | Attendance, leave, holidays, calendar (M6) |
| `help/`, `plan/`, `passport/`, `files/` | Schemes and papers, money plan, Employment Passport, copies of papers (M7) |
| `assistance/` | Help with money, volunteers (M8) |
| `society/`, `organisations/`, `notifications/` | Societies, lists of workers of societies and agencies, messages (M9) |
| `phone/` | What the Android and iOS app and the installed website do differently (M10) |
| `i18n/` | `en/` and `hi/`, one file per area. English is built in; another language is downloaded when chosen |

Adding a language: a folder next to `hi/`, one line in `i18n/languages.ts` and one loader in `i18n/index.ts`. The database already
accepts Telugu, Tamil, Kannada, Marathi and Bengali as a profile language.

## Login and roles

See [authentication.md](authentication.md). In short: Supabase proves the number or email, `GET /me` tells the app which role the
account has, and a new login becomes an account through `POST /onboarding` (worker, household), an invitation (society administrator, office
helper) or an application that the operator approves (agency, volunteer). The app never sends a role that is trusted.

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
Employer: household details + 8-character Household Code (also as QR code and link; it can expire)
Worker:   POST /worker/households/preview {code}     → household name/society/city only
          POST /worker/connection-requests {code}    → connection_requests (pending)
Employer: POST /employer/connection-requests/{id}/approve
             {work_description, start_date, schedule, payment_day, monthly_salary?, confirm_details: true}
             → employments (active, employer_confirmed_at) [+ salary_arrangements] + notification
          or /reject {response_note}
Worker:   POST /worker/employments/{id}/acknowledge  → worker_acknowledged_at
Either:   GET  /employments/{id}/ending?…             → what is still open on that day (nothing is saved)
          POST /employments/{id}/end {end_date, reason, part_month_salary?}  (records kept; what is still due can be paid and recorded)
Other:    POST /employments/{id}/end/confirm          → end_confirmed_at
Either:   GET  /employments/{id}/letter               → the letter as it was created, or a preview
Either:   GET  /employments/{id}/timeline             → every step with date and side
```

* An employment can be opened only by its worker or its employer
  (`get_party_employment`); anyone else gets 404, so ids cannot be probed.
* Changing terms resets the worker's acknowledgement, and the old value stays in `employment_changes`. The start date is
  locked once money has been recorded.
* **Who confirmed what.** `work_records.py` answers this for every job: entered by the worker or the employer, waiting, confirmed
  by both, or disputed. The worker can question a detail (`employment_questions`); working times change only when both agree
  (`schedule_change_requests`).
* A worker can work for many households; a household can employ many workers.
  At most one pending request and one active employment per pair (partial unique indexes).

## Salary (M5)

`services/salary_calc.py` holds the pure formulas (unit-tested on their own);
`services/salary.py` loads one employment's ledger and applies the rules.

| Rule | Where enforced |
|---|---|
| due = agreed + adjustments + overtime; outstanding = max(due − payments − deductions, 0) | `salary_calc.compute_month` |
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

## Attendance and leave (M6)

A worker starts and finishes work; the household confirms or objects. Late arrivals are calculated from the agreed times
(`work_schedules`, valid from a date) and never stored. `services/workdays.py` puts agreed times, leave and holidays together for
calendars and reminders. Nothing here changes a salary.

## Schemes, money plan, passport (M7)

`data/welfare_schemes.json` holds the facts with their sources; `load-schemes` writes them to the database. `eligibility.py` compares
the worker's answers with the conditions and says at most "may suit you". The passport is a random link (only its hash is stored)
that shows the parts the worker chose, until it ends or is stopped.

## Copies of papers

The file goes from the phone straight into the private bucket; `worker_files` and `file_shares` hold the list and the permissions. Storage
rules and the backend check the same permission. Opening goes through the backend first, which writes down who opened what.

## Help (M8)

Promises and money given have their own tables; no salary code reads them. A volunteer sees a request without name and number until
the worker accepts the offer.

## Societies and agencies (M9)

`organisation_workers` is the list of an agency or a society. A person on it is found by confirmed number and must agree. A placement
becomes a normal employment only after the worker and then the household agree. `society_households` connects a home with a society when
both agree; `society_home_workers` says that a worker works in a home, again after both agree. No function for societies or
agencies returns an amount of money.

## Messages and reminders

`notify()` stores a message as code and values; the app adds the words in the user's language. `messaging.py` queues it for WhatsApp and SMS
if the user wants that and the operator switched it on. `jobs.py` creates reminders, sends the queue and closes accounts that are due, either every minute in the server (`BACKGROUND_JOBS`) or by
`python -m app.cli run-jobs`. Running it twice is harmless.

## Adding something

* **Table:** see [database/README.md](../database/README.md).
* **Address of the API:** a router in `api/v1/endpoints` with one of the role dependencies of `api/deps.py`; rules in `services/`.
  `test_authorization.py` finds a new address by itself and fails if it can be opened without a login or with the wrong role.
* **Text:** the English file of the area in `i18n/en/`. TypeScript then asks for the Hindi one. New codes of messages and errors
  without words fail in the backend tests.
