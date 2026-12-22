-- =============================================================================
-- BenefitShare - 0003 Employment management (M4)
-- =============================================================================
-- Apply AFTER 0001_initial_schema.sql and 0002_row_level_security.sql.
-- Additive only: it adds columns and tables, never drops or rewrites data.
-- Runs in one transaction: either everything is created or nothing.
--
-- What it adds
-- * employer_profiles: household name / size and a shareable connection code.
--   In BenefitShare an employer account IS a household (1:1), so household
--   details stay on employer_profiles instead of a duplicate table.
-- * connection_requests: a worker asks to be connected to a household.
--   At most ONE pending request per worker+household (partial unique index).
-- * employments: created ONLY when the employer approves a request. A worker
--   can have many active employments (one per household); a worker+household
--   pair can have at most ONE active employment at a time.
-- * notifications: in-app messages (request approved, payment recorded...).
--
-- Rollback (development only, deletes M4 data):
--   drop table if exists public.notifications, public.employments, public.connection_requests cascade;
--   alter table public.employer_profiles drop column if exists household_name,
--     drop column if exists household_size, drop column if exists connection_code;
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Household details on employer_profiles
-- ---------------------------------------------------------------------------
alter table public.employer_profiles
  add column if not exists household_name  text,
  add column if not exists household_size  smallint,
  add column if not exists connection_code text;

-- Give every existing household a code before making the column mandatory.
update public.employer_profiles
   set connection_code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
 where connection_code is null;

alter table public.employer_profiles
  alter column connection_code set not null,
  add constraint uq_employer_profiles_connection_code unique (connection_code),
  add constraint ck_employer_profiles_connection_code_format
    check (connection_code ~ '^[A-Z0-9]{8}$'),
  add constraint ck_employer_profiles_household_name_length
    check (household_name is null or length(household_name) between 2 and 100),
  add constraint ck_employer_profiles_household_size_range
    check (household_size is null or household_size between 1 and 50);

comment on column public.employer_profiles.connection_code is
  'Short code the employer shares with a worker so the worker can send a connection request.';

-- ---------------------------------------------------------------------------
-- connection_requests: worker -> household
-- ---------------------------------------------------------------------------
create table public.connection_requests (
  id            uuid primary key default gen_random_uuid(),
  worker_id     uuid not null references public.worker_profiles (user_id) on delete cascade,
  employer_id   uuid not null references public.employer_profiles (user_id) on delete cascade,
  status        text not null default 'pending',
  message       text,
  response_note text,
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint ck_connection_requests_status_valid
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  constraint ck_connection_requests_message_length
    check (message is null or length(message) <= 500),
  constraint ck_connection_requests_response_note_length
    check (response_note is null or length(response_note) <= 500),
  -- A pending request has no decision time; a decided one always has one.
  constraint ck_connection_requests_decision_consistency
    check ((status = 'pending') = (decided_at is null))
);

create unique index uq_connection_requests_one_pending
  on public.connection_requests (worker_id, employer_id) where status = 'pending';
create index ix_connection_requests_worker_id on public.connection_requests (worker_id);
create index ix_connection_requests_employer_status on public.connection_requests (employer_id, status);

create trigger trg_connection_requests_updated_at
  before update on public.connection_requests
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- employments: one row per approved worker-household relationship
-- ---------------------------------------------------------------------------
create table public.employments (
  id                     uuid primary key default gen_random_uuid(),
  worker_id              uuid not null references public.worker_profiles (user_id) on delete cascade,
  employer_id            uuid not null references public.employer_profiles (user_id) on delete cascade,
  connection_request_id  uuid references public.connection_requests (id) on delete set null,
  status                 text not null default 'active',
  work_description       text not null,
  start_date             date not null,
  end_date               date,
  work_schedule          text,
  payment_day            smallint,
  employer_confirmed_at  timestamptz not null,
  worker_acknowledged_at timestamptz,
  ended_reason           text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),

  constraint uq_employments_connection_request_id unique (connection_request_id),
  constraint ck_employments_status_valid check (status in ('active', 'ended')),
  constraint ck_employments_end_after_start check (end_date is null or end_date >= start_date),
  -- Active employments have no end date; ended ones always have one.
  constraint ck_employments_end_date_matches_status check ((status = 'ended') = (end_date is not null)),
  constraint ck_employments_work_description_length check (length(work_description) between 2 and 300),
  constraint ck_employments_work_schedule_length check (work_schedule is null or length(work_schedule) <= 300),
  constraint ck_employments_payment_day_range check (payment_day is null or payment_day between 1 and 31),
  constraint ck_employments_ended_reason_length check (ended_reason is null or length(ended_reason) <= 500)
);

-- No duplicate ACTIVE relationship between the same worker and household.
-- (After an employment ends, the same pair may be connected again.)
create unique index uq_employments_one_active
  on public.employments (worker_id, employer_id) where status = 'active';
create index ix_employments_worker_id on public.employments (worker_id);
create index ix_employments_employer_id on public.employments (employer_id);

create trigger trg_employments_updated_at
  before update on public.employments
  for each row execute function public.set_updated_at();

comment on column public.employments.employer_confirmed_at is
  'When the employer last confirmed the employment details. Shown on the confirmation letter.';
comment on column public.employments.worker_acknowledged_at is
  'When the worker confirmed the details. Reset whenever the employer changes the terms.';

-- ---------------------------------------------------------------------------
-- notifications: in-app messages, translated by the frontend from `code`
-- ---------------------------------------------------------------------------
create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  code       text not null,
  params     jsonb not null default '{}'::jsonb,
  link       text,
  read_at    timestamptz,
  created_at timestamptz not null default now(),

  constraint ck_notifications_code_format check (code ~ '^[a-z_]{3,60}$'),
  constraint ck_notifications_link_format check (link is null or (link ~ '^/[A-Za-z0-9/_-]*$' and length(link) <= 200))
);

create index ix_notifications_user_created on public.notifications (user_id, created_at desc);

commit;
