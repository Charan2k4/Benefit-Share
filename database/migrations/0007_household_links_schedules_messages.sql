-- =============================================================================
-- BenefitShare - 0007 Household Code expiry, working times, overtime, messages
-- =============================================================================
-- Apply AFTER database/migrations/0006_accounts_and_agencies.sql.
-- Additive: no table is dropped and no existing record is changed.
--
-- * employer_profiles: a Household Code can expire or be switched off. The QR
--   code and the WhatsApp link carry the same code, so all three stop together.
--   Codes that exist today keep working until the household changes them.
-- * work_schedules / work_schedule_slots: agreed working days and times, valid
--   from a date (history is kept). Used for hourly pay now, and for late
--   arrivals and calendars later.
-- * salary_transactions: a new record type "overtime" (hours x rate). It is part
--   of what is due for the month.
-- * notifications.dedupe_key: a reminder is created once, however often the job runs.
-- * notification_preferences: WhatsApp messages are off until the user says yes.
-- * message_deliveries: every WhatsApp message and what the provider reported.
--   "simulated" means: test mode, nothing was sent.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Household Code: expiry and switching off
-- ---------------------------------------------------------------------------
alter table public.employer_profiles
  add column connection_code_created_at timestamptz not null default now(),
  add column connection_code_expires_at timestamptz,
  add column connection_code_revoked_at timestamptz;

comment on column public.employer_profiles.connection_code_expires_at is
  'The Household Code (also inside the QR code and the WhatsApp link) stops working then. Null: no end date.';

-- ---------------------------------------------------------------------------
-- Agreed working days and times (append-only history, like salary_arrangements)
-- ---------------------------------------------------------------------------
create table public.work_schedules (
  id             uuid primary key default gen_random_uuid(),
  employment_id  uuid not null references public.employments (id) on delete cascade,
  effective_from date not null,
  grace_minutes  smallint not null default 15,
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),

  constraint ck_work_schedules_grace_range check (grace_minutes between 0 and 120)
);

create index ix_work_schedules_employment
  on public.work_schedules (employment_id, effective_from desc, created_at desc);

-- One row per visit: a worker who comes in the morning and in the evening has two.
create table public.work_schedule_slots (
  id          uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.work_schedules (id) on delete cascade,
  -- Bit mask: Monday 1, Tuesday 2, Wednesday 4, Thursday 8, Friday 16, Saturday 32, Sunday 64.
  weekdays    smallint not null,
  start_time  time not null,
  -- Earlier than start_time: the visit ends on the next day.
  end_time    time not null,

  constraint uq_work_schedule_slots_start unique (schedule_id, weekdays, start_time),
  constraint ck_work_schedule_slots_weekdays_range check (weekdays between 1 and 127),
  constraint ck_work_schedule_slots_times_differ check (start_time <> end_time)
);

create or replace function private.no_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Rows of % are not changed. Add a new one instead.', tg_table_name using errcode = '42501';
end;
$$;

create trigger trg_work_schedules_no_update
  before update of employment_id, effective_from, grace_minutes, created_at on public.work_schedules
  for each row execute function private.no_update();
create trigger trg_work_schedule_slots_no_update
  before update on public.work_schedule_slots
  for each row execute function private.no_update();

-- ---------------------------------------------------------------------------
-- Overtime: hours x hourly rate, part of the salary due for the month
-- ---------------------------------------------------------------------------
alter table public.salary_transactions
  add column hours       numeric(5, 2),
  add column hourly_rate numeric(12, 2);

alter table public.salary_transactions
  drop constraint ck_salary_transactions_type_valid,
  drop constraint ck_salary_transactions_type_rules;
alter table public.salary_transactions
  add constraint ck_salary_transactions_type_valid
    check (transaction_type in ('salary_payment', 'advance_deduction', 'bonus', 'adjustment', 'overtime')),
  add constraint ck_salary_transactions_type_rules check (
       (transaction_type = 'salary_payment'
          and amount > 0 and payment_method is not null and advance_id is null)
    or (transaction_type = 'advance_deduction'
          and amount > 0 and payment_method is null and advance_id is not null)
    or (transaction_type = 'bonus'
          and amount > 0 and advance_id is null and reason is not null)
    or (transaction_type = 'adjustment'
          and amount <> 0 and payment_method is null and advance_id is null and reason is not null)
    or (transaction_type = 'overtime'
          and amount > 0 and payment_method is null and advance_id is null)
  ),
  add constraint ck_salary_transactions_overtime_fields check (
    (transaction_type = 'overtime') = (hours is not null and hourly_rate is not null)
    and (hours is null) = (hourly_rate is null)
  ),
  add constraint ck_salary_transactions_overtime_amount check (
    hours is null or (hours > 0 and hours <= 300 and hourly_rate > 0 and amount = round(hours * hourly_rate, 2))
  );

-- The guard also protects the two new columns.
create or replace function private.salary_record_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'salary_arrangements' then
    raise exception 'Salary arrangements are append-only. Add a new arrangement instead.'
      using errcode = '42501';
  end if;

  if old.voided_at is not null and new.voided_at is null then
    raise exception 'A voided salary record cannot be restored.' using errcode = '42501';
  end if;

  if tg_table_name = 'salary_transactions' then
    if (new.employment_id, new.transaction_type, new.amount, new.period_month, new.transaction_date,
        new.payment_method, new.advance_id, new.reason, new.notes, new.client_reference,
        new.created_by, new.created_at, new.hours, new.hourly_rate)
       is distinct from
       (old.employment_id, old.transaction_type, old.amount, old.period_month, old.transaction_date,
        old.payment_method, old.advance_id, old.reason, old.notes, old.client_reference,
        old.created_by, old.created_at, old.hours, old.hourly_rate) then
      raise exception 'Recorded salary transactions cannot be changed. Void it and record a new one.'
        using errcode = '42501';
    end if;
  elsif tg_table_name = 'salary_advances' then
    if (new.employment_id, new.amount, new.given_on, new.reason, new.client_reference,
        new.created_by, new.created_at)
       is distinct from
       (old.employment_id, old.amount, old.given_on, old.reason, old.client_reference,
        old.created_by, old.created_at) then
      raise exception 'Recorded advances cannot be changed. Void it and record a new one.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Messages: reminders once, WhatsApp preferences, delivery log
-- ---------------------------------------------------------------------------
alter table public.notifications add column dedupe_key text;
create unique index uq_notifications_dedupe on public.notifications (user_id, dedupe_key)
  where dedupe_key is not null;

create table public.notification_preferences (
  user_id           uuid primary key references public.profiles (id) on delete cascade,
  -- When the user agreed to WhatsApp messages. Null: no WhatsApp messages at all.
  whatsapp_since    timestamptz,
  whatsapp_work     boolean not null default true,
  whatsapp_money    boolean not null default true,
  whatsapp_leave    boolean not null default true,
  whatsapp_help     boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create trigger trg_notification_preferences_updated_at
  before update on public.notification_preferences
  for each row execute function public.set_updated_at();

create table public.message_deliveries (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.profiles (id) on delete cascade,
  notification_id     uuid not null references public.notifications (id) on delete cascade,
  channel             text not null default 'whatsapp',
  template            text not null,
  status              text not null default 'queued',
  attempts            smallint not null default 0,
  next_attempt_at     timestamptz not null default now(),
  provider_message_id text,
  error_code          text,
  sent_at             timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint uq_message_deliveries_notification unique (notification_id, channel),
  constraint ck_message_deliveries_channel_valid check (channel in ('whatsapp')),
  constraint ck_message_deliveries_status_valid
    check (status in ('queued', 'sent', 'delivered', 'read', 'failed', 'skipped', 'simulated')),
  -- Nothing may be called sent without the id that the provider returned for it.
  constraint ck_message_deliveries_sent_has_proof
    check (status not in ('sent', 'delivered', 'read') or provider_message_id is not null)
);

create index ix_message_deliveries_queue on public.message_deliveries (next_attempt_at) where status = 'queued';
create unique index uq_message_deliveries_provider_id
  on public.message_deliveries (provider_message_id) where provider_message_id is not null;
create index ix_message_deliveries_user on public.message_deliveries (user_id, created_at desc);

create trigger trg_message_deliveries_updated_at
  before update on public.message_deliveries
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.work_schedules           enable row level security;
alter table public.work_schedule_slots      enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.message_deliveries       enable row level security;

revoke all on table
  public.work_schedules, public.work_schedule_slots, public.notification_preferences, public.message_deliveries
from anon, authenticated;

grant select on public.work_schedules to authenticated;
create policy work_schedules_select_party on public.work_schedules
  for select to authenticated
  using (private.is_employment_party(employment_id));

grant select on public.work_schedule_slots to authenticated;
create policy work_schedule_slots_select_party on public.work_schedule_slots
  for select to authenticated
  using (exists (
    select 1 from public.work_schedules s
    where s.id = schedule_id and private.is_employment_party(s.employment_id)
  ));

grant select on public.notification_preferences to authenticated;
create policy notification_preferences_select_own on public.notification_preferences
  for select to authenticated
  using (user_id = (select auth.uid()));

-- message_deliveries: no grants and no policies. Only the backend reads it.

commit;
