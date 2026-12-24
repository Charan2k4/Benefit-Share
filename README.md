# BenefitShare

Work and salary records for domestic workers and the homes they work in.

Workers join with their mobile number, connect with several households, and see their pay, working days, leave,
savings and government schemes in one place, in English or Hindi. Households, housing societies and staffing
agencies each get only what they need to see.

| Part | Technology |
|---|---|
| App | React 19, Vite 6, TypeScript, Tailwind CSS 4. Runs in the browser, installs on a phone, and is packaged for Android and iOS with Capacitor 8 |
| Backend | Python 3.11+, FastAPI, SQLAlchemy 2, Alembic |
| Data and login | Supabase: PostgreSQL 17 and Supabase Auth (SMS code for workers, email for everybody else) |

```
frontend/   the app (src/), the Android and iOS projects (android/, ios/), browser tests (e2e/)
backend/    the API (app/), migrations, tests, the operator's command line (app/cli.py)
database/   the SQL files that make up the database
docs/       guides and reports
```

## Guides

| I want to … | Read |
|---|---|
| run the project on a MacBook | this page |
| understand logins, SMS codes and roles | [docs/authentication.md](docs/authentication.md) |
| update or check the database | [database/README.md](database/README.md) |
| test it, by hand or automatically | [docs/testing-guide.md](docs/testing-guide.md) |
| put it online | [docs/deployment.md](docs/deployment.md) |
| build the Android or iOS app | [docs/mobile-app.md](docs/mobile-app.md) |
| send WhatsApp messages | [docs/whatsapp-setup.md](docs/whatsapp-setup.md) |
| know what is still missing | [docs/remaining-setup.md](docs/remaining-setup.md) |
| see what was built and tested (M1 to M10) | [docs/implementation-report.md](docs/implementation-report.md), [docs/bug-fix-report.md](docs/bug-fix-report.md) |
| understand the code and its security | [docs/architecture.md](docs/architecture.md), [docs/security.md](docs/security.md) |

# Set up on a MacBook

Open the **Terminal** app. Every block below can be copied as it is.

## 1. Install the tools (once)

```bash
# Homebrew, if "brew" is not found: see https://brew.sh
brew install git node@22 python@3.12
echo 'export PATH="$(brew --prefix node@22)/bin:$PATH"' >> ~/.zprofile && source ~/.zprofile
node -v              # v22.13 or newer
python3.12 --version # Python 3.12.x
```

Do not use the Mac's own `python3`. It is version 3.9, and the backend stops with
`ImportError: cannot import name 'UTC' from 'datetime'`.

## 2. Get the project

```bash
git clone https://github.com/Charan2k4/Benefit-Share.git
cd Benefit-Share
```

If you cloned it before, run `git pull` instead and then repeat steps 3 and 4: both parts need new packages.

## 3. Backend

```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
cp -n .env.example .env
open -e .env
```

Fill in `.env` (each line has a comment that says where to find the value) and save it:

* `SUPABASE_URL`: Supabase dashboard > Project Settings > API
* `DATABASE_URL`: the **Connect** button at the top > Session pooler. Write special characters of the password
  URL-encoded: `@` becomes `%40`, `#` becomes `%23`.
* `SUPABASE_JWT_SECRET`: only if the project still uses the legacy JWT secret. Otherwise leave it empty.

Create or update the database. This only adds what is missing and never deletes records. If the project already
contains real data, first make a backup as described in [database/README.md](database/README.md).

```bash
alembic upgrade head
alembic current                     # 0010_society_management (head)
python -m app.cli load-schemes      # "12 schemes are in the app now."
```

Start the backend and leave this window open:

```bash
uvicorn app.main:app --reload
```

<http://127.0.0.1:8000/api/v1/health/ready> must show `"database":"ok"` and `"auth":"configured"`.

## 4. App

In a **second** Terminal window (Command + N):

```bash
cd Benefit-Share/frontend
npm install
cp -n .env.example .env.local
open -e .env.local
```

Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (Supabase dashboard > Project Settings > API Keys >
Publishable key). Leave the rest as it is. Then:

```bash
npm run dev
```

Open <http://localhost:5173>. Use `localhost`, not `127.0.0.1`: login emails lead back to `localhost`.

## 5. Settings in the Supabase dashboard (once)

1. **Authentication > URL Configuration.** Site URL `http://localhost:5173`. Redirect URLs:
   `http://localhost:5173/verify-email` and `http://localhost:5173/reset-password`.
2. **Authentication > Sign In / Providers > Email.** Enabled, *Confirm email* on, minimum password length 8.
3. **Authentication > Sign In / Providers > Phone.** Needed for workers. How to enable it with free test numbers is in
   [docs/authentication.md](docs/authentication.md#test-numbers-for-development).

Supabase's own email service is only for trying things out: it sends to members of your Supabase organisation and only
a few emails per hour. For everybody else, set up your own SMTP server under *Authentication > Emails*.

## 6. Log in for the first time

| Role | How |
|---|---|
| Worker | *I work in homes* > mobile number > SMS code (a test number during development) |
| Household | *Someone works in my home* > *Create an account* > open the link in the email |
| Staffing agency | *I manage a society or a staffing agency* > *Create an account* > fill in the form. The operator approves it. |
| Society administrator | The same way, or by opening an invitation link |

"The operator" is whoever runs the backend. In `backend/`, with the virtual environment active:

```bash
python -m app.cli list-applications
python -m app.cli approve-application --id <id from the list>
```

The person presses *Check again* in the app and can start. `python -m app.cli --help` lists every command.

Sample accounts with work, salaries and leave can be added to a **development** project with
`python -m app.cli seed-demo --confirm` (needs `SUPABASE_SECRET_KEY` in `backend/.env`).

## 7. Every day

```bash
# window 1
cd Benefit-Share/backend && source .venv/bin/activate && uvicorn app.main:app --reload
# window 2
cd Benefit-Share/frontend && npm run dev
```

After a `git pull`: `pip install -r requirements-dev.txt && alembic upgrade head && python -m app.cli load-schemes` in
`backend/`, and `npm install` in `frontend/`.

## If something does not work

| You see | Do this |
|---|---|
| `cannot import name 'UTC' from 'datetime'` | Delete `backend/.venv` and repeat step 3 with `python3.12` |
| `Unable to create process` or `bad interpreter` | A virtual environment cannot be moved or copied. Delete `backend/.venv` and repeat step 3 |
| *Login by SMS is not switched on yet* | The Phone provider is off, see step 5 |
| The email link opens a page that says *log in* | It was opened in a different browser. The email is confirmed, so just log in |
| *BenefitShare cannot be reached right now* | The backend is not running, or `VITE_API_BASE_URL` is wrong |
| `Can't locate revision` | The code is older than the database: `git pull` |
