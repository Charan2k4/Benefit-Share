# Security design

## Threats considered and how each is handled

| Threat | Defence | Where | Tested by |
|---|---|---|---|
| Forged or tampered token | Signature verified with Supabase JWKS (ES256/RS256), or the legacy HS256 secret only when configured | `core/security.py` | `test_token_verification.py` |
| Algorithm confusion (`alg: none`, HS256 with a guessed key) | Allowed algorithms fixed before key selection | `core/security.py` | same |
| Token from another project or app | `iss` and `aud` checked | `core/security.py` | same |
| Expired session | `exp` required; frontend refreshes once, then signs out | `security.py`, `apiClient.ts` | backend + `apiClient.test.ts` |
| anon / service_role key used as a user session | `role` claim must be `authenticated`; anonymous users rejected | `core/security.py` | same |
| Role escalation through `user_metadata` | Role never read from token metadata; tests embed a hostile `user_metadata.role` | `api/deps.py` | `test_user_metadata_role_in_token_is_ignored` |
| Choosing "society_admin", "staffing_agency" or "operator" at sign-up | Public onboarding accepts only `worker` and `employer`; the others need an invitation or an approval; `operator` exists only in the server's command | `schemas/onboarding.py` | `test_society_admin_cannot_be_chosen…` |
| Sending `role`, `account_status`, `email`, `verification_status` in updates | Strict schemas reject unknown fields (422) | `schemas/common.py` | `test_profiles.py` |
| Worker becoming employer by registering again | One profile per user (PK + 409) | `services/onboarding.py` | `test_duplicate_onboarding_is_rejected` |
| Opening another role's page or API | `require_roles` on every role endpoint; route guards in UI | `api/deps.py`, `guards.tsx` | `test_authorization.py` tries every route with no login and every wrong role |
| Reading another user's data | No endpoint takes a user id; everything is scoped to the caller | all endpoints | `test_users_only_ever_see_their_own_profile` |
| Society admin seeing private data | Own society only: homes, and workers who agreed, never an amount of money or a private paper | `services/societies.py`, `society_*.py` | `test_society.py`, `test_society_management.py` |
| Calling Supabase REST directly with the anon key | RLS on every table, privileges revoked, column-level grants, protection triggers | `database/policies/0002…` | `test_row_level_security.py` (PostgreSQL) |
| Invitation guessing / reuse / forwarding | 256-bit random token, SHA-256 hash stored, single-use (atomic update), expiry, revocation, bound to email | `services/invitations.py` | `test_invitations.py` |
| Creating invitations without authority | Operators for every society, administrators only for their own, or the command line with the database password | `cli.py`, `endpoints/{operator,society}.py` | `test_workers_and_employers_cannot_create_invitations`, `test_operator.py` |
| An office helper sees the society before anybody agreed | Joining stores *pending*; every request checks *active* and the right for this page | `services/society_helpers.py`, `api/deps.py` | `test_office_helpers.py` |
| Calling the functions of the operator without the page | Every address below `/operator` needs the role `operator` from the database | `api/deps.py` | `test_authorization.py` tries each with every other role |
| An operator who is curious | No function returns wages, savings, requests for help, answers or papers; every action is in the history, which nobody can edit | `services/operators.py` | `test_the_team_sees_no_wages_and_no_private_help` |
| Making an account an operator by mistake | Needs a confirmed login without any role, and the database password | `cli.py` | `test_the_first_operator_is_made_on_the_server` |
| Account enumeration | Same "check your email" response for new and existing addresses; same resend message; generic login error | `authService.ts`, pages | `auth-pages.test.tsx` |
| Suspended users | `account_status` checked on every request | `api/deps.py` | `test_suspended_account_is_blocked_everywhere` |
| Unverified emails | Onboarding checks `auth.users.email_confirmed_at` (not the user-editable flag) | `repositories/auth_users.py` | `test_unverified_email_cannot_onboard` |
| Secrets in code or logs | All secrets from env; `.env` ignored by git; logs redact tokens, passwords, DB URLs; request bodies never logged | `core/config.py`, `core/logging.py` | |
| Data leaks via caching or framing | `Cache-Control: no-store`, `X-Frame-Options: DENY`, `nosniff`, HSTS in production | `middleware/security_headers.py` | `test_health.py` |
| Cross-site requests | CORS restricted to configured origins; no cookies used | `main.py` | `test_cors_allows_only_configured_origin` |
| Opening someone else's employment or salary | Every employment endpoint loads the row and checks the caller is its worker or employer; otherwise 404 (no existence leak) | `services/employment.py` | `test_employment.py`, `test_salary.py` (outsider cases) |
| Worker recording or changing salary | All money writes are employer-only routes; the worker can only confirm or question a record | `endpoints/employer.py`, `endpoints/worker.py` | `test_salary.py` |
| Society admin reading salary or employment data | No society endpoint returns amounts or employments; no RLS policy for society admins on M4/M5 tables | `services/societies.py`, `policies/0005…` | `test_society.py`, `test_row_level_security_m4m5.py`, end-to-end test |
| Rewriting financial history | Records immutable (DB trigger), corrections only by void with reason, arrangements append-only | `migrations/0004_salary.sql` | `test_row_level_security_m4m5.py` |
| Double submission / replay of a payment | `client_reference` unique per employment; same reference returns the original record | `services/salary.py` | `test_salary.py` |
| Overpayment or impossible amounts | Server rejects payments above amount due, zero/negative where not allowed, > ₹1 crore, future months | `services/salary.py`, `schemas/salary.py` | `test_salary.py`, `test_salary_calc.py` |
| Guessing a Household Code to spy on a family | 20 tries in 10 minutes per account; a code has 8 characters of 31 (~8.5×10¹¹), can expire and be switched off; the preview shows only household, society and city | `services/employment.py`, `rate_limits.py` | `test_agencies.py`, `test_schedules.py` |
| Claiming someone else's phone number | A number counts only after its SMS code; it is read from Supabase, never from a form. One verified account per number | `services/contacts.py` | `test_accounts.py` |
| Taking over an account as "I lost my number" | Only the operator can move an account, after confirming that the identity was checked | `services/recovery.py` | `test_accounts.py` |
| Agency forcing a worker into a job, or reading private data | Every placement needs the yes of worker and household; agencies get no salary, other homes or passport | `services/placements.py` | `test_agencies.py` |
| Employer or society reading savings, expenses, schemes, papers | No address returns them to anybody but the worker; the tables have no access from the app's key at all | `services/planning.py` … | `test_planning.py`, `test_database_access.py` |
| Shared passport found or kept for ever | 256-bit link, only its hash is stored, end date, stop button, `noindex` | `services/passport.py`, `vercel.json` | `test_passport.py` |
| Copies of papers opened by somebody else | Private bucket, own folder for each worker, sharing with one named person for as long as the worker wants, every opening is written down | `migrations/0013…`, `services/files.py` | `test_files.py` |
| A photo of a paper tells where it was taken | The app draws every photo again before uploading, which leaves the place out | `services/paperFiles.ts` | |
| A one-sided entry passed off as agreed | Each record says who entered it and whether the other side confirmed; "confirmed" is never set by the side that entered it | `services/work_records.py` | `test_work_records.py` |
| Closing somebody else's account | Login within the last 10 minutes, a clear yes, 7 days to change one's mind | `services/account_deletion.py` | `test_account_closing.py` |
| The demo reaching real data | Own project; refuses to start in production; its sessions can only read | `services/demo_access.py`, `core/config.py` | `test_demo.py` |
| A message on the locked screen tells too much | WhatsApp and SMS name no amounts, papers or reasons | `services/message_templates.py` | `test_messages.py` |
| Volunteer misusing contacts | Approval by the operator; names and numbers only while the worker accepts the help | `services/volunteers.py` | `test_volunteers.py` |
| Forged WhatsApp reports | Signature of every report is checked | `integrations/whatsapp.py` | `test_messages.py` |
| Formulas in downloaded spreadsheets | Cells that begin like a formula are written as text | `services/spreadsheet.py` | `test_society_management.py` |
| Foreign scripts in a page | Content Security Policy: only the app's own scripts | `frontend/vercel.json` | browser tests fail on any violation |
| Private data left on a phone | The service worker keeps only the app's files; the login of the phone app is in the Keystore or Keychain; no backups; shared files are deleted at the next start; unfinished forms end with the window or the login | `public/sw.js`, `secureSession.ts`, `AndroidManifest.xml`, `phoneApp.ts`, `drafts.ts` | `e2e/install.spec.ts`, `phone.test.tsx` |
| Privileged Supabase key placed in the frontend | The app refuses to start with an `sb_secret_` key or a `service_role` JWT | `utils/env.ts` | `env.test.ts` |

## Roles

| Role | How it is obtained |
|---|---|
| `worker` | Public: confirmed mobile number |
| `employer` | Public: confirmed email (earlier accounts: mobile number) |
| `society_admin` | Invitation from the operator or an administrator of the same society |
| `society_helper` | Invitation from an administrator, then their approval, with at most three rights |
| `staffing_agency` | Application, approved by the operator |
| `volunteer` | Application, approved by the operator |
| `operator` | `python -m app.cli create-operator` with the database password. Never on the website |

Within an employment, permissions come from the employment row, not the role
alone: only *its* employer may record money or change terms; only *its* worker
may acknowledge or question records; either may end it or open its documents.

The role lives in `profiles.role`. No API changes it, the database rejects
changes from browser roles, and a composite foreign key keeps role-specific rows
consistent.

## Known limitations

1. **A copied access token works until it expires**, also after logging out (Supabase's default: one hour). A shorter time can be
   set in Supabase.
2. **The database password is the master key.** The operator's pages are limited, but whoever has `DATABASE_URL` can read everything and make
   operators. Give it to as few people as possible. Operators need it only once, for the first account.
3. **On the website, the login is stored in the browser** (local storage), as supabase-js does. The Content Security Policy keeps
   foreign scripts out. The phone app uses the Keystore or Keychain.
4. **No CAPTCHA** for SMS codes. Supabase's own limits protect until one is added.
5. **Limits count per account, not per internet address.** Pages without a login (invitation, shared passport) are protected by links
   that cannot be guessed.
6. **Documents are not digitally signed.** They say that they come from entries of the users.
7. **Closing an account needs the secret key** on the server or computer that runs `run-jobs`. Without it the request waits, and the
   operator sees it with `list-deletions`.
8. **An outside security test** has not been done.

## Operational rules

* Never put the `service_role` key or `DATABASE_URL` in the frontend or in git.
* Rotate the database password if `backend/.env` is ever shared.
* Invitation links are secrets: send them privately and only to the invitee.
* Use `SUPABASE_SECRET_KEY` only for `approve-recovery`, `seed-demo` and the jobs that close accounts. Keep it out of the app and out of Git.
* Run the PostgreSQL tests ([testing-guide.md](testing-guide.md)) whenever a table or policy changes.
