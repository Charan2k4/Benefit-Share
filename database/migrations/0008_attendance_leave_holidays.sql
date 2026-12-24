-- =============================================================================
-- BenefitShare - 0008 Attendance, leave and household holidays (milestone 6)
-- =============================================================================
-- Apply AFTER database/migrations/0007_household_links_schedules_messages.sql.
-- Additive: no table is dropped and no existing record is changed.
--
-- * attendance_records: one row per visit the worker checked in for. The worker
--   writes it, the household confirms or disputes it. A building's gate log is
--   never stored here: it does not prove that somebody worked.
-- * attendance_changes: what happened to a record, step by step.
-- * leave_requests: asked separately at every household.
-- * household_holidays: days on which a household needs nobody, or one worker less.
--
-- Late arrivals are NOT stored. They are worked out from the agreed times, so a
-- leave or holiday that is approved later removes them again.
-- =============================================================================

begin;

-- The household can switch off messages about late arrivals for each worker.
alter table public.employments
  add column arrival_alerts boolean not null default true,
  -- Lets household_holidays prove that a worker belongs to the household.
  add constraint uq_employments_id_employer unique (id, employer_id);

-- ---------------------------------------------------------------------------
-- Attendance
-- ---------------------------------------------------------------------------
create table public.attendance_records (
  id            uuid primary key default gen_random_uuid(),
  employment_id uuid not null references public.employments (id) on delete cascade,
  -- The day on which the work started (local date).
  work_date     date not null,
  check_in_at   timestamptz not null,
  check_out_at  timestamptz,                         -- null: still working
  source        text not null default 'check_in',
  status        text not null default 'pending',
  worker_note   text,
  employer_note text,
  decided_at    timestamptz,                         -- when the household answered
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint ck_attendance_records_source_valid check (source in ('check_in', 'added_later')),
  constraint ck_attendance_records_status_valid
    check (status in ('pending', 'confirmed', 'disputed', 'cancelled')),
  constraint ck_attendance_records_times_in_order check (
    check_out_at is null
    or (check_out_at > check_in_at and check_out_at <= check_in_at + interval '24 hours')
  ),
  -- The household can only answer for finished work.
  constraint ck_attendance_records_answer_after_end
    check (check_out_at is not null or status in ('pending', 'cancelled')),
  constraint ck_attendance_records_decision_consistency
    check ((status in ('confirmed', 'disputed')) = (decided_at is not null)),
  constraint ck_attendance_records_dispute_has_reason
    check (status <> 'disputed' or employer_note is not null),
  constraint ck_attendance_records_worker_note_length
    check (worker_note is null or length(worker_note) <= 300),
  constraint ck_attendance_records_employer_note_length
    check (employer_note is null or length(employer_note) <= 300)
);

create index ix_attendance_records_employment_date on public.attendance_records (employment_id, work_date);
-- Nobody can be checked in twice at the same household.
create unique index uq_attendance_records_one_open
  on public.attendance_records (employment_id) where check_out_at is null and status = 'pending';

create trigger trg_attendance_records_updated_at
  before update on public.attendance_records
  for each row execute function public.set_updated_at();

create or replace function private.attendance_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.employment_id, new.source, new.created_at)
     is distinct from (old.employment_id, old.source, old.created_at) then
    raise exception 'This part of an attendance record never changes.' using errcode = '42501';
  end if;
  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'A cancelled attendance record cannot be restored.' using errcode = '42501';
  end if;
  if old.status = 'confirmed'
     and (new.work_date, new.check_in_at, new.check_out_at)
         is distinct from (old.work_date, old.check_in_at, old.check_out_at) then
    raise exception 'Confirmed working times cannot be changed.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger trg_attendance_records_guard
  before update on public.attendance_records
  for each row execute function private.attendance_guard();

-- History: the times as they were after each step.
create table public.attendance_changes (
  id           uuid primary key default gen_random_uuid(),
  record_id    uuid not null references public.attendance_records (id) on delete cascade,
  action       text not null,
  check_in_at  timestamptz not null,
  check_out_at timestamptz,
  note         text,
  changed_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),

  constraint ck_attendance_changes_action_valid check (
    action in ('checked_in', 'checked_out', 'added', 'corrected', 'cancelled', 'confirmed', 'disputed')
  ),
  constraint ck_attendance_changes_note_length check (note is null or length(note) <= 300)
);

create index ix_attendance_changes_record on public.attendance_changes (record_id, created_at);

create trigger trg_attendance_changes_no_update
  before update of record_id, action, check_in_at, check_out_at, note, created_at on public.attendance_changes
  for each row execute function private.no_update();

-- ---------------------------------------------------------------------------
-- Leave
-- ---------------------------------------------------------------------------
create table public.leave_requests (
  id            uuid primary key default gen_random_uuid(),
  employment_id uuid not null references public.employments (id) on delete cascade,
  start_date    date not null,
  end_date      date not null,                       -- the last day of leave
  reason        text,
  status        text not null default 'pending',
  response_note text,
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint ck_leave_requests_status_valid
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  constraint ck_leave_requests_dates_valid check (end_date >= start_date and end_date < start_date + 90),
  constraint ck_leave_requests_decision_consistency check ((status = 'pending') = (decided_at is null)),
  constraint ck_leave_requests_reason_length check (reason is null or length(reason) <= 300),
  constraint ck_leave_requests_response_note_length
    check (response_note is null or length(response_note) <= 300)
);

create index ix_leave_requests_employment on public.leave_requests (employment_id, start_date);
create index ix_leave_requests_waiting on public.leave_requests (employment_id) where status = 'pending';

create trigger trg_leave_requests_updated_at
  before update on public.leave_requests
  for each row execute function public.set_updated_at();

-- The dates of a request never change: cancel it and ask again.
create trigger trg_leave_requests_no_update
  before update of employment_id, start_date, end_date, reason, created_at on public.leave_requests
  for each row execute function private.no_update();

-- ---------------------------------------------------------------------------
-- Household holidays
-- ---------------------------------------------------------------------------
create table public.household_holidays (
  id            uuid primary key default gen_random_uuid(),
  employer_id   uuid not null references public.employer_profiles (user_id) on delete cascade,
  employment_id uuid,                                -- null: everybody who works there
  start_date    date not null,
  end_date      date not null,
  title         text not null,
  cancelled_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  -- A holiday for one worker: the worker must work for this household.
  constraint fk_household_holidays_employment foreign key (employment_id, employer_id)
    references public.employments (id, employer_id) on delete cascade,
  constraint ck_household_holidays_dates_valid check (end_date >= start_date and end_date < start_date + 90),
  constraint ck_household_holidays_title_length check (length(title) between 2 and 100)
);

create index ix_household_holidays_employer on public.household_holidays (employer_id, start_date);

create trigger trg_household_holidays_updated_at
  before update on public.household_holidays
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security: only the worker and the household of the record can read it
-- ---------------------------------------------------------------------------
alter table public.attendance_records  enable row level security;
alter table public.attendance_changes  enable row level security;
alter table public.leave_requests      enable row level security;
alter table public.household_holidays  enable row level security;

revoke all on table
  public.attendance_records, public.attendance_changes, public.leave_requests, public.household_holidays
from anon, authenticated;

grant select on public.attendance_records to authenticated;
create policy attendance_records_select_party on public.attendance_records
  for select to authenticated
  using (private.is_employment_party(employment_id));

grant select on public.attendance_changes to authenticated;
create policy attendance_changes_select_party on public.attendance_changes
  for select to authenticated
  using (exists (
    select 1 from public.attendance_records r
    where r.id = record_id and private.is_employment_party(r.employment_id)
  ));

grant select on public.leave_requests to authenticated;
create policy leave_requests_select_party on public.leave_requests
  for select to authenticated
  using (private.is_employment_party(employment_id));

grant select on public.household_holidays to authenticated;
create policy household_holidays_select_household on public.household_holidays
  for select to authenticated
  using (
    employer_id = (select auth.uid())
    or exists (
      select 1 from public.employments e
      where e.employer_id = household_holidays.employer_id
        and e.worker_id = (select auth.uid())
        and (household_holidays.employment_id is null or e.id = household_holidays.employment_id)
    )
  );

commit;
