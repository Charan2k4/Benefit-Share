# Final project completion report

BenefitShare, 29 December 2026. This report covers the student's feedback, the dashboard of the platform operator, and the state of milestones M1 to M10.

**In one paragraph.** All coding that was asked for is written and tested on one computer. Nothing was deployed, no migration was applied to the live
database, and no SMS, email or WhatsApp message was sent. The Android and iOS apps were never built. What is left needs the owner's accounts:
[OWNER_MANUAL_COMPLETION_GUIDE.md](OWNER_MANUAL_COMPLETION_GUIDE.md).

"Manual" in the tables is what the owner still has to do before this works for real people. Paths begin at `backend/app/` or `frontend/src/` unless they say otherwise.

# 1. The student's feedback

| # | Original problem | Root cause | Files | Fix | Verified by | Manual |
|---|---|---|---|---|---|---|
| A1 | Nobody could see who approves an application, or where | Approval existed only as commands on the server | `services/operators.py`, `endpoints/operator.py`, `operator/` | See B | See B | Guide 5 |
| A2 | *Your account is already set up* did not help | One sentence for every case | `services/onboarding.py`, `components/RoleNotice.tsx`, `components/routing/guards.tsx` | Names the role of this login, why there is only one, and how to get another account. Never shown to somebody who is not logged in | `guards.test.tsx`, `auth-pages.test.tsx`, `test_onboarding.py` | |
| A3 | The role was not visible | It was nowhere on the page | `components/SignedInAs.tsx`, `layouts/DashboardLayout.tsx` | *Signed in as: …* on every page, from the server's answer | `guards.test.tsx`, `e2e/operator.spec.ts` | |
| A4 | A society could apply like an agency | One form for both | `services/{applications,invitations}.py`, `pages/{RegisterPage,RegisterInvitedPage}.tsx` | Invitation only. Tokens of 256 bits, only the hash is stored, one email, one use, 72 hours, can be taken back. Four clear messages for links that do not work | `test_invitations.py`, `test_operator.py`, `e2e/accounts.spec.ts` | 4, 5 |
| A5 | No role for people who help in a society's office | It did not exist | `services/society_helpers.py`, `endpoints/office.py`, `office/`, migration 0014 | Invited, joined, waiting, approved with up to three rights, ended. All of it in the history | `test_office_helpers.py`, `office.test.tsx`, `e2e/operator.spec.ts` | 1.3 |
| A6 | Agencies and volunteers did not see their state | Only one general page | `pages/onboarding/Application.tsx`, `assistance/VolunteerPage.tsx` | *Your application is waiting for review*, *not approved* with the reason and the form again, *approved*, *stopped* | `test_operator.py`, `auth-pages.test.tsx`, `volunteers.test.tsx` | 5 |
| A7 | No safe way to repair a wrong role | A role can never change, on purpose | `services/operators.py` (`reset_setup`) | An account **without any record** can start again: reason needed, kept in the history. Every other account stays as it is | `test_operator.py` | |
| B | No dashboard for the platform operator | It did not exist | `services/operators.py`, `schemas/operator.py`, `endpoints/operator.py`, `operator/` (9 pages) | Numbers, agency and volunteer applications, societies and invitations, accounts with search and filters, pause and reactivate, lost numbers, accounts that close, history. The first operator is made with a command on the server | `test_operator.py` (19 tests), `test_authorization.py`, `operator.test.tsx`, `e2e/operator.spec.ts` | 5 |
| C1 | Employers were sent to the login for workers | One page with two tabs | `pages/LoginPage.tsx`, `utils/roles.ts`, `utils/remember.ts` | The answer on the first page decides: workers by mobile number, everybody else by email | `auth-pages.test.tsx`, `e2e/accounts.spec.ts` | 1.5, 1.6 |
| C2 | The page for the SMS code did not say what to do when no code comes | Too little text | `account/PhoneCodeForm.tsx` | Says that a code was sent, when a new one is possible, and what to do after several wrong codes. If sending fails it says so | `auth-pages.test.tsx` | 2 |
| C3 | The text about lost numbers promised a check without saying which | | `pages/AccountHelpPages.tsx`, `operator/LostNumbersPage.tsx` | Describes the real check: the team calls, asks about homes and work, and may ask a home. The operator has to confirm it | `auth-pages.test.tsx`, `operator.test.tsx` | |
| C4 | A new employer did not know what to do first | One button without steps | `dashboards/employer/EmployerDashboard.tsx` | Three steps with the Household Code | `dashboards.test.tsx` | |
| D1 | Questions with the same number | The place was a number in a list that changes with the answers | `help/{QuestionsPage.tsx,questions.ts}` | The place is the name of the question; numbers are counted from the questions shown | `help.test.tsx` | |
| D2 | *Save and see the schemes* came too early and unexplained | The button was always there | `help/{QuestionsPage,FirstResult}.tsx` | First result after five answers, with the number of answers it is based on, then continue or stop | `help.test.tsx`, `e2e/help.spec.ts` | |
| D3 | *Not sure* | The result did not name the open condition | `services/{schemes,eligibility}.py`, `help/SchemesPage.tsx` | *Not sure / Skip this one* stays unknown. The scheme moves to *One more thing to check* | `test_schemes.py`, `help.test.tsx` | |
| D4 | *Whole family* was unclear | | `i18n/{en,hi}/schemes.ts` | *Everyone who lives in your home and earns*, why it is asked, and that it can be skipped | `help.test.tsx` | Hindi check, 10.2 |
| D5 | Answers were lost; the way back was unclear | Saved only at the end | `help/QuestionsPage.tsx` | Saved after every answer, continues after a reload, *Back* keeps the answers | `help.test.tsx` | |
| E | Too much in *Help*, pages without a way back | | `contexts/NavContext.ts`, `dashboards/PageStates.tsx`, `help/` | Home, Work, Money, Help; in Help four choices. Every page outside the menu has *Back* | `dashboards.test.tsx`, `e2e/screens.spec.ts` | |
| F | Employers must see only their own work | Was already right in the code | `dashboards/employer/` | Tests with two employers for reading, writing, documents and messages | `test_authorization.py`, `test_employment.py`, `test_salary.py` | |
| G | The society's Home did not show helpers and checks that end | | `services/societies.py`, `dashboards/society/SocietyDashboard.tsx` | Homes, workers, office helpers, who waits, checks that end soon, what the society can and cannot see, history | `test_society_management.py`, `dashboards.test.tsx` | |
| H | Agency pages | Were complete since 26 December | `dashboards/agency/` | One line of explanation on every page. Placements, replacements, workers and reports are separate | `test_agencies.py`, `e2e/agency.spec.ts` | |
| I | Words on the first page | | `i18n/{en,hi}/auth.ts`, `components/WhoAreYou.tsx` | The student's sentences, and that BenefitShare is not a government service | `auth-pages.test.tsx` | |
| J | Boxes everywhere, large empty areas, pages without explanation | | `components/ui/`, `help/`, all main pages | Rows with thin lines instead of boxes, smaller question, a quieter language choice, title and one line on every page. The five agreed colours; no gradients | pictures from `e2e/screens.spec.ts` in English and Hindi | |

More detail, and faults that were found on the way: [bug-fix-report.md](bug-fix-report.md).

# 2. Milestones

| | Status | What is still open |
|---|---|---|
| M1 Setup | Complete | |
| M2 Login and roles | Pending manual configuration | Phone provider, email service, first operator |
| M3 Profiles and Home | Complete | |
| M4 Employment | Complete | |
| M5 Salary | Complete | |
| M6 Attendance and leave | Complete | |
| M7 Schemes and planning | Pending manual configuration | Migration 0013 for copies of papers. Three of 13 schemes are marked *please check* |
| M8 Help and volunteers | Complete | |
| M9 Societies, agencies, messages | Pending manual configuration | Migration 0014. WhatsApp and SMS for news are optional and need accounts |
| M10 Release | Partially complete | Written: hosting files, both app projects, privacy pages, tests. Not done: hosting, first Android and iOS build, test on a phone, legal review, stores |

"Complete" means: page, server, database and tests exist, and a browser test uses it from beginning to end. Every milestone needs the migrations on the live project.

# 3. Roles

| Role | Joins | Approval | State |
|---|---|---|---|
| Worker | Mobile number and SMS code | none | Built and tested. Real SMS: guide 2 |
| Employer | Email | none | Built and tested. Real emails: guide 4 |
| Society administrator | Invitation from the operator or an administrator of the same society | the invitation | Built and tested |
| Office helper | Invitation from the administrator | the administrator, with chosen rights | Built and tested |
| Staffing agency | Email, then application | the operator | Built and tested |
| Volunteer | Email, then application | the operator, after speaking to the person | Built and tested |
| Platform operator | Command on the server | whoever has the database password | Built and tested. The first account: guide 5 |

# 4. Database and security

**New migration in this work:** `0014_roles_and_office_helpers.sql` (Alembic `0013_roles_and_office_helpers`). It allows three more roles, adds the table
`society_helpers`, and one index for the history. It changes and removes no record.

**Waiting for the live project:** 0012, 0013 and 0014. When last read (26 December) the live project was at `0010_society_management`. None was applied, because that needs the owner's yes.

| | |
|---|---|
| Models | new `SocietyHelper`; roles `operator`, `volunteer`, `society_helper` in `core/constants.py`. 61 tables in total |
| New addresses | 20 below `/operator` (overview, applications, volunteers, recoveries, deletions, societies, invitations, people, history); `/office/home`, `/office/join`; `/society/helpers` with invite, decide, change, end, take back; `/onboarding/volunteer`, `/onboarding/society-helper`; `/invitations/validate` also for helpers |
| Commands | new `create-operator`, `list-operators`, `stop-operator` |
| Row level security | On for all 62 tables. `society_helpers` has no rights for the browser at all: only the server reads it. No existing rule was changed: 26 rules on 23 tables, and 3 for the private storage |
| Permissions | Every address below `/operator` needs the operator role **from the database**. Office helpers: *active*, and the right for this page, on every request. `test_authorization.py` tries **every** address without a login and with every wrong role |
| What operators never get | Salaries, payments, savings, requests for help, answers about schemes, papers. No address returns them |
| History (`audit_logs`) | New entries: applications, volunteers, societies, invitations made, used and taken back, accounts paused, reactivated and emptied, helpers invited, joined, approved, changed and ended, operators made and stopped. The database refuses to edit or delete an entry |
| Limits | Invitations and searches are counted per person |

# 5. Checks that were run

On this computer: Windows 11, Node 22.14, Python 3.11, Google Chrome, a local PostgreSQL 18 with a test database. **Never** against the live project.

| Command | Result |
|---|---|
| `ruff check .` and `ruff format --check .` | clean |
| `pytest` on SQLite | **698 passed**, 157 skipped (they need PostgreSQL) |
| `pytest` on PostgreSQL, with the real SQL files, triggers and rules | **855 passed**, 0 skipped |
| `alembic upgrade head` on an empty database, then `alembic check` | no differences between code and database |
| `npm run lint`, type check | clean |
| `npm test` | **462 passed** |
| `npm run build` | built without errors |
| `npx vite build --mode mobile`, `npx cap sync` | both ran through with invented addresses. This prepares the pages for both apps; it is **not** an Android or iOS build |
| `npx playwright test --workers=1`: real browser, real backend, phone size | **25 passed**, each on the final code, in three runs |
| `npm audit --omit=dev` | 0 known vulnerabilities |

**About the browser tests.** They ran in several parts, because this computer had only about 250 MB free on drive C: and ran out of memory with more than one browser. Some tests failed in
such runs because the browser itself crashed, and passed when repeated alone. One real fault was found this way and corrected: a crowded menu on the operator's pages.

**Not tested, because it needs accounts or devices:** real SMS and emails, WhatsApp, Supabase Storage, the live project, Render, Vercel, Android, iOS, the camera of a real phone.

# 6. Files

148 files were changed and about 49 are new (with tests and documents).

| | Important files |
|---|---|
| New, backend | `services/{operators,society_helpers}.py`, `schemas/{operator,office}.py`, `endpoints/{operator,office}.py`, `backend/tests/{test_operator,test_office_helpers}.py`, `database/migrations/0014_roles_and_office_helpers.sql`, `backend/migrations/versions/0013_roles_and_office_helpers.py` |
| New, app | `operator/`, `office/`, `pages/RegisterInvitedPage.tsx`, `components/{SignedInAs,RoleNotice,WhoAreYou}.tsx`, `help/FirstResult.tsx`, `account/{DeleteAccountPage,SimpleProfilePage}.tsx`, `i18n/{en,hi}/{operator,office}.ts`, `frontend/e2e/operator.spec.ts`, `frontend/ios/App/App/PrivacyInfo.xcprivacy` |
| New, documents | this report, `OWNER_MANUAL_COMPLETION_GUIDE.md` |
| Changed most | `pages/LoginPage.tsx`, `pages/RegisterPage.tsx`, `pages/onboarding/`, `help/QuestionsPage.tsx`, `App.tsx`, `services/{onboarding,invitations,volunteers,applications}.py`, `cli.py`, `api/deps.py` |
| Removed | `pages/RegisterSocietyAdminPage.tsx`: `RegisterInvitedPage.tsx` does its work for administrators and helpers |

# 7. What the code does not do

No part of the request was left out. These limits are known:

1. **"Request more information" is a refusal with a reason.** The applicant corrects the form and sends it again. There is no separate state.
2. **The app does not send invitations.** The operator or administrator copies the link. This prevents misuse for sending emails to strangers.
3. **No CAPTCHA** before an SMS code. Supabase's limits protect until one is added; see [security.md](security.md#known-limitations).
4. **No push notifications.** Messages are in the app, and by WhatsApp or SMS when set up.
5. **The first Android and iOS build may show problems** that cannot be seen on this computer.
6. **Two texts need people:** the legal pages (a lawyer) and the Hindi (a native speaker).

# 8. What the owner has to do

The numbers in brackets are the tasks of the [owner guide](OWNER_MANUAL_COMPLETION_GUIDE.md).

**Required before testing**

1. Free at least 10 GB on drive C:, then install the packages (0)
2. Back up the live database (1.1)
3. Apply the three migrations and load the schemes (1.2 to 1.4)
4. Phone login with test numbers, email login, redirect addresses, storage, keys (1.5 to 1.9)
5. Make the first operator account (5)
6. Work through the test list for all seven roles (11)

**Required before deployment**

7. SMS provider, and the DLT registration for India (2). Start early
8. Own domain and email service (4)
9. Render, then Vercel, then the real addresses in Supabase (7, 6, 1.7)
10. Your name, address and grievance officer; a lawyer; a Hindi reader (10.1, 10.2)
11. Delete the test numbers, regular backups, jobs that run on time (1.10, 7.3)
12. If wanted: WhatsApp (3)

**Required before the Android release**

13. Decide on the app ID `in.benefitshare.app` for ever (8.5)
14. Android Studio, first build, test on a real phone (8.1 to 8.3)
15. Signing key, AAB, Google Play account, closed test, store page (8.4 to 8.6, 10.3 to 10.5)

**Required before the iOS release**

16. A Mac with Xcode 26, first build, test on an iPhone (9.1, 9.2)
17. Apple Developer Program, archive, TestFlight, store page (9.3, 10.3 to 10.5)

# 9. Status

**CODING COMPLETE — MANUAL CONFIGURATION REQUIRED BEFORE TESTING.**

The new version cannot run on the live project before the three migrations are applied, and nobody can approve anything before the first operator account exists. Both are the owner's tasks 1.3 and 5.
