# Database

PostgreSQL 17 on Supabase. The SQL files in this folder are the definition of the database. Alembic runs them in order
and remembers what was done.

## Which migrations exist, and which are applied

| SQL file | Content | Alembic revision | Local tests | Your Supabase project |
|---|---|---|---|---|
| `migrations/0001_initial_schema.sql` | M1 to M3: profiles, societies, invitations | `0001_baseline` | passed | **applied** |
| `policies/0002_row_level_security.sql` | Access rules for M1 to M3 | `0001_baseline` | passed | **applied** |
| `migrations/0003_employment.sql` | M4: Household Code, requests, employments, notifications | `0002_employment` | passed | **applied** |
| `migrations/0004_salary.sql` | M5: salary, payments, advances | `0003_salary` | passed | **applied** |
| `policies/0005_employment_salary_rls.sql` | Access rules for M4 and M5 | `0003_salary` | passed | **applied** |
| (in the revision) | Locks Alembic's own table | `0004_lock_alembic_version` | passed | **applied** |
| `migrations/0006_accounts_and_agencies.sql` | Phone accounts, applications, agencies, placements, recovery | `0005_accounts_agencies` | passed | **applied** |
| `migrations/0007_household_links_schedules_messages.sql` | Code expiry, working times, overtime, WhatsApp queue | `0006_links_schedules` | passed | **applied** |
| `migrations/0008_attendance_leave_holidays.sql` | M6 | `0007_attendance_leave` | passed | **applied** |
| `migrations/0009_schemes_money_plan_passport.sql` | M7 | `0008_schemes_plan_passport` | passed | **applied** |
| `migrations/0010_assistance_volunteers.sql` | M8 | `0009_assistance_volunteers` | passed | **applied** |
| `migrations/0011_society_management.sql` | M9 | `0010_society_management` | passed | **applied** |
| `migrations/0012_shared_records_and_consent.sql` | Letters, corrections and their history, ending work, consent, SMS, drafts of help requests, stand-ins, closing an account | `0011_shared_records_and_consent` | passed | **not yet** |
| `migrations/0013_private_file_storage.sql` | Private bucket `worker-files` and its access rules | `0012_private_file_storage` | passed | **not yet** |
| `migrations/0014_roles_and_office_helpers.sql` | Roles operator, office helper and volunteer; table `society_helpers` | `0013_roles_and_office_helpers` | passed | **not yet** |

"Applied" was read from the project on 26 December 2026: revision `0010_society_management`. **0012, 0013 and 0014 were not applied**,
because that needs your decision. Until then the new version of the app and the backend does not work with your project.

The three files only add. No table is dropped and no record is deleted or rewritten. A few rules (check constraints) are replaced by
wider ones, so every row that is there today still fits.

## Update Supabase

**1. Backup.** Dashboard > Database > Backups, if your plan has backups. The free plan has none, so make a file on the Mac:

```bash
brew install postgresql@17
# The address of the Connect button (Session pooler), starting with postgresql://
"$(brew --prefix postgresql@17)/bin/pg_dump" "postgresql://postgres.<ref>:<password>@<host>:5432/postgres" \
  --schema=public --file="benefitshare-backup-$(date +%F).sql"
```

Keep this file private. It contains personal data and must not go to GitHub.

**2. Update**, in `backend/` with the virtual environment active:

```bash
alembic current        # before: 0010_society_management
alembic upgrade head
alembic current        # after:  0013_roles_and_office_helpers (head)
alembic check          # "No new upgrade operations detected."
python -m app.cli load-schemes   # "13 schemes are in the app now."
```

On Windows the first line of a new PowerShell window is `cd` to the `backend` folder and then
`.\.venv\Scripts\Activate.ps1`; the commands are the same.

The new backend and app need the new database, so update all three together. The backup is the way back: `alembic downgrade`
refuses on purpose, because going back would delete records.

**By hand instead:** Dashboard > SQL Editor > New query. Paste and run `0012_shared_records_and_consent.sql`, then
`0013_private_file_storage.sql`, then `0014_roles_and_office_helpers.sql`. Each runs in a transaction, so a failing file changes
nothing. Then tell Alembic with `alembic stamp 0013_roles_and_office_helpers`.

**If 0013 stops with "must be owner of table objects":** Supabase does not let anybody change the table `storage.objects`
itself, but new access rules on it are allowed, and 0013 only adds rules. It was tested on a local copy of the storage tables,
not on a real Supabase project. If the message comes anyway, nothing was changed: keep 0012, and create the bucket and the three rules
of the file by hand under *Storage > Policies*. Everything except the page *Copies of my papers* works without 0013. 0014 does not depend on it: run that
file by hand and stamp as above.

**3. Check** in the SQL Editor (reads only):

```sql
select version_num from public.alembic_version;                                   -- 0013_roles_and_office_helpers
select count(*), count(*) filter (where rowsecurity) from pg_tables where schemaname = 'public';   -- 62, 62
select id, public from storage.buckets;                                           -- worker-files, false
select policyname from pg_policies where schemaname = 'storage' and policyname like 'worker_files%';   -- 3 rows
select count(*) from public.profiles;                                             -- as many as before
select role, count(*) from public.profiles group by role;                         -- nobody changed the role
```

## Tables (61, and Alembic's own)

| Area | Tables |
|---|---|
| Accounts | `account_deletion_requests`, `profiles`, `worker_profiles`, `employer_profiles`, `agency_profiles`, `agency_service_areas`, `organisation_applications`, `account_recovery_requests` |
| Work | `connection_requests`, `employments`, `employment_letters`, `employment_changes`, `employment_questions`, `past_jobs`, `work_schedules`, `work_schedule_slots`, `schedule_change_requests` |
| Salary | `salary_arrangements`, `salary_transactions`, `salary_advances`, `record_events` |
| Attendance and leave | `attendance_records`, `attendance_changes`, `leave_requests`, `household_holidays` |
| Agencies | `organisation_workers` (also the list of a society), `placements`, `replacement_requests` |
| Schemes and money plan | `welfare_schemes`, `welfare_scheme_texts`, `eligibility_answers`, `welfare_applications`, `worker_documents`, `money_entries`, `savings_goals`, `savings_entries`, `passport_shares` |
| Help | `assistance_requests`, `assistance_recipients`, `assistance_pledges`, `assistance_contributions`, `volunteer_profiles`, `volunteer_skills`, `volunteer_areas`, `paper_help_requests`, `volunteer_matches` |
| Societies | `societies`, `society_members`, `society_helpers`, `society_invitations`, `society_buildings`, `society_households`, `society_home_workers`, `worker_checks` |
| Copies of papers | `worker_files`, `file_shares` (the files themselves are in the bucket) |
| Messages and system | `notifications`, `notification_preferences`, `message_deliveries`, `audit_logs`, `rate_limits` |

The most important relationships:

```
auth.users ── profiles ─┬─ worker_profiles ──┬── connection_requests ── employer_profiles ─┐
                        │                    └── employments ─────────────────────────────┤
                        │                          ├─ salary_*  attendance_*  leave_requests │
                        │                          └─ work_schedules                         │
                        ├─ agency_profiles ── organisation_workers ── placements ── employments
                        └─ society_members ── societies ── society_households ───────────────┘
```

In numbers: 102 foreign keys, 240 check constraints, 25 unique constraints, 181 indexes, 64 triggers.

## Rules the database itself enforces

* **Money** is `numeric(12,2)`, never a floating point number.
* **History stays.** Triggers refuse to edit or delete salary records, contributions, attendance changes, checks and audit
  entries. A wrong record is cancelled with a reason and stays visible.
* **No double records.** Forms send a `client_reference`; the same form sent twice is stored once.
* **One at a time.** At most one open request and one active employment for each pair of worker and household, one
  confirmed society for each home, one verified number for each account.
* **What was entered stays.** A corrected salary, date or employer detail keeps the old value in `employment_changes`. An
  employment letter is stored as it was created. If the worker says that another amount arrived, `worker_amount` is added and the
  recorded amount stays.
* **Help with money is not salary.** No salary table refers to an assistance table.

## Who can read what

The key in the app is public by design. So every table has Row Level Security, and new tables start locked:

* **No writing.** The app's key cannot change any table. All changes go through the backend.
* **26 policies on 23 tables** let a signed-in person read their own rows, for example the salary records of their own work.
* **The other 39 tables have no access at all** from the app: savings, expenses, scheme answers, papers, help requests,
  volunteers, everything of a society, invitations, office helpers, audit and rate limits.
* **Societies and agencies** have no policy on salary, attendance or the private tables of workers.

**Copies of papers** are the one thing the app stores directly. The bucket `worker-files` is private and takes only photos and PDF
files up to 5 MB. A worker can add, open and delete files in the folder with their own id. Somebody else can open a copy only while
the worker shares it (`file_shares`); taking the permission back works at once. Files are never overwritten, and there are no public
addresses.

The backend connects as `postgres`, which is not limited by these rules, and checks every request itself.
Both layers have tests: `test_row_level_security.py`, `test_row_level_security_m4m5.py`, `test_database_access.py` and
`test_authorization.py`.

## Settings that Supabase still needs

Phone provider, SMS provider, redirect URLs, SMTP and rate limits: see [docs/authentication.md](../docs/authentication.md)
and [docs/remaining-setup.md](../docs/remaining-setup.md). The storage bucket is created by migration 0013.

## Adding something later

Write the next SQL file (never change one that was applied), enable Row Level Security in it, mirror it in
`backend/app/models/`, and add an Alembic revision that runs it, like `backend/migrations/versions/0013_roles_and_office_helpers.py`.
`alembic check` and the PostgreSQL tests show whether everything fits. New revisions have no way back, because going back
would delete records: restore a backup instead.
