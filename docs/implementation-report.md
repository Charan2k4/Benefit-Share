# Implementation report: M1 to M10

As of 24 December 2026. What the project looked like before is in [project-status-report.md](project-status-report.md), the
corrected problems are in [bug-fix-report.md](bug-fix-report.md), and what still needs your accounts is in
[remaining-setup.md](remaining-setup.md).

## Implemented, tested, or neither

| Area | Implemented | Tested automatically | Tested for real |
|---|---|---|---|
| M1 to M9 in the browser | yes | yes: unit, API, database and browser tests | on this computer only, with a stand-in for Supabase Auth |
| Database changes 0006 to 0011 | yes | yes, on PostgreSQL 16, also as an update of a copy with older records | **not applied to your Supabase project** |
| Login by SMS code | yes | yes, with a fixed test code | **no real SMS was sent** (Phone provider is off) |
| WhatsApp messages | yes | yes, with recorded answers | **no real message was sent** (no Meta account) |
| QR code | yes | yes: made and read again in the browser | not with the camera of a real phone |
| Installable website | yes | yes: files, offline start, nothing personal stored | not on a phone |
| Android app | project, icons, permissions, links | phone functions with stand-ins; build scripts load | **never built** (no Android SDK here) |
| iOS app | project, icons, permissions | same phone functions | **never built** (needs a Mac) |
| Hosting | configuration files | the security rules, in the browser tests | **not deployed** |
| Google Play and App Store | instructions | | **not published** |

## Test results

Run on 24 December 2026 on Windows 11, Node 22.14, Python 3.11, Google Chrome.

| Check | Result |
|---|---|
| Backend tests on PostgreSQL 16, with the real SQL files, triggers and access rules | **741 passed** |
| Backend tests on SQLite | 601 passed, 140 skipped (they need PostgreSQL) |
| `alembic upgrade head` on an empty database, then `alembic check` | no differences between code and database |
| Update from revision 0004 with existing records | every old row and value unchanged |
| Backend lint and format (`ruff`) | clean |
| App: unit and page tests (`npm test`) | **353 passed** in 25 files |
| App: types, lint, production build | clean |
| Browser tests with the real backend, phone size (`npm run test:e2e`) | **20 passed** |
| `npm audit` | 0 known vulnerabilities |

## M1: project setup

**Built:** React, FastAPI and Supabase, connected. For this version: hosting files, separate settings for the phone app, new tests
in a real browser, and packages without known vulnerabilities. The first download is smaller: Hindi and the pages of each role
load only when needed.
**Main files:** `frontend/vite.config.ts`, `frontend/vercel.json`, `render.yaml`, `backend/app/main.py`, `backend/tests/e2e/`.
**Tests:** `test_health.py`, `e2e/install.spec.ts`. **Open:** deployment.

## M2: login and roles

**Built:** workers log in with a mobile number and an SMS code, without an email. Numbers can be changed or, when lost, moved after
a check by the operator. Households use email and password, with password reset. Societies and agencies apply and are approved;
invitations for society administrators still work. Four roles, given only by the backend.
**Files:** `backend/app/services/{onboarding,applications,recovery,contacts,invitations}.py`, `frontend/src/{account,pages}/`.
**Database:** 0006. **Tests:** `test_accounts.py`, `test_onboarding.py`, `test_invitations.py`, `test_token_verification.py`,
`test_authorization.py` (tries **every** address of the API without a login and with every wrong role), `e2e/accounts.spec.ts`.
**Open:** switch on the Phone provider; SMS provider.

## M3: profiles, Home and languages

**Built:** new Home for each role. The worker sees alerts, money, work and households, in this order. Plain sentences instead of
coloured labels, large text and buttons, one main action on each page. The first screen asks for the language; it can be
changed everywhere, is stored in the profile, and further languages need only a new folder of texts.
**Files:** `frontend/src/{dashboards,layouts,components/ui,i18n}/`, `backend/app/services/dashboards.py`.
**Tests:** `dashboards.test.tsx`, `i18n.test.ts`, `test_texts.py` (every message of the backend must have words in both languages),
`e2e/screens.spec.ts` (every page in both languages at 360 pixels). **Open:** a Hindi speaker should read the texts.

## M4: employment

**Built:** Household Code, QR code and WhatsApp link that carry the same code, can expire and be switched off. Request, approval with
terms, working days and times, several households and workers, employment letter, end of work.
**Files:** `backend/app/services/{employment,schedules}.py`, `frontend/src/employment/`, `ConnectPage.tsx`, `QrCode.tsx`, `QrScanner.tsx`.
**Database:** 0003, 0007. **Tests:** `test_employment.py`, `test_schedules.py`, `invite.test.tsx`, `e2e/household.spec.ts`.
**Open:** scan with a real phone.

## M5: salary

**Built:** monthly salary with history, payments, advances, bonuses, adjustments, overtime by the hour, what is still to be paid,
all households together, statement as PDF and spreadsheet. The worker agrees or disagrees with each record.
Still to be paid = salary of the month + adjustments + overtime − payments − advance taken back.
**Files:** `backend/app/services/{salary,salary_calc}.py`, `frontend/src/employment/`, `documents/`.
**Database:** 0004, 0007. **Tests:** `test_salary.py`, `test_salary_calc.py` (known amounts), `money.test.ts`, `e2e/household.spec.ts`.

## M6: attendance and leave

**Built:** start and finish work, days added later, confirmation or objection by the household, corrections with history, late
arrivals compared with the agreed times, leave asked at each household, household holidays, calendar, reminders. Attendance never
changes the salary, and a gate entry is not accepted as proof of work.
**Files:** `backend/app/services/{attendance,leave,workdays,reminders,jobs}.py`, `frontend/src/workdays/`.
**Database:** 0008. **Tests:** `test_attendance.py`, `test_leave.py`, `workdays.test.tsx`, `e2e/household.spec.ts`.

## M7: schemes, money plan, Employment Passport

**Built:** 12 government schemes in both languages with sources and the date of the check, a few questions that lead to "may suit
you", list of papers, applications, money in and out, savings goals, and a passport that the worker shares by a link, with chosen
parts, an end date and a stop button. All private to the worker.
**Files:** `backend/app/services/{schemes,eligibility,scheme_loader,planning,passport}.py`, `backend/app/data/welfare_schemes.json`,
`frontend/src/{help,plan,passport}/`.
**Database:** 0009. **Tests:** `test_schemes.py`, `test_planning.py`, `test_passport.py`, `help.test.tsx`, `plan.test.tsx`,
`passport.test.tsx`, `e2e/help.spec.ts`.
**Open:** two schemes need another look (cooking gas, own home). Schemes of single states are not included; the app links to
myscheme.gov.in.

## M8: help with money, volunteers

**Built:** a worker asks chosen households for help; they promise and give freely; the worker confirms. It is stored apart from the
salary and never deducted. Volunteers for papers are approved by the operator and matched by city, area, kind of help and free places;
names and numbers are shown only after the worker accepts.
**Files:** `backend/app/services/{assistance,paper_help,volunteers,places}.py`, `frontend/src/assistance/`.
**Database:** 0010. **Tests:** `test_assistance.py`, `test_volunteers.py`, `money-help.test.tsx`, `volunteers.test.tsx`,
`e2e/assistance.spec.ts`.

## M9: societies, agencies, messages

**Built:** buildings and homes (home and society must both agree), workers and housekeeping staff, who works in which home (worker first,
then household), identity and police checks without document numbers, report to print or download, history. Staffing agencies with
their list of workers, placements that need the yes of worker and household, leave, replacement. Messages in the app and, if set
up, on WhatsApp. Societies and agencies see no money.
**Files:** `backend/app/services/{society_*,agencies,roster,placements,messaging,message_templates}.py`, `frontend/src/{society,organisations,notifications}/`,
`frontend/src/dashboards/agency/`.
**Database:** 0006, 0007, 0011. **Tests:** `test_society_management.py`, `test_agencies.py`, `test_messages.py`, `society.test.tsx`,
`organisations.test.tsx`, `e2e/society.spec.ts`. **Open:** Meta account for WhatsApp.

## M10: testing, phones, hosting

| Checkpoint | How |
|---|---|
| 1 Dashboards of all users | `dashboards.test.tsx`, `e2e/screens.spec.ts` for all four roles |
| 2 Login and permissions | `test_authorization.py`, `test_database_access.py`, access rule tests, `e2e/accounts.spec.ts` |
| 3 Employment | `test_employment.py`, `e2e/household.spec.ts`, two households with one worker in `test_end_to_end.py` |
| 4 Salary | `test_salary_calc.py`, `test_salary.py` |
| 5 Attendance and leave | `test_attendance.py`, `test_leave.py` |
| 6 Welfare and help | `test_schemes.py`, `test_assistance.py`, `test_volunteers.py`, two browser stories |
| 7 Languages | `i18n.test.ts`, `test_texts.py`, every page in both languages in the browser |
| 8 Bugs and small screens | [bug-fix-report.md](bug-fix-report.md), every page at 360 pixels |

**Also built:** the installable website, the Android and iOS projects, hosting files, sample accounts for development (`seed-demo`),
and these guides. **Files:** `frontend/src/phone/`, `frontend/public/sw.js`, `frontend/android/`, `frontend/ios/`,
`backend/app/services/demo.py`.
