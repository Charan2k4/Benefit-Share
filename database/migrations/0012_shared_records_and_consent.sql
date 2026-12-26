-- =============================================================================
-- BenefitShare - 0012 Shared records, consent, SMS and closing an account
-- =============================================================================
-- Apply AFTER database/migrations/0011_society_management.sql.
-- Additive: no table is dropped and no record is deleted or rewritten. A few
-- rules (check constraints) are replaced by wider ones, so every existing row
-- still fits.
--
-- Work
-- * employments: who ended the work, whether the other side agreed, and the
--   figures as they were on that day (closing_summary).
-- * employment_letters: every employment letter as it was created. Never changed.
-- * employment_changes: the old and the new value of each corrected detail.
-- * employment_questions: "this is not right" from the worker, and the answer.
-- * past_jobs: earlier work that the worker wrote down. Nobody else confirms it,
--   so the app always says "entered by the worker".
-- * schedule_change_requests: new working times count only after both sides agree.
-- * leave_requests.reason_kind, attendance: a confirmation can be taken back.
--
-- Money
-- * worker_amount: "I got a different amount". The recorded amount never changes.
-- * employer_reply: what the household answers when the worker disagrees.
-- * record_events: the history of one payment or advance.
--
-- Help
-- * welfare_applications: a day to follow up, and "more papers needed".
-- * assistance_requests: drafts, loans and other help.
-- * worker_files / file_shares: copies of papers in a private storage bucket
--   (0013) and who may open them. Sharing always needs the worker's yes.
--
-- Agencies
-- * placements: working days as the agency planned them, and stand-ins for a leave.
--
-- Accounts
-- * notification_preferences.sms_since, message_deliveries.channel 'sms'.
-- * account_deletion_requests: closing an account, with time to change one's mind.
-- * profiles: agreed terms, and when an account was closed.
-- * worker_profiles: the worker's privacy choices.
--
-- The browser roles get no rights at all on the new tables: only the backend reads them.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Work: how it ended, and the employment letters
-- ---------------------------------------------------------------------------
alter table public.employments
  add column ended_at         timestamptz,
  add column ended_by         text,
  add column end_confirmed_at timestamptz,            -- the other side agreed with the last day
  add column closing_summary  jsonb;                  -- the money and the open points on that day

alter table public.employments
  add constraint ck_employments_ended_by_valid
    check (ended_by is null or ended_by in ('worker', 'employer', 'account_closed')),
  add constraint ck_employments_ended_details
    check (status = 'ended' or (ended_at is null and ended_by is null and end_confirmed_at is null));

create table public.employment_letters (
  id            uuid primary key default gen_random_uuid(),
  employment_id uuid not null references public.employments (id) on delete cascade,
  content       jsonb not null,                      -- the letter exactly as it was created
  issued_by     uuid references public.profiles (id) on delete set null,
  issued_at     timestamptz not null default now()
);

create index ix_employment_letters_employment on public.employment_letters (employment_id, issued_at desc);

create trigger trg_employment_letters_no_update
  before update of employment_id, content, issued_at on public.employment_letters
  for each row execute function private.no_update();

create table public.employment_changes (
  id            uuid primary key default gen_random_uuid(),
  employment_id uuid not null references public.employments (id) on delete cascade,
  field         text not null,
  old_value     text,
  new_value     text,
  changed_by    text not null,                       -- the role, not the person
  created_at    timestamptz not null default now(),

  constraint ck_employment_changes_field_valid
    check (field in ('work_description', 'start_date', 'end_date', 'payment_day')),
  constraint ck_employment_changes_changed_by_valid check (changed_by in ('worker', 'employer'))
);

create index ix_employment_changes_employment on public.employment_changes (employment_id, created_at);

create trigger trg_employment_changes_no_update
  before update on public.employment_changes
  for each row execute function private.no_update();

create table public.employment_questions (
  id              uuid primary key default gen_random_uuid(),
  employment_id   uuid not null references public.employments (id) on delete cascade,
  topic           text not null,
  message         text,
  suggested_value text,                              -- what the worker thinks is right
  status          text not null default 'open',
  answer          text,
  closed_at       timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint ck_employment_questions_topic_valid
    check (topic in ('salary', 'start_date', 'end_date', 'work', 'working_times', 'payment_day', 'household', 'other')),
  constraint ck_employment_questions_status_valid check (status in ('open', 'corrected', 'kept', 'withdrawn')),
  constraint ck_employment_questions_closed_consistency check ((status = 'open') = (closed_at is null)),
  constraint ck_employment_questions_has_content check (message is not null or suggested_value is not null),
  constraint ck_employment_questions_text_lengths check (
    (message is null or length(message) <= 500)
    and (suggested_value is null or length(suggested_value) <= 200)
    and (answer is null or length(answer) <= 500)
  )
);

create index ix_employment_questions_employment on public.employment_questions (employment_id, created_at);
-- One open question about the same detail at a time.
create unique index uq_employment_questions_one_open
  on public.employment_questions (employment_id, topic) where status = 'open';

create trigger trg_employment_questions_no_update
  before update of employment_id, topic, message, suggested_value, created_at on public.employment_questions
  for each row execute function private.no_update();
create trigger trg_employment_questions_updated_at
  before update on public.employment_questions
  for each row execute function public.set_updated_at();

create table public.past_jobs (
  id               uuid primary key default gen_random_uuid(),
  worker_id        uuid not null references public.worker_profiles (user_id) on delete cascade,
  household        text not null,
  city             text,
  work_description text not null,
  start_month      date not null,                    -- the first day of the month
  end_month        date not null,
  removed_at       timestamptz,
  created_at       timestamptz not null default now(),

  constraint ck_past_jobs_months_valid check (
    extract(day from start_month) = 1 and extract(day from end_month) = 1 and end_month >= start_month
  ),
  constraint ck_past_jobs_text_lengths check (
    length(household) between 2 and 100
    and length(work_description) between 2 and 300
    and (city is null or length(city) between 2 and 100)
  )
);

create index ix_past_jobs_worker on public.past_jobs (worker_id, start_month desc);

create trigger trg_past_jobs_no_update
  before update of worker_id, household, city, work_description, start_month, end_month, created_at
  on public.past_jobs
  for each row execute function private.no_update();

-- ---------------------------------------------------------------------------
-- Working times: both sides agree before they change
-- ---------------------------------------------------------------------------
create table public.schedule_change_requests (
  id             uuid primary key default gen_random_uuid(),
  employment_id  uuid not null references public.employments (id) on delete cascade,
  proposed_by    text not null,                      -- the other side answers
  effective_from date not null,
  grace_minutes  smallint not null default 15,
  slots          jsonb not null,                     -- the same form as in the API: weekdays, start_time, end_time
  note           text,
  status         text not null default 'pending',
  answer         text,
  decided_at     timestamptz,
  schedule_id    uuid references public.work_schedules (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  constraint ck_schedule_change_requests_proposed_by_valid check (proposed_by in ('worker', 'employer')),
  constraint ck_schedule_change_requests_status_valid
    check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  constraint ck_schedule_change_requests_decision_consistency check ((status = 'pending') = (decided_at is null)),
  constraint ck_schedule_change_requests_grace_range check (grace_minutes between 0 and 120),
  constraint ck_schedule_change_requests_text_lengths
    check ((note is null or length(note) <= 300) and (answer is null or length(answer) <= 300))
);

create index ix_schedule_change_requests_employment
  on public.schedule_change_requests (employment_id, created_at desc);
create unique index uq_schedule_change_requests_one_pending
  on public.schedule_change_requests (employment_id) where status = 'pending';

create trigger trg_schedule_change_requests_no_update
  before update of employment_id, proposed_by, effective_from, grace_minutes, slots, note, created_at
  on public.schedule_change_requests
  for each row execute function private.no_update();
create trigger trg_schedule_change_requests_updated_at
  before update on public.schedule_change_requests
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Leave: a simple reason to tap; attendance: taking a confirmation back
-- ---------------------------------------------------------------------------
alter table public.leave_requests add column reason_kind text;
alter table public.leave_requests
  add constraint ck_leave_requests_reason_kind_valid
    check (reason_kind is null or reason_kind in ('sick', 'family', 'personal', 'other'));

create trigger trg_leave_requests_reason_kind_no_update
  before update of reason_kind on public.leave_requests
  for each row execute function private.no_update();

alter table public.attendance_changes drop constraint ck_attendance_changes_action_valid;
alter table public.attendance_changes
  add constraint ck_attendance_changes_action_valid check (
    action in ('checked_in', 'checked_out', 'added', 'corrected', 'cancelled', 'confirmed', 'disputed', 'reopened')
  );

-- ---------------------------------------------------------------------------
-- Money: a different amount, an answer, and the history of a record
-- ---------------------------------------------------------------------------
alter table public.salary_transactions
  add column worker_amount       numeric(12, 2),     -- what the worker says arrived
  add column employer_reply      text,
  add column employer_replied_at timestamptz;
alter table public.salary_advances
  add column worker_amount       numeric(12, 2),
  add column employer_reply      text,
  add column employer_replied_at timestamptz;
alter table public.assistance_contributions
  add column worker_amount       numeric(12, 2),
  add column employer_reply      text,
  add column employer_replied_at timestamptz;

alter table public.salary_transactions
  add constraint ck_salary_transactions_worker_amount_valid
    check (worker_amount is null or (worker_status = 'disputed' and worker_amount between 0 and 10000000)),
  add constraint ck_salary_transactions_reply_length
    check (employer_reply is null or length(employer_reply) <= 500);
alter table public.salary_advances
  add constraint ck_salary_advances_worker_amount_valid
    check (worker_amount is null or (worker_status = 'disputed' and worker_amount between 0 and 10000000)),
  add constraint ck_salary_advances_reply_length
    check (employer_reply is null or length(employer_reply) <= 500);
alter table public.assistance_contributions
  add constraint ck_assistance_contributions_worker_amount_valid
    check (worker_amount is null or (worker_status = 'disputed' and worker_amount between 0 and 10000000)),
  add constraint ck_assistance_contributions_reply_length
    check (employer_reply is null or length(employer_reply) <= 500);

create table public.record_events (
  id             uuid primary key default gen_random_uuid(),
  employment_id  uuid not null references public.employments (id) on delete cascade,
  transaction_id uuid references public.salary_transactions (id) on delete cascade,
  advance_id     uuid references public.salary_advances (id) on delete cascade,
  action         text not null,
  by_role        text not null,
  amount         numeric(12, 2),                     -- the amount that this step was about
  note           text,
  created_at     timestamptz not null default now(),

  constraint ck_record_events_one_record check ((transaction_id is null) <> (advance_id is null)),
  constraint ck_record_events_action_valid
    check (action in ('recorded', 'confirmed', 'disputed', 'replied', 'cancelled', 'waived')),
  constraint ck_record_events_by_role_valid check (by_role in ('worker', 'employer')),
  constraint ck_record_events_note_length check (note is null or length(note) <= 500)
);

create index ix_record_events_employment on public.record_events (employment_id, created_at);
create index ix_record_events_transaction on public.record_events (transaction_id);
create index ix_record_events_advance on public.record_events (advance_id);

create trigger trg_record_events_no_update
  before update on public.record_events
  for each row execute function private.no_update();

-- ---------------------------------------------------------------------------
-- Schemes: education, online or at an office, following up
-- ---------------------------------------------------------------------------
alter table public.welfare_schemes drop constraint ck_welfare_schemes_category_valid;
alter table public.welfare_schemes
  add column apply_at text;
alter table public.welfare_schemes
  add constraint ck_welfare_schemes_category_valid check (
    category in ('worker_card', 'pension', 'insurance', 'health', 'family', 'food', 'home', 'savings', 'education')
  ),
  add constraint ck_welfare_schemes_apply_at_valid
    check (apply_at is null or apply_at in ('online', 'office', 'both'));

alter table public.welfare_applications drop constraint ck_welfare_applications_status_valid;
alter table public.welfare_applications add column follow_up_on date;
alter table public.welfare_applications
  add constraint ck_welfare_applications_status_valid
    check (status in ('planned', 'applied', 'papers_needed', 'approved', 'rejected'));

create index ix_welfare_applications_follow_up
  on public.welfare_applications (follow_up_on) where follow_up_on is not null;

-- ---------------------------------------------------------------------------
-- Help with money: drafts, loans and other help
-- ---------------------------------------------------------------------------
alter table public.assistance_requests
  add column kind         text not null default 'gift',
  add column repay_plan   text,                      -- loans: when and how the worker wants to pay back
  add column shared_at    timestamptz,
  -- Which homes a draft is meant for. They cannot see it: assistance_recipients is filled when it is shared.
  add column draft_homes  jsonb not null default '[]'::jsonb;

update public.assistance_requests set shared_at = created_at where shared_at is null;

alter table public.assistance_requests alter column amount drop not null;
alter table public.assistance_requests drop constraint ck_assistance_requests_status_valid;
alter table public.assistance_requests
  add constraint ck_assistance_requests_status_valid check (status in ('draft', 'open', 'closed')),
  add constraint ck_assistance_requests_kind_valid check (kind in ('gift', 'loan', 'other')),
  add constraint ck_assistance_requests_amount_present check (status = 'draft' or kind = 'other' or amount is not null),
  add constraint ck_assistance_requests_shared_consistency check ((status = 'draft') = (shared_at is null)),
  add constraint ck_assistance_requests_repay_plan_valid
    check (repay_plan is null or (kind = 'loan' and length(repay_plan) <= 300));

-- "I can help you find a school": an offer without an amount.
alter table public.assistance_pledges alter column amount drop not null;
alter table public.assistance_pledges
  add constraint ck_assistance_pledges_has_content check (amount is not null or note is not null);

-- ---------------------------------------------------------------------------
-- Copies of papers and who may open them
-- ---------------------------------------------------------------------------
create table public.worker_files (
  id         uuid primary key default gen_random_uuid(),
  worker_id  uuid not null references public.worker_profiles (user_id) on delete cascade,
  kind       text not null,
  -- The name in the storage bucket: <worker id>/<file id>.<ending>. Never a name typed by a person.
  path       text not null,
  mime_type  text not null,
  size_bytes integer not null,
  removed_at timestamptz,                            -- also ends every share
  created_at timestamptz not null default now(),

  constraint uq_worker_files_path unique (path),
  constraint uq_worker_files_id_worker unique (id, worker_id),
  constraint ck_worker_files_kind_valid check (
    kind in ('aadhaar', 'aadhaar_phone', 'pan', 'voter_id', 'address_proof', 'photo', 'bank_passbook', 'ration_card',
             'income_certificate', 'birth_certificate', 'mother_child_card', 'eshram_card', 'other')
  ),
  constraint ck_worker_files_mime_type_valid
    check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  constraint ck_worker_files_size_range check (size_bytes between 1 and 5242880),
  constraint ck_worker_files_path_owner check (path like worker_id::text || '/%')
);

create index ix_worker_files_worker on public.worker_files (worker_id);

create table public.file_shares (
  id             uuid primary key default gen_random_uuid(),
  file_id        uuid not null references public.worker_files (id) on delete cascade,
  -- Exactly one reason: the volunteer who helps with papers, or a home that was asked for help.
  match_id       uuid references public.volunteer_matches (id) on delete cascade,
  recipient_id   uuid references public.assistance_recipients (id) on delete cascade,
  shared_with    uuid not null references public.profiles (id) on delete cascade,
  revoked_at     timestamptz,
  last_opened_at timestamptz,
  created_at     timestamptz not null default now(),

  constraint ck_file_shares_one_reason check ((match_id is null) <> (recipient_id is null))
);

create index ix_file_shares_file on public.file_shares (file_id);
create index ix_file_shares_shared_with on public.file_shares (shared_with) where revoked_at is null;
create unique index uq_file_shares_one_open
  on public.file_shares (file_id, shared_with) where revoked_at is null;

create trigger trg_file_shares_no_update
  before update of file_id, match_id, recipient_id, shared_with, created_at on public.file_shares
  for each row execute function private.no_update();

-- ---------------------------------------------------------------------------
-- Employment Passport: exactly what the worker chose for one link
-- ---------------------------------------------------------------------------
alter table public.passport_shares
  add column sections jsonb,                         -- null: a link made before this migration (everything)
  add column jobs     jsonb;                         -- the chosen jobs; null: all

create trigger trg_passport_shares_choice_no_update
  before update of sections, jobs on public.passport_shares
  for each row execute function private.no_update();

-- ---------------------------------------------------------------------------
-- Agencies: planned days, and a stand-in while somebody is on leave
-- ---------------------------------------------------------------------------
alter table public.placements
  add column work_days smallint,                     -- bit mask as in work_schedule_slots; null: not known
  add column stand_in  boolean not null default false,
  add column stand_in_until date;
alter table public.placements
  add constraint ck_placements_work_days_range check (work_days is null or work_days between 1 and 127),
  add constraint ck_placements_stand_in_dates check (stand_in_until is null or stand_in);

alter table public.replacement_requests
  add column requested_by text not null default 'household',
  add column stand_in     boolean not null default false,  -- only until the worker is back
  add column needed_until date;
alter table public.replacement_requests
  add constraint ck_replacement_requests_requested_by_valid check (requested_by in ('household', 'agency')),
  add constraint ck_replacement_requests_needed_dates
    check (needed_until is null or (needed_from is not null and needed_until >= needed_from));

-- Somebody who signed in with a mobile number has no email to write down.
alter table public.organisation_applications alter column applicant_email drop not null;

-- A closed account keeps no phone number, not even on the lists of others.
alter table public.agency_profiles alter column contact_phone drop not null;
alter table public.organisation_workers alter column phone drop not null;
alter table public.organisation_workers
  add constraint ck_organisation_workers_phone_present check (phone is not null or status in ('ended', 'declined'));

-- ---------------------------------------------------------------------------
-- Messages: SMS beside WhatsApp. The four topics count for both.
-- ---------------------------------------------------------------------------
alter table public.notification_preferences add column sms_since timestamptz;
alter table public.message_deliveries drop constraint ck_message_deliveries_channel_valid;
alter table public.message_deliveries
  add constraint ck_message_deliveries_channel_valid check (channel in ('whatsapp', 'sms'));

-- ---------------------------------------------------------------------------
-- Accounts: agreed terms, privacy choices, closing an account
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column terms_version     text,
  add column terms_accepted_at timestamptz,
  add column closed_at         timestamptz;          -- the account was closed and the personal details removed

alter table public.profiles drop constraint ck_profiles_contact_present;
alter table public.profiles
  add constraint ck_profiles_contact_present
    check (email is not null or phone_verified_at is not null or closed_at is not null),
  add constraint ck_profiles_terms_consistency check ((terms_version is null) = (terms_accepted_at is null)),
  add constraint ck_profiles_closed_is_inactive check (closed_at is null or account_status = 'deactivated');

alter table public.worker_profiles
  -- May homes see the area where the worker lives?
  add column share_location    boolean not null default true,
  -- May agencies and societies that know the number ask the worker to join?
  add column allow_invitations boolean not null default true;

create table public.account_deletion_requests (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  status        text not null default 'pending',
  scheduled_for timestamptz not null,                -- until then the person can change their mind
  finished_at   timestamptz,
  problem       text,                                -- what the operator still has to do
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint ck_account_deletion_requests_status_valid check (status in ('pending', 'cancelled', 'done')),
  constraint ck_account_deletion_requests_finished_consistency check ((status = 'pending') = (finished_at is null))
);

create unique index uq_account_deletion_requests_one_pending
  on public.account_deletion_requests (user_id) where status = 'pending';
create index ix_account_deletion_requests_due
  on public.account_deletion_requests (scheduled_for) where status = 'pending';

create trigger trg_account_deletion_requests_updated_at
  before update on public.account_deletion_requests
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security: no policy and no rights, so only the backend has access
-- ---------------------------------------------------------------------------
alter table public.employment_letters        enable row level security;
alter table public.employment_changes        enable row level security;
alter table public.employment_questions      enable row level security;
alter table public.past_jobs                 enable row level security;
alter table public.schedule_change_requests  enable row level security;
alter table public.record_events             enable row level security;
alter table public.worker_files              enable row level security;
alter table public.file_shares               enable row level security;
alter table public.account_deletion_requests enable row level security;

revoke all on table
  public.employment_letters, public.employment_changes, public.employment_questions, public.past_jobs,
  public.schedule_change_requests, public.record_events, public.worker_files, public.file_shares,
  public.account_deletion_requests
from anon, authenticated;

commit;
