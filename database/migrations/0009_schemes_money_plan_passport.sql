-- =============================================================================
-- BenefitShare - 0009 Government schemes, money plan, Employment Passport (milestone 7)
-- =============================================================================
-- Apply AFTER database/migrations/0008_attendance_leave_holidays.sql.
-- Then load the schemes:  python -m app.cli load-schemes   (from backend/)
-- Additive: no table is dropped and no existing record is changed.
--
-- * welfare_schemes / welfare_scheme_texts: government schemes, with the date on
--   which the facts were compared with the official pages. One row of texts per
--   language, so a new language needs no change of the schema.
-- * eligibility_answers: a worker's answers to the short questions. They only
--   lead to "this may suit you", never to an official decision.
-- * welfare_applications: what the worker wrote down about an application.
-- * worker_documents: which papers a worker has. No copies and no numbers.
-- * money_entries, savings_goals, savings_entries: the worker's own money plan.
--   Salary is not copied: it is read from the salary records.
-- * passport_shares: links to the Employment Passport that the worker made.
--
-- Everything about a worker in this file is private to that worker. The browser
-- roles get no rights at all: only the backend reads it, for the worker.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Government schemes
-- ---------------------------------------------------------------------------
create table public.welfare_schemes (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null,
  category         text not null,
  position         smallint not null,                -- order in the list
  official_url     text not null,
  apply_url        text,                             -- where to apply online, if possible
  phones           jsonb not null,                   -- helpline numbers
  sources          jsonb not null,                   -- official pages the facts come from
  last_verified_on date not null,
  needs_check      boolean not null default false,   -- something could not be confirmed officially
  rules            jsonb not null,                   -- one rule (or null) per text in "conditions"
  have_rule        jsonb,                            -- the worker already has it
  document_kinds   jsonb not null,                   -- one kind (or null) per text in "documents"
  active           boolean not null default true,    -- false: no longer in the data file
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  constraint uq_welfare_schemes_slug unique (slug),
  constraint ck_welfare_schemes_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint ck_welfare_schemes_category_valid check (
    category in ('worker_card', 'pension', 'insurance', 'health', 'family', 'food', 'home', 'savings')
  ),
  constraint ck_welfare_schemes_urls_secure
    check (official_url like 'https://%' and (apply_url is null or apply_url like 'https://%'))
);

create trigger trg_welfare_schemes_updated_at
  before update on public.welfare_schemes
  for each row execute function public.set_updated_at();

create table public.welfare_scheme_texts (
  scheme_id     uuid not null references public.welfare_schemes (id) on delete cascade,
  language      text not null,
  name          text not null,                       -- in everyday words
  official_name text not null,                       -- to ask for at an office
  purpose       text not null,
  benefits      jsonb not null,                      -- lists of short sentences
  conditions    jsonb not null,
  documents     jsonb not null,
  steps         jsonb not null,
  notes         jsonb not null,
  check_note    text,                                -- what the reader should check

  constraint pk_welfare_scheme_texts primary key (scheme_id, language),
  constraint ck_welfare_scheme_texts_language_valid
    check (language in ('en', 'hi', 'te', 'ta', 'kn', 'mr', 'bn')),
  constraint ck_welfare_scheme_texts_name_length check (length(name) between 2 and 120)
);

create table public.eligibility_answers (
  worker_id  uuid primary key references public.worker_profiles (user_id) on delete cascade,
  answers    jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_eligibility_answers_updated_at
  before update on public.eligibility_answers
  for each row execute function public.set_updated_at();

create table public.welfare_applications (
  id         uuid primary key default gen_random_uuid(),
  worker_id  uuid not null references public.worker_profiles (user_id) on delete cascade,
  scheme_id  uuid not null references public.welfare_schemes (id) on delete restrict,
  status     text not null,
  applied_on date,
  note       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint uq_welfare_applications_worker_scheme unique (worker_id, scheme_id),
  constraint ck_welfare_applications_status_valid check (status in ('planned', 'applied', 'approved', 'rejected')),
  constraint ck_welfare_applications_planned_has_no_date check (status <> 'planned' or applied_on is null),
  constraint ck_welfare_applications_note_length check (note is null or length(note) <= 300)
);

create index ix_welfare_applications_scheme_id on public.welfare_applications (scheme_id);

create trigger trg_welfare_applications_updated_at
  before update on public.welfare_applications
  for each row execute function public.set_updated_at();

-- A row means: the worker has this paper. Never a copy, never the number on it.
create table public.worker_documents (
  worker_id   uuid not null references public.worker_profiles (user_id) on delete cascade,
  kind        text not null,
  valid_until date,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint pk_worker_documents primary key (worker_id, kind),
  constraint ck_worker_documents_kind_valid check (
    kind in ('aadhaar', 'aadhaar_phone', 'pan', 'voter_id', 'address_proof', 'photo', 'bank_passbook',
             'ration_card', 'income_certificate', 'birth_certificate', 'mother_child_card', 'eshram_card')
  )
);

create trigger trg_worker_documents_updated_at
  before update on public.worker_documents
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Money plan
-- ---------------------------------------------------------------------------
create table public.money_entries (
  id               uuid primary key default gen_random_uuid(),
  worker_id        uuid not null references public.worker_profiles (user_id) on delete cascade,
  kind             text not null,
  category         text not null,
  amount           numeric(12, 2) not null,
  entry_date       date not null,
  note             text,
  -- Made once per form, so a double tap never writes the same money twice.
  client_reference uuid not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  constraint uq_money_entries_client_reference unique (worker_id, client_reference),
  constraint ck_money_entries_amount_positive check (amount > 0),
  constraint ck_money_entries_category_valid check (
    (kind = 'expense' and category in ('rent', 'food', 'school', 'health', 'travel', 'phone', 'bills', 'loan',
                                       'family', 'other'))
    or (kind = 'income' and category in ('other_work', 'family', 'government', 'other'))
  ),
  constraint ck_money_entries_note_length check (note is null or length(note) <= 200)
);

create index ix_money_entries_worker_date on public.money_entries (worker_id, entry_date);

create trigger trg_money_entries_updated_at
  before update on public.money_entries
  for each row execute function public.set_updated_at();

create table public.savings_goals (
  id            uuid primary key default gen_random_uuid(),
  worker_id     uuid not null references public.worker_profiles (user_id) on delete cascade,
  name          text not null,
  target_amount numeric(12, 2) not null,
  target_date   date,
  closed_at     timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  -- Lets savings_entries prove that goal and entry belong to the same worker.
  constraint uq_savings_goals_id_worker unique (id, worker_id),
  constraint ck_savings_goals_name_length check (length(name) between 2 and 60),
  constraint ck_savings_goals_target_positive check (target_amount > 0)
);

create index ix_savings_goals_worker_id on public.savings_goals (worker_id);

create trigger trg_savings_goals_updated_at
  before update on public.savings_goals
  for each row execute function public.set_updated_at();

create table public.savings_entries (
  id               uuid primary key default gen_random_uuid(),
  worker_id        uuid not null references public.worker_profiles (user_id) on delete cascade,
  goal_id          uuid,                             -- null: savings without a goal
  -- More than zero: put aside. Less than zero: taken out.
  amount           numeric(12, 2) not null,
  entry_date       date not null,
  client_reference uuid not null,
  created_at       timestamptz not null default now(),

  constraint fk_savings_entries_goal foreign key (goal_id, worker_id)
    references public.savings_goals (id, worker_id) on delete cascade,
  constraint uq_savings_entries_client_reference unique (worker_id, client_reference),
  constraint ck_savings_entries_amount_not_zero check (amount <> 0)
);

create index ix_savings_entries_worker_date on public.savings_entries (worker_id, entry_date);

-- ---------------------------------------------------------------------------
-- Employment Passport: links made by the worker
-- ---------------------------------------------------------------------------
create table public.passport_shares (
  id              uuid primary key default gen_random_uuid(),
  worker_id       uuid not null references public.worker_profiles (user_id) on delete cascade,
  -- Only a fingerprint of the link is kept, so nobody can rebuild it from the database.
  token_hash      text not null,
  shared_with     text,                              -- the worker's own note
  includes_salary boolean not null default false,
  expires_at      timestamptz not null,
  revoked_at      timestamptz,
  views           integer not null default 0,
  last_viewed_at  timestamptz,
  created_at      timestamptz not null default now(),

  constraint uq_passport_shares_token_hash unique (token_hash),
  constraint ck_passport_shares_shared_with_length check (shared_with is null or length(shared_with) <= 100),
  constraint ck_passport_shares_views_range check (views >= 0)
);

create index ix_passport_shares_worker_id on public.passport_shares (worker_id);

-- What a link shows and until when never changes: switch it off and make a new one.
create trigger trg_passport_shares_no_update
  before update of worker_id, token_hash, includes_salary, expires_at, created_at on public.passport_shares
  for each row execute function private.no_update();

-- ---------------------------------------------------------------------------
-- Row Level Security: no policy and no rights, so only the backend has access
-- ---------------------------------------------------------------------------
alter table public.welfare_schemes       enable row level security;
alter table public.welfare_scheme_texts  enable row level security;
alter table public.eligibility_answers   enable row level security;
alter table public.welfare_applications  enable row level security;
alter table public.worker_documents      enable row level security;
alter table public.money_entries         enable row level security;
alter table public.savings_goals         enable row level security;
alter table public.savings_entries       enable row level security;
alter table public.passport_shares       enable row level security;

revoke all on table
  public.welfare_schemes, public.welfare_scheme_texts, public.eligibility_answers, public.welfare_applications,
  public.worker_documents, public.money_entries, public.savings_goals, public.savings_entries,
  public.passport_shares
from anon, authenticated;

commit;
