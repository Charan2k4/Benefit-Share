-- =============================================================================
-- BenefitShare - 0006 Phone accounts, approved organisations, staffing agencies
-- =============================================================================
-- Apply AFTER database/policies/0005_employment_salary_rls.sql.
-- Additive: no table is dropped and no row is changed.
--
-- * profiles: an account may now be a verified phone number without an email
--   (workers log in with SMS codes). A fourth role, staffing_agency, is added.
-- * organisation_applications: a society or agency asks to join; nothing is
--   created for them until the operator approves it (backend/app/cli.py).
-- * agency_profiles / agency_service_areas: the agency's own details.
-- * organisation_workers: people an agency OR a society has on its list. The
--   worker is found by verified phone number and must accept. No second worker
--   account is ever created.
-- * placements: an agency proposes a worker to a household. It becomes active
--   only after the worker accepted and the household approved.
-- * replacement_requests: a household asks the agency for someone else.
-- * audit_logs: append-only history of organisation and account actions.
-- * account_recovery_requests: a worker who lost their number asks for help.
-- * rate_limits: counters that stop guessing (Household Codes) and spam.
--
-- Rows are never deleted by the application: statuses and dates close them.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
alter table public.profiles
  alter column email drop not null,
  add column phone_verified_at timestamptz;

alter table public.profiles drop constraint ck_profiles_role_valid;
alter table public.profiles
  add constraint ck_profiles_role_valid
    check (role in ('worker', 'employer', 'society_admin', 'staffing_agency')),
  add constraint ck_profiles_contact_present
    check (email is not null or phone_verified_at is not null),
  add constraint ck_profiles_verified_phone_format
    check (phone_verified_at is null or (phone is not null and phone ~ '^\+[1-9][0-9]{7,14}$'));

-- One account per verified number. Unverified contact numbers may repeat.
create unique index uq_profiles_verified_phone on public.profiles (phone) where phone_verified_at is not null;

comment on column public.profiles.phone_verified_at is
  'Set by the backend from auth.users after an SMS code was confirmed. Never set from user input.';

-- A browser can no longer change its own phone number: only a confirmed SMS code can.
revoke update (phone) on public.profiles from authenticated;

create or replace function private.protect_profile_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and (
       new.id is distinct from old.id
    or new.role is distinct from old.role
    or new.account_status is distinct from old.account_status
    or new.email is distinct from old.email
    or new.phone is distinct from old.phone
    or new.phone_verified_at is distinct from old.phone_verified_at
  ) then
    raise exception 'Changing id, role, account status, email or phone is not allowed'
      using errcode = '42501';  -- insufficient_privilege
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- organisation_applications: society / agency asks to join, operator decides
-- ---------------------------------------------------------------------------
create table public.organisation_applications (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  kind               text not null,
  status             text not null default 'pending',
  applicant_name     text not null,
  applicant_email    text not null,
  contact_phone      text not null,
  preferred_language text not null default 'en',
  organisation_name  text not null,
  address            text,
  city               text not null,
  state              text,
  service_areas      text,
  gst_number         text,
  message            text,
  decided_at         timestamptz,
  decision_note      text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  constraint ck_organisation_applications_kind_valid check (kind in ('society', 'staffing_agency')),
  constraint ck_organisation_applications_status_valid
    check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  constraint ck_organisation_applications_decision_consistency check ((status = 'pending') = (decided_at is null)),
  constraint ck_organisation_applications_society_details
    check (kind <> 'society' or (address is not null and state is not null)),
  constraint ck_organisation_applications_name_length check (length(organisation_name) between 2 and 150),
  constraint ck_organisation_applications_text_lengths check (
    length(applicant_name) between 2 and 100
    and (address is null or length(address) <= 300)
    and length(city) between 2 and 100
    and (state is null or length(state) <= 100)
    and (service_areas is null or length(service_areas) <= 500)
    and (message is null or length(message) <= 500)
    and (decision_note is null or length(decision_note) <= 500)
  )
);

create unique index uq_organisation_applications_one_pending
  on public.organisation_applications (user_id) where status = 'pending';
create index ix_organisation_applications_status on public.organisation_applications (status, created_at);

create trigger trg_organisation_applications_updated_at
  before update on public.organisation_applications
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- agency_profiles (1:1 with profiles) and the areas they serve
-- ---------------------------------------------------------------------------
create table public.agency_profiles (
  user_id        uuid primary key,
  role           text not null default 'staffing_agency',
  company_name   text not null,
  contact_person text not null,
  contact_phone  text not null,
  city           text not null,
  gst_number     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  constraint fk_agency_profiles_profile
    foreign key (user_id, role) references public.profiles (id, role) on delete cascade,
  constraint ck_agency_profiles_role_is_agency check (role = 'staffing_agency'),
  constraint ck_agency_profiles_company_name_length check (length(company_name) between 2 and 150),
  constraint ck_agency_profiles_contact_person_length check (length(contact_person) between 2 and 100),
  constraint ck_agency_profiles_city_length check (length(city) between 2 and 100),
  constraint ck_agency_profiles_gst_format
    check (gst_number is null or gst_number ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$')
);

create trigger trg_agency_profiles_updated_at
  before update on public.agency_profiles
  for each row execute function public.set_updated_at();

create table public.agency_service_areas (
  agency_id uuid not null references public.agency_profiles (user_id) on delete cascade,
  area      text not null,
  constraint pk_agency_service_areas primary key (agency_id, area),
  constraint ck_agency_service_areas_area_length check (length(area) between 2 and 80)
);

-- ---------------------------------------------------------------------------
-- organisation_workers: the list of an agency or a society
-- ---------------------------------------------------------------------------
create table public.organisation_workers (
  id            uuid primary key default gen_random_uuid(),
  agency_id     uuid references public.agency_profiles (user_id) on delete cascade,
  society_id    uuid references public.societies (id) on delete cascade,
  relationship  text not null default 'worker',
  -- Entered by the organisation. The worker's own profile is linked through
  -- worker_id once a worker with this verified number exists.
  phone         text not null,
  display_name  text not null,
  worker_id     uuid references public.worker_profiles (user_id) on delete cascade,
  status        text not null default 'invited',
  job_title     text,
  start_date    date,
  work_schedule text,
  note          text,
  invited_by    uuid references public.profiles (id) on delete set null,
  responded_at  timestamptz,
  ended_at      timestamptz,
  ended_by      text,
  end_reason    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint ck_organisation_workers_one_organisation check ((agency_id is null) <> (society_id is null)),
  constraint ck_organisation_workers_relationship_valid
    check (relationship in ('worker', 'housekeeping_staff')),
  constraint ck_organisation_workers_staff_only_for_society
    check (relationship = 'worker' or society_id is not null),
  constraint ck_organisation_workers_status_valid check (status in ('invited', 'active', 'declined', 'ended')),
  constraint ck_organisation_workers_active_has_worker check (status <> 'active' or worker_id is not null),
  constraint ck_organisation_workers_ended_consistency check ((status = 'ended') = (ended_at is not null)),
  constraint ck_organisation_workers_ended_by_valid check (ended_by is null or ended_by in ('worker', 'organisation')),
  constraint ck_organisation_workers_phone_format check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  constraint ck_organisation_workers_text_lengths check (
    length(display_name) between 2 and 100
    and (job_title is null or length(job_title) <= 100)
    and (work_schedule is null or length(work_schedule) <= 300)
    and (note is null or length(note) <= 500)
    and (end_reason is null or length(end_reason) <= 500)
  )
);

-- A number can be on the same list only once at a time.
create unique index uq_organisation_workers_open_agency
  on public.organisation_workers (agency_id, phone) where status in ('invited', 'active');
create unique index uq_organisation_workers_open_society
  on public.organisation_workers (society_id, phone) where status in ('invited', 'active');
create index ix_organisation_workers_worker on public.organisation_workers (worker_id);
create index ix_organisation_workers_phone on public.organisation_workers (phone);

create trigger trg_organisation_workers_updated_at
  before update on public.organisation_workers
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- placements: agency -> worker -> household
-- ---------------------------------------------------------------------------
create table public.placements (
  id                    uuid primary key default gen_random_uuid(),
  agency_id             uuid not null references public.agency_profiles (user_id) on delete cascade,
  roster_id             uuid not null references public.organisation_workers (id) on delete cascade,
  worker_id             uuid not null references public.worker_profiles (user_id) on delete cascade,
  employer_id           uuid not null references public.employer_profiles (user_id) on delete cascade,
  status                text not null default 'proposed',
  work_description      text not null,
  work_schedule         text,
  start_date            date,
  message               text,
  connection_request_id uuid references public.connection_requests (id) on delete set null,
  employment_id         uuid references public.employments (id) on delete set null,
  replaces_id           uuid references public.placements (id) on delete set null,
  worker_accepted_at    timestamptz,
  activated_at          timestamptz,
  leave_from            date,
  leave_until           date,
  closed_at             timestamptz,
  close_reason          text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),

  constraint ck_placements_status_valid check (
    status in ('proposed', 'accepted', 'active', 'on_leave', 'replaced', 'ended', 'declined', 'cancelled')
  ),
  -- The consent rule, enforced by the database itself.
  constraint ck_placements_worker_accepted check (
    status in ('proposed', 'declined', 'cancelled') or worker_accepted_at is not null
  ),
  constraint ck_placements_active_has_date check (
    status not in ('active', 'on_leave') or activated_at is not null
  ),
  constraint ck_placements_closed_consistency check (
    (status in ('replaced', 'ended', 'declined', 'cancelled')) = (closed_at is not null)
  ),
  constraint ck_placements_leave_dates check (
    leave_until is null or (leave_from is not null and leave_until >= leave_from)
  ),
  constraint ck_placements_text_lengths check (
    length(work_description) between 2 and 300
    and (work_schedule is null or length(work_schedule) <= 300)
    and (message is null or length(message) <= 500)
    and (close_reason is null or length(close_reason) <= 500)
  )
);

create unique index uq_placements_one_open
  on public.placements (worker_id, employer_id) where status in ('proposed', 'accepted', 'active', 'on_leave');
create index ix_placements_agency_status on public.placements (agency_id, status);
create index ix_placements_worker on public.placements (worker_id);
create index ix_placements_employer on public.placements (employer_id);
create index ix_placements_connection_request on public.placements (connection_request_id);
create index ix_placements_employment on public.placements (employment_id);

create trigger trg_placements_updated_at
  before update on public.placements
  for each row execute function public.set_updated_at();

create table public.replacement_requests (
  id                  uuid primary key default gen_random_uuid(),
  placement_id        uuid not null references public.placements (id) on delete cascade,
  reason              text not null,
  needed_from         date,
  status              text not null default 'open',
  filled_placement_id uuid references public.placements (id) on delete set null,
  closed_at           timestamptz,
  close_note          text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint ck_replacement_requests_status_valid check (status in ('open', 'filled', 'cancelled', 'closed')),
  constraint ck_replacement_requests_closed_consistency check ((status = 'open') = (closed_at is null)),
  constraint ck_replacement_requests_text_lengths check (
    length(reason) between 2 and 500 and (close_note is null or length(close_note) <= 500)
  )
);

create unique index uq_replacement_requests_one_open
  on public.replacement_requests (placement_id) where status = 'open';

create trigger trg_replacement_requests_updated_at
  before update on public.replacement_requests
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- account_recovery_requests: "I lost my old number"
-- ---------------------------------------------------------------------------
create table public.account_recovery_requests (
  id                uuid primary key default gen_random_uuid(),
  -- The temporary login made with the NEW number. No foreign key: approving a
  -- request removes that empty login so its number can move to the old account.
  requester_user_id uuid not null,
  new_phone         text not null,
  old_phone         text not null,
  full_name         text not null,
  details           text,
  status            text not null default 'pending',
  profile_id        uuid references public.profiles (id) on delete set null,
  decided_at        timestamptz,
  decision_note     text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint ck_account_recovery_requests_status_valid
    check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  constraint ck_account_recovery_requests_decision_consistency check ((status = 'pending') = (decided_at is null)),
  constraint ck_account_recovery_requests_phone_format
    check (new_phone ~ '^\+[1-9][0-9]{7,14}$' and old_phone ~ '^\+[1-9][0-9]{7,14}$' and new_phone <> old_phone),
  constraint ck_account_recovery_requests_text_lengths check (
    length(full_name) between 2 and 100
    and (details is null or length(details) <= 500)
    and (decision_note is null or length(decision_note) <= 500)
  )
);

create unique index uq_account_recovery_requests_one_pending
  on public.account_recovery_requests (requester_user_id) where status = 'pending';

create trigger trg_account_recovery_requests_updated_at
  before update on public.account_recovery_requests
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- audit_logs: who did what. Append-only; ids are kept even if a user is removed.
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id              uuid primary key default gen_random_uuid(),
  actor_id        uuid,
  actor_role      text not null,
  organisation_id uuid,
  action          text not null,
  entity_type     text not null,
  entity_id       uuid,
  details         jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),

  constraint ck_audit_logs_action_format check (action ~ '^[a-z_]{3,60}$')
);

create index ix_audit_logs_organisation on public.audit_logs (organisation_id, created_at desc);
create index ix_audit_logs_entity on public.audit_logs (entity_type, entity_id);

create or replace function private.append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end;
$$;

create trigger trg_audit_logs_append_only
  before update or delete on public.audit_logs
  for each row execute function private.append_only();

-- ---------------------------------------------------------------------------
-- rate_limits: small counters, shared by every backend process
-- ---------------------------------------------------------------------------
create table public.rate_limits (
  key          text primary key,
  window_start timestamptz not null,
  hits         integer not null,
  constraint ck_rate_limits_hits_positive check (hits > 0)
);

-- ---------------------------------------------------------------------------
-- Row Level Security: deny by default, then read-only access to own rows
-- ---------------------------------------------------------------------------
alter table public.organisation_applications enable row level security;
alter table public.agency_profiles           enable row level security;
alter table public.agency_service_areas      enable row level security;
alter table public.organisation_workers      enable row level security;
alter table public.placements                enable row level security;
alter table public.replacement_requests      enable row level security;
alter table public.account_recovery_requests enable row level security;
alter table public.audit_logs                enable row level security;
alter table public.rate_limits               enable row level security;

revoke all on table
  public.organisation_applications, public.agency_profiles, public.agency_service_areas,
  public.organisation_workers, public.placements, public.replacement_requests,
  public.account_recovery_requests, public.audit_logs, public.rate_limits
from anon, authenticated;

grant select on public.organisation_applications to authenticated;
create policy organisation_applications_select_own on public.organisation_applications
  for select to authenticated
  using (user_id = (select auth.uid()));

grant select on public.agency_profiles to authenticated;
create policy agency_profiles_select_own on public.agency_profiles
  for select to authenticated
  using (user_id = (select auth.uid()));

grant select on public.agency_service_areas to authenticated;
create policy agency_service_areas_select_own on public.agency_service_areas
  for select to authenticated
  using (agency_id = (select auth.uid()));

-- The organisation sees its own list. The worker reads theirs through the
-- backend only, so an organisation's private note never reaches the browser.
grant select on public.organisation_workers to authenticated;
create policy organisation_workers_select_organisation on public.organisation_workers
  for select to authenticated
  using (
    agency_id = (select auth.uid())
    or (society_id is not null and (select private.is_society_admin(society_id)))
  );

grant select on public.placements to authenticated;
create policy placements_select_party on public.placements
  for select to authenticated
  using (
    agency_id = (select auth.uid()) or worker_id = (select auth.uid()) or employer_id = (select auth.uid())
  );

-- replacement_requests, account_recovery_requests, audit_logs and rate_limits:
-- no grants and no policies. Only the backend reads them.

commit;
