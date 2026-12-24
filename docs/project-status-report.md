# Project status report (audit)

Audited on 23 December 2026, before the M6-M10 work started. Every line below comes from reading the
code or running it, not from the presence of a page or button. What was changed afterwards is in
[implementation-report.md](implementation-report.md) and [bug-fix-report.md](bug-fix-report.md).

## Baseline checks that were run

| Check | Result |
| --- | --- |
| Backend lint and tests (SQLite) | clean, 155 passed, 38 skipped (they need PostgreSQL) |
| Frontend lint, type check and tests | clean, 81 passed |
| Supabase migration state (read-only) | revision `0004_lock_alembic_version`, RLS on for all 13 tables |
| Supabase data (read-only, counts) | 3 real accounts (1 employer, 2 workers), 1 employment. They must be preserved. |
| Supabase Auth providers (read-only) | Email is on. **Phone is off**, so SMS login cannot work yet. |

## Correctly implemented

- M1: React + Vite + TypeScript + Tailwind frontend, FastAPI backend, Supabase PostgreSQL and Auth, all connected.
- M2: email registration with verification, login, logout, protected routes, role read from the database only.
- M3: worker, employer and society profiles and dashboards.
- M4: household code, connection request, approval or decline, several employers per worker, employment letter.
- M5: monthly salary with history, payments, advances and deductions, bonuses, adjustments, outstanding salary,
  consolidated earnings, monthly statement and CSV. Records are never edited or deleted, only cancelled with a reason.
- English and Hindi for the interface.

## Partially implemented

| Feature | What is missing |
| --- | --- |
| Society administrators | Joining by invitation works. There is no way to apply for an account. |
| Household connection | The code must be typed by hand. No QR code, no share link, no expiry, no way to switch a code off. |
| Notifications | Stored in the app, but no full history page, no preferences and no WhatsApp. |
| Worker answer to a payment | Worker can confirm or question a record, but it was never tried with a seeded record. |
| Society dashboard | Shows counts only. Worker registration, buildings and staff are placeholders. |
| Hindi | Messages that come from the server are shown in English. |

## Missing

- Phone number login with an SMS code, password reset, account recovery.
- Staffing Agency role.
- Effective hourly pay and overtime.
- M6 attendance and leave, M7 welfare and planning, M8 assistance and volunteers, M9 society management,
  M10 mobile packaging, PWA and end-to-end tests.
- Deployment configuration.

## Broken or wrong

| # | Problem | Where | Root cause |
| --- | --- | --- | --- |
| 1 | Worker name is white on white on Home | `WorkerDashboard.tsx` | `cn()` only joins class names. `Card` adds `bg-white`, which wins over the `bg-brand-700` passed in. |
| 2 | Language cannot be changed on a phone after login | `DashboardLayout.tsx` | The switcher is wrapped in `hidden sm:block`. |
| 3 | No phone login, phone is optional at registration, then Home demands it | `LoginPage.tsx`, `RegisterPage.tsx`, `onboarding.py` | Registration and the profile rules disagree. |
| 4 | Three different product names | `index.html`, `en.ts`, `hi.ts` | Old name "Distributed HR" was never replaced everywhere. |
| 5 | The household code has several names on one page | `en.ts`, `hi.ts` | Every string was written on its own: "household code", "code", "different code", "employer's code". |
| 6 | "Complete your profile" alert appears although registration never asked for a phone | `dashboards.py` | Same cause as 3. |
| 7 | Final salary cannot be recorded after the work has ended | `EmploymentDetailPage.tsx` | The page hides every salary form for ended work, although the server allows paying what is still due. |
| 8 | "Affiliated since" changes whenever a household edits its profile | `repositories/societies.py` | It shows `updated_at` instead of the date of joining. |
| 9 | "Your profile is verified" is shown as an alert forever | `dashboards.py` | Status is reported as an alert. |

## Security findings

| Risk | Detail |
| --- | --- |
| Phone number is not proven | Anyone can save any number as their own, through the API and through Supabase's own REST API. This matters as soon as the number is used to log in. |
| Household codes can be guessed over time | Codes never expire and lookups are not limited. |
| Household chooses its society alone | Any household can place itself in any society, and the society cannot refuse. |
| No password reset | Users who forget their password are locked out. |

No secret keys were found in the frontend or in Git. RLS is on for every table, and society administrators have no
route to salary data.

## Database findings

- `profiles.email` is mandatory, so a worker without an email address cannot have an account.
- `profiles.phone` is neither unique nor verified.
- `profiles.role` allows three roles only.
- Notification codes and links are checked by the database, so new ones must follow the same format.

## UI findings

- Home opens with a decorative card instead of what the worker needs: alerts and money.
- The same household list appears on Home and on Work.
- Status is shown with small coloured pills, and headings carry icon squares. Both add noise without information.
- "Outstanding", "Welcome back" and "Quick actions" are office words.
- The employer screen repeats the same number (waiting requests) in three places.
