# Implementation report: M1 to M10

As of 29 December 2026. The answer to the student's feedback, with the status of every milestone and role, is in
[FINAL_PROJECT_COMPLETION_REPORT.md](FINAL_PROJECT_COMPLETION_REPORT.md). Corrected problems are in [bug-fix-report.md](bug-fix-report.md), and what still needs your
accounts is in [OWNER_MANUAL_COMPLETION_GUIDE.md](OWNER_MANUAL_COMPLETION_GUIDE.md). The state before this work is in [project-status-report.md](project-status-report.md).

## Implemented, tested, or neither

| Area | Implemented | Tested automatically | Tested for real |
|---|---|---|---|
| M1 to M9 in the browser | yes | yes: unit, API, database and browser tests | on this computer only, with a stand-in for Supabase Auth |
| Database changes 0006 to 0011 | yes | yes | **applied** to your Supabase project |
| Database changes 0012, 0013 and 0014 | yes | yes, on a local PostgreSQL | **not applied to your Supabase project** |
| Dashboard of the platform operator, office helpers, volunteers with their own account | yes | yes: API, page and browser tests | on this computer only |
| Login by SMS code, for workers | yes | yes, with a fixed test code | **no real SMS was sent** (Phone provider is off) |
| SMS for news about work and money | yes | yes, with recorded answers | **no real SMS was sent** (no Twilio account) |
| WhatsApp messages | yes | yes, with recorded answers | **no real message was sent** (no Meta account) |
| Private copies of papers | yes | yes, with a local copy of the storage rules and a stand-in for the upload | **not with Supabase Storage** (needs 0013) |
| QR code | yes | yes: made and read again in the browser | not with the camera of a real phone |
| Installable website | yes | yes: files, offline start, nothing personal stored | not on a phone |
| Android app | project, icons, permissions, links, safe login storage | phone functions with stand-ins; build scripts load | **never built** (no Android SDK here) |
| iOS app | project, icons, permissions, safe login storage | same phone functions | **never built** (needs a Mac) |
| Hosting | configuration files | the security rules, in the browser tests | **not deployed** |
| Google Play and App Store | instructions | | **not published** |
| Privacy policy and terms | yes, both languages | that they open and that everybody agrees once | **not checked by a lawyer**; your details are missing |

## Test results

Run on 29 December 2026 on Windows 11, Node 22.14, Python 3.11, Google Chrome.

| Check | Result |
|---|---|
| Backend tests on PostgreSQL, with the real SQL files, triggers and access rules | **855 passed** |
| Backend tests on SQLite | **698 passed**, 157 skipped (they need PostgreSQL) |
| `alembic upgrade head` on an empty database, then `alembic check` | no differences between code and database |
| Backend lint and format (`ruff`) | clean |
| App: unit and page tests (`npm test`) | **462 passed** |
| App: types, lint, production build | clean |
| Browser tests with the real backend, phone size (`npx playwright test --workers=1`) | **25 passed** |
| `npm audit --omit=dev` (the packages that are part of the app) | 0 known vulnerabilities |

## What is new since 26 December

| | |
|---|---|
| **Platform operator** | Own login page and dashboard: agency and volunteer applications, societies and invitations, accounts (search, filter, pause, reactivate), lost numbers, accounts that close, history. The first account is made with `create-operator` on the server. No wages, savings, requests for help or papers |
| **Office helper** | Invited by the administrator of a society, approved after joining, with up to three rights. Own pages below `/office` |
| **Volunteer** | Own registration, application and pages below `/volunteering`. Offering help inside another account still works |
| **Login** | Workers by mobile number, everybody else by email. *Signed in as: …* on every page. A second role is explained instead of refused with one sentence |
| **Societies** | Join only with an invitation. Earlier applications can still be answered |
| **Survey** | Right numbers, first result after five answers, saved after every answer, *Not sure* stays unknown |
| **Stores** | Public page `/delete-account`; privacy policy and terms open without a question; privacy manifest for iOS |

Files: `backend/app/services/{operators,society_helpers}.py`, `backend/app/api/v1/endpoints/{operator,office}.py`, `frontend/src/{operator,office}/`,
`frontend/src/help/{QuestionsPage,FirstResult}.tsx`, `database/migrations/0014_roles_and_office_helpers.sql`.
Tests: `test_operator.py`, `test_office_helpers.py`, `operator.test.tsx`, `office.test.tsx`, `help.test.tsx`, `e2e/operator.spec.ts`.

## What was new on 26 December, for each milestone

### M1: project setup

`npm run dev`, `build` and `test` first check that all packages are installed and otherwise say *run npm install*
(`frontend/scripts/check-install.mjs`). This was the cause of `Failed to resolve import "@capacitor/core"`. The fonts are now part of the
app, so no other website is asked for them.

### M2: login and roles

* Workers join and log in with mobile number and SMS code, everybody else with email and password (changed on 29 December).
* The person says once who they are. Everybody agrees once to the terms and the privacy policy.
* Agencies apply, societies are invited. Without approval there is no access.
* The app never shows or accepts a made-up code. If the Phone provider is off, it says so.

Files: `backend/app/services/{onboarding,applications}.py`, `frontend/src/{account,pages,legal}/`.
Tests: `test_accounts.py`, `test_authorization.py` (tries **every** address of the API without a login and with every wrong
role), `auth-pages.test.tsx`, `e2e/accounts.spec.ts`.

### M3: profiles and Home

* *Needs you today* on every Home: only what waits for this person, the most urgent first, each with a link to the place.
* *Your numbers*: counted from the person's own records, nothing estimated.
* The worker's menu has four entries: Home, Work, Money, Help. New colours and fonts everywhere.

Files: `backend/app/services/{dashboards,numbers}.py`, `frontend/src/dashboards/`.
Tests: `dashboards.test.tsx`, `test_texts.py`, `e2e/screens.spec.ts`.

### M4: employment

* Approving a request has three steps: work and times, salary, a last look.
* Every record says who entered it: *Entered by the worker*, *Entered by the employer*, *Waiting for confirmation*, *Confirmed by both*, *Disputed*.
* A correction keeps the old value. Worker and household see the same history.
* *Something is not right*: the worker names the detail and the right value; the household corrects it or explains.
* The employment letter is stored as it was created. Later changes are announced on the letter and need a new one.
* Ending work in seven steps: last day, salary, payments, advances, open days, letter, check. The other side confirms the last day.
* Earlier work can be written down by the worker. It is always marked as entered by the worker only.

Files: `backend/app/services/{employment_endings,employment_letters,employment_questions,work_records,work_history}.py`,
`frontend/src/{employment,documents}/`. Tests: `test_work_records.py`, `test_employment.py`, `ending.test.tsx`, `e2e/household.spec.ts`.

### M5: salary

* The household sees person and amount once more before a payment is saved.
* A payment counts as **received only after the worker confirmed it**, in every total, in the money plan and on paper.
* The worker can answer *I got a different amount*, *I did not get this money* or *Something else*. The household corrects or answers.

Files: `backend/app/services/{salary,salary_calc}.py`, `frontend/src/employment/`.
Tests: `test_salary.py`, `test_salary_calc.py` (known amounts), `employment.test.tsx`, `e2e/help.spec.ts`.

### M6: attendance, leave, working times

* New working times are a suggestion until the other side agrees. Days before the change keep the old times.
* Leave has a kind (sick, family, personal, other). Only the reason the worker chooses to write is shared.
* A confirmed day can be opened again; both entries stay in the history.

Files: `backend/app/services/{attendance,leave,schedule_changes}.py`, `frontend/src/workdays/`.
Tests: `test_attendance.py`, `test_leave.py`, `test_work_records.py`, `workdays.test.tsx`.

### M7: schemes, money plan, passport, copies of papers

* 13 schemes with sources and the date of the last check. Three are marked *please check*.
* **Copies of papers** in a private place that only the worker can open. The worker can share a single copy with a volunteer they
  accepted or a home they asked for help. This ends when the worker stops it or the help is over. Societies and agencies never see copies.
* The Employment Passport shows only what the worker ticked, first as a preview, then as a link that ends by itself.

Files: `backend/app/services/{files,schemes,planning,passport}.py`, `frontend/src/{files,help,plan,passport}/`.
Tests: `test_files.py`, `test_schemes.py`, `test_planning.py`, `test_passport.py`, `papers.test.tsx`, `passport.test.tsx`, `e2e/help.spec.ts`.

### M8: help with money, volunteers

* A request for help is a draft until the worker saw who will read it and tapped *Share it now*.
* The volunteer sees no name or number before the worker says yes, and no number after everything is done.

Files: `backend/app/services/{assistance,paper_help,volunteers}.py`, `frontend/src/assistance/`.
Tests: `test_assistance.py`, `test_volunteers.py`, `money-help.test.tsx`, `volunteers.test.tsx`, `e2e/assistance.spec.ts`.

### M9: societies, agencies, messages

* Agencies have their own pages for replacements, who works today, and reports. A leave and the search for somebody are one step.
* A stand-in comes only for the days of the leave, after the worker and the household agreed.
* Messages in the app, and if set up on WhatsApp or by SMS. The worker chooses; nothing is sent without that. Every message is stored
  with what really happened: waiting, sent, delivered, failed, or *simulated*.
* Long lists of workers, homes and placements have a search field.
* Societies and agencies see no money, no copies of papers and no plans.

Files: `backend/app/services/{agencies,placements,placement_events,messaging,society_*}.py`,
`backend/app/integrations/{whatsapp,sms}.py`, `frontend/src/{society,organisations,notifications}/`, `frontend/src/dashboards/agency/`.
Tests: `test_agencies.py`, `test_society_management.py`, `test_messages.py`, `organisations.test.tsx`, `society.test.tsx`,
`e2e/agency.spec.ts`, `e2e/society.spec.ts`.

### M10: privacy, phones, hosting

* **Closing an account** with seven days to change one's mind. What is deleted and what is kept is in
  [authentication.md](authentication.md#closing-an-account).
* **Privacy policy and terms** in both languages. Missing details of the operator are marked as missing, not invented.
* **Demo website** with sample people who can look but not change anything. It needs its own Supabase project.
* **Phone app:** the login is kept in the Keystore or Keychain, the back button closes windows first, the app says when there is no
  connection. Nothing that is private is kept for offline use.
* Unfinished forms survive a reload and are marked *not sent yet*.

Files: `backend/app/services/{account_deletion,demo,demo_access}.py`, `frontend/src/{legal,phone}/`, `frontend/android/`, `frontend/ios/`.
Tests: `test_account_closing.py`, `test_demo.py`, `account-pages.test.tsx`, `phone.test.tsx`, `useDraft.test.tsx`, `e2e/install.spec.ts`.

## Built before and kept

Household Code, QR code and WhatsApp link, several households and workers, overtime by the hour, advances, bonuses, statement as PDF and
spreadsheet, calendar, household holidays, reminders, eligibility questions, savings goals, society buildings and homes, identity
checks without document numbers, society report, moving an account to a new number, invitations for society administrators.

## Database

| SQL file | Adds |
|---|---|
| `0012_shared_records_and_consent.sql` | Tables `employment_letters`, `employment_changes`, `employment_questions`, `past_jobs`, `schedule_change_requests`, `record_events`, `worker_files`, `file_shares`, `account_deletion_requests`; columns for consent, SMS, answers to payments, the last day, drafts and stand-ins; access rules for all of them |
| `0013_private_file_storage.sql` | Private bucket `worker-files` (5 MB, pictures and PDF) with three access rules |
| `0014_roles_and_office_helpers.sql` | Roles operator, volunteer and office helper; table `society_helpers`; an index for the history |

After all three: 62 tables, all with row level security. No table is dropped and no record is deleted. How to apply them:
[database/README.md](../database/README.md).

## New packages

| Package | For |
|---|---|
| `@fontsource-variable/inter`, `@fontsource-variable/noto-sans-devanagari` | Fonts for English and Hindi, without another website |
| `@aparajita/capacitor-secure-storage` 8 | Login in the Keystore or Keychain. Version 8, because 9 needs Capacitor 9 |

The backend has no new packages.

## New settings

| File | Names |
|---|---|
| `backend/.env` | `SMS_MODE`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_SENDER`, `DEMO_MODE` |
| `frontend/.env` | `VITE_OPERATOR_NAME`, `VITE_OPERATOR_ADDRESS`, `VITE_GRIEVANCE_NAME`, `VITE_GRIEVANCE_CONTACT`, `VITE_DEMO_MODE` |

All are optional. Without them the app runs, sends no SMS, and marks the operator's details as missing.
