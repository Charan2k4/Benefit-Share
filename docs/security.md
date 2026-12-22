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
| Choosing "society_admin" at sign-up | Public onboarding accepts only `worker`/`employer` | `schemas/onboarding.py` | `test_society_admin_cannot_be_chosen…` |
| Sending `role`, `account_status`, `email`, `verification_status` in updates | Strict schemas reject unknown fields (422) | `schemas/common.py` | `test_profiles.py` |
| Worker becoming employer by registering again | One profile per user (PK + 409) | `services/onboarding.py` | `test_duplicate_onboarding_is_rejected` |
| Opening another role's page or API | `require_roles` on every role endpoint; route guards in UI | `api/deps.py`, `guards.tsx` | `test_authorization.py`, `guards.test.tsx` |
| Reading another user's data | No endpoint takes a user id; everything is scoped to the caller | all endpoints | `test_users_only_ever_see_their_own_profile` |
| Society admin seeing private data | Dashboard returns counts and display names only, for own society only | `services/societies.py` | `test_society.py` |
| Calling Supabase REST directly with the anon key | RLS on every table, privileges revoked, column-level grants, protection triggers | `database/policies/0002…` | `test_row_level_security.py` (PostgreSQL) |
| Invitation guessing / reuse / forwarding | 256-bit random token, SHA-256 hash stored, single-use (atomic update), expiry, revocation, bound to email | `services/invitations.py` | `test_invitations.py` |
| Creating invitations without authority | CLI needs server DB credentials; API only for existing society admins, own society | `cli.py`, `endpoints/society.py` | `test_workers_and_employers_cannot_create_invitations` |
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
| Guessing a household code to spy on a family | Preview shows only household name, society and city; codes are 8 chars from a 31-char alphabet (~8.5×10¹¹) and can be regenerated | `services/employment.py` | `test_employment.py` |
| Privileged Supabase key placed in the frontend | The app refuses to start with an `sb_secret_` key or a `service_role` JWT | `utils/env.ts` | `env.test.ts` |

## Roles

| Role | How it is obtained |
|---|---|
| `worker` | Public sign-up → verified email → onboarding |
| `employer` | Public sign-up → verified email → onboarding |
| `society_admin` | Only with a valid invitation, created by the platform operator (CLI) or an existing admin of the same society |

Within an employment, permissions come from the employment row, not the role
alone: only *its* employer may record money or change terms; only *its* worker
may acknowledge or question records; either may end it or open its documents.

The role lives in `profiles.role`. No API changes it, the database rejects
changes from browser roles, and a composite foreign key keeps role-specific rows
consistent.

## Known limitations (accepted for this cycle)

1. **Logged-out tokens stay valid until they expire.** JWTs are stateless; after
   logout, a copied access token works until its `exp` (Supabase default: 1 hour).
   Mitigation: lower *JWT expiry* in Supabase (for example 15 minutes), or
   later check `session_id` against `auth.sessions`.
2. **No API rate limiting yet.** Supabase Auth rate-limits sign-ups, logins and
   emails. The public invitation check cannot be brute-forced (256-bit tokens),
   but per-IP rate limiting should be added at deployment (M10).
3. **Email changes** are not offered in the UI. If added later, `profiles.email`
   must be synced from the verified token.
4. **Self-chosen society affiliation.** An employer can pick any listed society;
   the admin then sees their name. Admin approval of affiliations belongs to M9.
5. **Hindi translation** should be reviewed by a native speaker before production.
6. **Household code lookups are not rate limited.** A determined attacker could try
   codes to learn household names. Add per-IP/per-user rate limiting at deployment
   (M10); employers can regenerate their code at any time.
7. **Documents are not digitally signed.** The letter and statement carry a
   reference and generation date and state that they come from user-entered records.
8. **Notifications are in-app only.** Email/WhatsApp delivery belongs to later milestones.

## Operational rules

* Never put the `service_role` key or `DATABASE_URL` in the frontend or in git.
* Rotate the database password if `backend/.env` is ever shared.
* Invitation links are secrets: send them privately and only to the invitee.
* Run the RLS tests (`TEST_DATABASE_URL=…`) whenever policies change.
