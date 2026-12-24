-- =============================================================================
-- BenefitShare - 0011 Society management (milestone 9)
-- =============================================================================
-- Apply AFTER database/migrations/0010_assistance_volunteers.sql.
-- Additive: no table is dropped and no existing record is changed.
--
-- * society_buildings: the towers or blocks of a society.
-- * society_households: which homes belong to a society. The home and the society
--   must both agree; either may ask first. A home has at most one society.
--   employer_profiles.society_id stays the society the household chose, and the
--   backend keeps both in step. Homes that chose a society before this file are
--   copied as confirmed, because that is how they were counted until now.
-- * society_home_workers: "this worker works in this home". The worker is asked
--   first, then the household. Without both answers it means nothing. It is not an
--   employment: no salary, no attendance, no rights.
-- * worker_checks: what a society checked about a worker on its list, and when.
--   Never a document number or a copy. A wrong record is cancelled, not edited.
--
-- Workers on a society's list and its own housekeeping staff were added in 0006
-- (organisation_workers, relationship 'worker' or 'housekeeping_staff').
--
-- The browser roles get no rights at all: only the backend reads these tables.
-- =============================================================================

begin;

create table public.society_buildings (
  id         uuid primary key default gen_random_uuid(),
  society_id uuid not null references public.societies (id) on delete cascade,
  name       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Lets a home prove that its building belongs to the same society.
  constraint uq_society_buildings_id_society unique (id, society_id),
  constraint ck_society_buildings_name_length check (length(name) between 1 and 80)
);

create unique index uq_society_buildings_name on public.society_buildings (society_id, lower(name));

create trigger trg_society_buildings_updated_at
  before update on public.society_buildings
  for each row execute function public.set_updated_at();

create table public.society_households (
  id           uuid primary key default gen_random_uuid(),
  society_id   uuid not null references public.societies (id) on delete cascade,
  employer_id  uuid not null references public.employer_profiles (user_id) on delete cascade,
  building_id  uuid,
  unit         text,                                 -- flat or house number
  -- waiting_society / waiting_household -> confirmed -> ended, or declined
  status       text not null,
  confirmed_at timestamptz,
  closed_at    timestamptz,
  closed_by    text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint fk_society_households_building
    foreign key (building_id, society_id) references public.society_buildings (id, society_id),
  constraint ck_society_households_unit_length check (unit is null or length(unit) between 1 and 40),
  constraint ck_society_households_status_valid
    check (status in ('waiting_society', 'waiting_household', 'confirmed', 'declined', 'ended')),
  constraint ck_society_households_confirmed_consistency
    check (status not in ('confirmed', 'ended') or confirmed_at is not null),
  constraint ck_society_households_closed_consistency
    check ((status in ('declined', 'ended')) = (closed_at is not null)),
  constraint ck_society_households_closed_by_valid
    check ((closed_by is null) = (closed_at is null) and (closed_by is null or closed_by in ('society', 'household')))
);

-- A home belongs to one society at a time.
create unique index uq_society_households_one_open
  on public.society_households (employer_id) where status in ('waiting_society', 'waiting_household', 'confirmed');
create index ix_society_households_society_id on public.society_households (society_id, status);
create index ix_society_households_building_id on public.society_households (building_id);

create trigger trg_society_households_updated_at
  before update on public.society_households
  for each row execute function public.set_updated_at();

create table public.society_home_workers (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.society_households (id) on delete cascade,
  roster_id    uuid not null references public.organisation_workers (id) on delete cascade,
  -- waiting_worker -> waiting_household -> confirmed -> ended, or declined
  status       text not null default 'waiting_worker',
  confirmed_at timestamptz,
  closed_at    timestamptz,
  closed_by    text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint ck_society_home_workers_status_valid
    check (status in ('waiting_worker', 'waiting_household', 'confirmed', 'declined', 'ended')),
  constraint ck_society_home_workers_confirmed_consistency
    check (status <> 'confirmed' or confirmed_at is not null),
  constraint ck_society_home_workers_closed_consistency
    check ((status in ('declined', 'ended')) = (closed_at is not null)),
  constraint ck_society_home_workers_closed_by_valid
    check ((closed_by is null) = (closed_at is null)
           and (closed_by is null or closed_by in ('society', 'household', 'worker')))
);

create unique index uq_society_home_workers_one_open
  on public.society_home_workers (household_id, roster_id)
  where status in ('waiting_worker', 'waiting_household', 'confirmed');
create index ix_society_home_workers_roster_id on public.society_home_workers (roster_id);

create trigger trg_society_home_workers_updated_at
  before update on public.society_home_workers
  for each row execute function public.set_updated_at();

create table public.worker_checks (
  id          uuid primary key default gen_random_uuid(),
  roster_id   uuid not null references public.organisation_workers (id) on delete cascade,
  kind        text not null,
  checked_on  date not null,
  valid_until date,
  note        text,
  recorded_by uuid references public.profiles (id) on delete set null,
  voided_at   timestamptz,
  void_reason text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint ck_worker_checks_kind_valid check (kind in ('identity', 'address', 'police', 'reference')),
  constraint ck_worker_checks_valid_until_order check (valid_until is null or valid_until >= checked_on),
  constraint ck_worker_checks_note_length check (note is null or length(note) <= 300),
  constraint ck_worker_checks_void_consistency check ((voided_at is null) = (void_reason is null)),
  constraint ck_worker_checks_void_reason_length check (void_reason is null or length(void_reason) between 2 and 500)
);

create index ix_worker_checks_roster_id on public.worker_checks (roster_id);

-- What was checked cannot be rewritten by anyone, including the backend.
-- (recorded_by may become null when that account is deleted.)
create or replace function private.worker_check_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.voided_at is not null and (new.voided_at, new.void_reason) is distinct from (old.voided_at, old.void_reason) then
    raise exception 'A cancelled check cannot be changed.' using errcode = '42501';
  end if;
  if (new.roster_id, new.kind, new.checked_on, new.valid_until, new.note, new.created_at)
     is distinct from
     (old.roster_id, old.kind, old.checked_on, old.valid_until, old.note, old.created_at) then
    raise exception 'A recorded check cannot be changed. Cancel it and record a new one.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function private.worker_check_guard() from public;

create trigger trg_worker_checks_guard
  before update on public.worker_checks
  for each row execute function private.worker_check_guard();
create trigger trg_worker_checks_updated_at
  before update on public.worker_checks
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Homes that already chose a society
-- ---------------------------------------------------------------------------
insert into public.society_households (society_id, employer_id, status, confirmed_at, created_at)
select society_id, user_id, 'confirmed', updated_at, updated_at
from public.employer_profiles
where society_id is not null;

-- ---------------------------------------------------------------------------
-- Row Level Security: no policy and no rights, so only the backend has access
-- ---------------------------------------------------------------------------
alter table public.society_buildings    enable row level security;
alter table public.society_households   enable row level security;
alter table public.society_home_workers enable row level security;
alter table public.worker_checks        enable row level security;

revoke all on table
  public.society_buildings, public.society_households, public.society_home_workers, public.worker_checks
from anon, authenticated;

commit;
