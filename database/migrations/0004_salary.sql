-- =============================================================================
-- BenefitShare - 0004 Salary management (M5)
-- =============================================================================
-- Apply AFTER 0003_employment.sql. Additive only; runs in one transaction.
--
-- Money model (all amounts in INR, numeric(12,2), never floating point)
-- * salary_arrangements: the agreed MONTHLY salary of an employment. Append-only
--   history: changing the salary adds a row with a new effective month, it never
--   overwrites the old one. The salary for month M is the row with the latest
--   effective_from <= M (ties: the most recently created row).
-- * salary_advances: money given to the worker ahead of salary. Recovered later
--   through 'advance_deduction' transactions, or waived by the employer.
-- * salary_transactions: the ledger. Every row belongs to one employment and one
--   salary month (period_month):
--     salary_payment     money paid against that month's salary
--     advance_deduction  part of an advance recovered from that month's salary
--     bonus              extra money, NEVER counted against salary
--     adjustment         +/- change to what is due that month (with a reason)
--   For month M:
--     due         = agreed salary + adjustments
--     outstanding = due - salary payments - advance deductions
--   Example: agreed 5000, paid 2000, advance deducted 1000 -> outstanding 2000.
-- * Rows are never deleted by the app. Mistakes are VOIDED (voided_at + reason)
--   and voided rows are ignored by every calculation.
-- * Duplicate protection: each write carries a client_reference (idempotency
--   key) that is unique per employment, so a double-submitted form cannot create
--   two payments; an advance can be deducted at most once per month.
--
-- Rollback (development only, deletes M5 data):
--   drop table if exists public.salary_transactions, public.salary_advances,
--     public.salary_arrangements cascade;
--   drop function if exists private.salary_record_guard() cascade;
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- salary_arrangements (append-only)
-- ---------------------------------------------------------------------------
create table public.salary_arrangements (
  id             uuid primary key default gen_random_uuid(),
  employment_id  uuid not null references public.employments (id) on delete cascade,
  monthly_amount numeric(12, 2) not null,
  effective_from date not null,
  notes          text,
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),

  constraint ck_salary_arrangements_amount_range check (monthly_amount > 0 and monthly_amount <= 10000000),
  constraint ck_salary_arrangements_effective_first_of_month check (extract(day from effective_from) = 1),
  constraint ck_salary_arrangements_notes_length check (notes is null or length(notes) <= 500)
);

create index ix_salary_arrangements_employment
  on public.salary_arrangements (employment_id, effective_from desc, created_at desc);

-- ---------------------------------------------------------------------------
-- salary_advances
-- ---------------------------------------------------------------------------
create table public.salary_advances (
  id                  uuid primary key default gen_random_uuid(),
  employment_id       uuid not null references public.employments (id) on delete cascade,
  amount              numeric(12, 2) not null,
  given_on            date not null,
  reason              text,
  status              text not null default 'outstanding',
  client_reference    uuid not null,
  worker_status       text not null default 'pending',
  worker_note         text,
  worker_responded_at timestamptz,
  voided_at           timestamptz,
  void_reason         text,
  created_by          uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint uq_salary_advances_employment_client_reference unique (employment_id, client_reference),
  -- Lets salary_transactions reference (advance, employment) so a deduction can
  -- only recover an advance of the SAME employment.
  constraint uq_salary_advances_id_employment unique (id, employment_id),
  constraint ck_salary_advances_amount_range check (amount > 0 and amount <= 10000000),
  constraint ck_salary_advances_status_valid
    check (status in ('outstanding', 'partially_recovered', 'recovered', 'waived')),
  constraint ck_salary_advances_worker_status_valid check (worker_status in ('pending', 'acknowledged', 'disputed')),
  constraint ck_salary_advances_reason_length check (reason is null or length(reason) <= 500),
  constraint ck_salary_advances_worker_note_length check (worker_note is null or length(worker_note) <= 500),
  constraint ck_salary_advances_void_consistency check ((voided_at is null) = (void_reason is null)),
  constraint ck_salary_advances_void_reason_length check (void_reason is null or length(void_reason) <= 500)
);

create index ix_salary_advances_employment on public.salary_advances (employment_id, given_on desc);

create trigger trg_salary_advances_updated_at
  before update on public.salary_advances
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- salary_transactions (the ledger)
-- ---------------------------------------------------------------------------
create table public.salary_transactions (
  id                  uuid primary key default gen_random_uuid(),
  employment_id       uuid not null references public.employments (id) on delete cascade,
  transaction_type    text not null,
  amount              numeric(12, 2) not null,
  period_month        date not null,
  transaction_date    date not null,
  payment_method      text,
  advance_id          uuid,
  reason              text,
  notes               text,
  client_reference    uuid not null,
  worker_status       text not null default 'pending',
  worker_note         text,
  worker_responded_at timestamptz,
  voided_at           timestamptz,
  void_reason         text,
  created_by          uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint uq_salary_transactions_employment_client_reference unique (employment_id, client_reference),
  constraint fk_salary_transactions_advance
    foreign key (advance_id, employment_id) references public.salary_advances (id, employment_id),
  constraint ck_salary_transactions_type_valid
    check (transaction_type in ('salary_payment', 'advance_deduction', 'bonus', 'adjustment')),
  constraint ck_salary_transactions_method_valid
    check (payment_method is null or payment_method in ('cash', 'upi', 'bank_transfer', 'cheque', 'other')),
  constraint ck_salary_transactions_period_first_of_month check (extract(day from period_month) = 1),
  constraint ck_salary_transactions_amount_limit check (abs(amount) <= 10000000),
  -- Rules per transaction type.
  constraint ck_salary_transactions_type_rules check (
       (transaction_type = 'salary_payment'
          and amount > 0 and payment_method is not null and advance_id is null)
    or (transaction_type = 'advance_deduction'
          and amount > 0 and payment_method is null and advance_id is not null)
    or (transaction_type = 'bonus'
          and amount > 0 and advance_id is null and reason is not null)
    or (transaction_type = 'adjustment'
          and amount <> 0 and payment_method is null and advance_id is null and reason is not null)
  ),
  constraint ck_salary_transactions_worker_status_valid
    check (worker_status in ('pending', 'acknowledged', 'disputed')),
  constraint ck_salary_transactions_reason_length check (reason is null or length(reason) <= 300),
  constraint ck_salary_transactions_notes_length check (notes is null or length(notes) <= 500),
  constraint ck_salary_transactions_worker_note_length check (worker_note is null or length(worker_note) <= 500),
  constraint ck_salary_transactions_void_consistency check ((voided_at is null) = (void_reason is null)),
  constraint ck_salary_transactions_void_reason_length check (void_reason is null or length(void_reason) <= 500)
);

-- An advance can be deducted at most once per salary month (voided rows excluded).
create unique index uq_salary_transactions_advance_once_per_month
  on public.salary_transactions (advance_id, period_month)
  where transaction_type = 'advance_deduction' and voided_at is null;
create index ix_salary_transactions_employment_period
  on public.salary_transactions (employment_id, period_month);
create index ix_salary_transactions_advance on public.salary_transactions (advance_id);

create trigger trg_salary_transactions_updated_at
  before update on public.salary_transactions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- History protection. Financial facts cannot be rewritten, by anyone,
-- including the backend: only status fields (worker response, void, advance
-- status) may change, and a voided record cannot be un-voided.
-- ---------------------------------------------------------------------------
create schema if not exists private;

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
        new.created_by, new.created_at)
       is distinct from
       (old.employment_id, old.transaction_type, old.amount, old.period_month, old.transaction_date,
        old.payment_method, old.advance_id, old.reason, old.notes, old.client_reference,
        old.created_by, old.created_at) then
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

revoke execute on function private.salary_record_guard() from public;

create trigger trg_salary_arrangements_guard
  before update on public.salary_arrangements
  for each row execute function private.salary_record_guard();
create trigger trg_salary_advances_guard
  before update on public.salary_advances
  for each row execute function private.salary_record_guard();
create trigger trg_salary_transactions_guard
  before update on public.salary_transactions
  for each row execute function private.salary_record_guard();

commit;
