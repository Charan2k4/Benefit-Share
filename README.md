# BenefitShare: Distributed HR & Portable Employment Benefits

A web application for part-time domestic workers who work across several
households, the employers (households) they work for, and residential society
administrators.

**Implemented: M1 Project setup · M2 Authentication · M3 Profiles & dashboards ·
M4 Employment management · M5 Salary management.** Attendance and leave (M6),
welfare (M7) and later milestones are not built yet; the dashboards mark their
places as "Coming soon".

| Part | Technology |
|---|---|
| Frontend | React 19, Vite 6, TypeScript, Tailwind CSS 4, React Router 7, React Hook Form, Zod, Lucide |
| Backend | Python 3.11+, FastAPI, Pydantic 2, SQLAlchemy 2.0, Alembic, psycopg 3 |
| Data & auth | Supabase PostgreSQL 17, Supabase Auth (email + password, email confirmation) |
| Tests | Pytest (SQLite and PostgreSQL), Vitest, React Testing Library |

```
Benefit Share Project/
├── frontend/          React app (talks only to Supabase Auth and our API)
├── backend/           FastAPI: token verification, roles, all business rules
│   ├── app/           api/ core/ models/ schemas/ services/ repositories/ middleware/
│   ├── migrations/    Alembic revisions (they run the SQL files in database/)
│   └── tests/         Pytest suite
├── database/
│   ├── migrations/    0001_initial_schema.sql, 0003_employment.sql, 0004_salary.sql
│   ├── policies/      0002_row_level_security.sql, 0005_employment_salary_rls.sql
│   └── README.md      How to apply and verify the SQL
└── docs/              architecture, security, milestone report
```

## What each role can do

| Worker | Employer (household) | Society administrator |
|---|---|---|
| Register, verify email, profile, Hindi/English | Register, verify email, household details (name, size, address, society) | Invitation-only registration |
| Send a connection request using the household's 8-character code | Share the household code, approve (confirming work terms) or decline requests | Society profile, invite co-administrators |
| See every household they work for; confirm work details | Manage several workers; edit terms; end employment | Counts only: registered workers, workers in member households, active work arrangements |
| Earnings for any month, across all households | Set salary (with history), record payments, advances, deductions, bonuses, adjustments; cancel (void) wrong records | **Never** sees salaries, payments, advances or private worker documents |
| Confirm or question each salary record | See questioned records, consolidated monthly salary | |
| Employment letter and monthly salary statement (print / save as PDF, CSV) | Same documents | |

Salary formulas (also shown in the app):

* **Salary due** = agreed monthly salary + adjustments
* **Outstanding** = salary due − payments − advance deductions (never below zero)
* Bonuses and advances given are shown separately and never reduce what is due.
* A payment can never exceed what is still due for that month (extra money is a bonus).
* Records are never edited or deleted: a wrong record is *cancelled* with a reason and stays visible.

## 1. Prerequisites (macOS)

| Tool | Version | Install / check |
|---|---|---|
| Homebrew | any | <https://brew.sh> |
| Node.js | 20.19+ or 22.x | `brew install node@22` · `node -v` |
| Python | 3.11+ | `brew install python@3.12` · `python3 --version` |
| Git | any | `git --version` (installs the Xcode command line tools if missing) |
| Supabase project | free tier is fine | <https://supabase.com> |

## 2. Configure Supabase (one time)

1. **Create a project** at supabase.com. Save the database password somewhere safe.
2. **Authentication settings** (*Authentication* section of the dashboard):
   * *Sign In / Providers → Email*: provider **enabled**, **Confirm email ON**, minimum password length **8**.
   * *URL Configuration*: **Site URL** `http://localhost:5173`; add
     `http://localhost:5173/verify-email` to **Redirect URLs**.
   * *Emails / SMTP*: Supabase's built-in email service only delivers to
     addresses of your project's team members and is rate limited. To register
     other people, set up **custom SMTP** (e.g. Resend, Brevo, SendGrid). For a
     quick test, invite your test email addresses to the Supabase organisation.
3. **Collect the values** for the `.env` files:
   * *Project Settings → API*: **Project URL** and the **publishable** (or legacy anon) key.
   * *Connect* button (top bar) → **Session pooler** connection string.
   * *Project Settings → JWT Keys*: only projects still on the **legacy JWT
     secret** (HS256) need to copy it. Projects on the newer asymmetric signing keys leave it empty.

> The `service_role` / secret key is **not needed** and must never be placed in
> any frontend file. The frontend refuses to start with one.

## 3. Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
```

Edit `backend/.env` (see the comments in `.env.example`):

```ini
SUPABASE_URL=https://<your-ref>.supabase.co
SUPABASE_JWT_SECRET=                       # only for legacy HS256 projects
DATABASE_URL=postgresql+psycopg://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
```

URL-encode special characters in the password (`@` → `%40`, `#` → `%23`). A
plain `postgresql://` prefix also works: it is switched to the psycopg 3 driver automatically.

**Create the database schema** (tables, constraints, triggers, Row Level Security):

```bash
alembic upgrade head        # safe to run again: it only applies what is missing
```

> Already ran the SQL files by hand in the Supabase SQL editor? Then record that
> instead of re-running them: `alembic stamp head`. See [database/README.md](database/README.md).

Start the API:

```bash
uvicorn app.main:app --reload          # http://127.0.0.1:8000
```

Check it: <http://127.0.0.1:8000/api/v1/health> → `{"status":"ok",...}` and
<http://127.0.0.1:8000/api/v1/health/ready> → `"database":"ok","auth":"configured"`.
Interactive API docs (development only): <http://127.0.0.1:8000/docs>.

## 4. Frontend

In a second terminal:

```bash
cd frontend
npm install
cp .env.example .env.local
```

Edit `frontend/.env.local`:

```ini
VITE_SUPABASE_URL=https://<your-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable key>   # VITE_SUPABASE_ANON_KEY also works
VITE_API_BASE_URL=/api/v1                         # recommended: uses the dev proxy
```

```bash
npm run dev                    # http://localhost:5173 (proxies /api to the backend)
```

The login page footer shows **"Service online"** when the frontend can reach the backend.

## 5. Create the first society administrator

Society admins cannot sign up publicly. A platform operator (anyone holding the
backend's `DATABASE_URL`) creates the society and a single-use invitation:

```bash
cd backend && source .venv/bin/activate
python -m app.cli create-society --name "Green Meadows" --address "Plot 12, MG Road" --city Hyderabad --state Telangana
python -m app.cli invite-admin --society-id <id printed above> --email admin@example.com
```

The command prints a link like `http://localhost:5173/register/society?token=…`
**once**. Send it privately. It expires after 72 hours (`INVITATION_TTL_HOURS`),
works once, and only for that email. A signed-in society admin can invite
co-admins for their own society from *Society → Invite a co-administrator*.

## 6. Quality checks

```bash
# Backend (from backend/, virtualenv active)
ruff check .
pytest                          # SQLite: 155 pass, 38 PostgreSQL-only tests skipped
# Full suite against a disposable LOCAL Postgres (never against Supabase):
#   brew install postgresql@16 && brew services start postgresql@16
#   createdb dhr_test
#   TEST_DATABASE_URL=postgresql+psycopg://$(whoami)@localhost:5432/dhr_test pytest   → 193 pass
alembic check                   # models and migrations agree

# Frontend (from frontend/)
npm run lint
npm run typecheck
npm test                        # 80 tests
npm run build
```

## 7. Manual end-to-end check

Use three browser profiles (or one normal and two private windows), one per role.

**M2–M3: accounts and dashboards**

1. **Worker:** */register → I am a worker →* fill in → open the email link →
   *Finish setting up → Continue* → `/worker/dashboard`.
2. Edit the profile, switch to हिन्दी, refresh: still logged in, changes kept, UI in Hindi.
3. As the worker, type `/employer/dashboard` in the address bar → *"This page is not for your account"*.
4. **Employer:** register → *Household* page → add household name and size, pick the society → save. Note the **household code** shown at the top.
5. **Society admin:** open the invitation link from section 5 → register with the invited email → `/society/dashboard` shows the household.

**M4: employment**

6. Worker → *Work* → type the household code → *Check code* → the household's name appears → *Send request*.
7. Employer → *Requests* → *Approve* → fill in the work, start date (e.g. the 1st of last month), salary 12000 → tick the confirmation → *Approve*.
8. Worker → *Work* → open the household → *The details are correct*. Employer's worker page now says the worker confirmed.
9. Open *Employment letter* → *Print or save as PDF*.
10. Repeat 6–8 with a second employer account: the worker now sees two households.

**M5: salary**

11. Employer → *Workers* → the worker → *Add a record*:
    * *Payment* 7000 for last month (cash) → saved; *Outstanding* for that month shows ₹5,000.
    * Try a payment of 6000 for the same month → refused ("more than the salary still due").
    * *Advance* 3000 (dated today) → in *Advances*, *Deduct from salary* 1000 for **this** month
      (an advance can only be deducted from the month it was given or later) → this month's
      outstanding becomes ₹11,000 and the advance shows ₹2,000 left to recover.
    * *Bonus* 500 (Diwali) → shown separately; outstanding unchanged.
    * *Adjustment* −400 (unpaid leave) for last month → last month's salary due becomes ₹11,600 and outstanding ₹4,600.
    * *Cancel record* on the bonus with a reason → it stays listed, crossed out.
12. Worker → household page → each record has *Correct* / *Not correct*. Mark one *Not correct* with a note → the employer dashboard shows the questioned record.
13. Worker → *Earnings* → choose last month: totals across both households and one row each.
14. Either party → household page → *Salary statement* → pick last month → *Open statement* → *Download CSV* and *Print or save as PDF*.
15. Society admin dashboard → counts only, no amounts anywhere.
16. Employer → *End this work* → the worker sees it as ended; no new records can be added; history remains.
17. Resize to phone width: the sidebar becomes a bottom navigation bar.

## More documentation

* [docs/architecture.md](docs/architecture.md): how the pieces fit, request flow, M4/M5 design
* [docs/security.md](docs/security.md): registration, roles, authorization, RLS, known limits
* [docs/milestone-report.md](docs/milestone-report.md): checkpoint-by-checkpoint report with test evidence
* [database/README.md](database/README.md): applying and verifying the SQL
