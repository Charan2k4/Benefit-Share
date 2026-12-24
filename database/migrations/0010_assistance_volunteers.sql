-- =============================================================================
-- BenefitShare - 0010 Help with money and volunteers for papers (milestone 8)
-- =============================================================================
-- Apply AFTER database/migrations/0009_schemes_money_plan_passport.sql.
-- Additive: no table is dropped and no existing record is changed.
--
-- Help with money
-- * assistance_requests: a worker asks for an amount.
-- * assistance_recipients: the households the worker chose. Nobody else sees it.
-- * assistance_pledges: what a household promises. Voluntary, never a debt. A new
--   promise closes the old one, so the history stays.
-- * assistance_contributions: money that was really given. Never part of the
--   salary: no salary table refers to it. Like salary records it is never edited
--   or deleted, only cancelled with a reason, and the worker can disagree.
--
-- Help with papers
-- * volunteer_profiles / _skills / _areas: people of any role who offer to help.
--   The BenefitShare team checks them first (python -m app.cli approve-volunteer).
-- * paper_help_requests: a worker needs help with papers or forms.
-- * volunteer_matches: a volunteer offers, the worker decides. Names and phone
--   numbers are shown only after the worker said yes.
--
-- Times are a bit mask: weekday morning 1, afternoon 2, evening 4; weekend
-- morning 8, afternoon 16, evening 32. In a request, 0 means "any time".
--
-- The browser roles get no rights at all: only the backend reads these tables.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Help with money
-- ---------------------------------------------------------------------------
create table public.assistance_requests (
  id               uuid primary key default gen_random_uuid(),
  worker_id        uuid not null references public.worker_profiles (user_id) on delete cascade,
  purpose          text not null,
  amount           numeric(12, 2) not null,
  message          text,
  needed_by        date,
  status           text not null default 'open',
  closed_at        timestamptz,
  client_reference uuid not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  constraint uq_assistance_requests_client_reference unique (worker_id, client_reference),
  constraint ck_assistance_requests_purpose_valid
    check (purpose in ('health', 'school', 'rent', 'family', 'insurance', 'pension', 'other')),
  constraint ck_assistance_requests_amount_range check (amount > 0 and amount <= 10000000),
  constraint ck_assistance_requests_message_length check (message is null or length(message) <= 500),
  constraint ck_assistance_requests_status_valid check (status in ('open', 'closed')),
  constraint ck_assistance_requests_closed_consistency check ((status = 'closed') = (closed_at is not null))
);

create index ix_assistance_requests_worker_id on public.assistance_requests (worker_id);

create trigger trg_assistance_requests_updated_at
  before update on public.assistance_requests
  for each row execute function public.set_updated_at();

create table public.assistance_recipients (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.assistance_requests (id) on delete cascade,
  employer_id uuid not null references public.employer_profiles (user_id) on delete cascade,
  declined_at timestamptz,                           -- the household cannot help
  removed_at  timestamptz,                           -- the worker took the request back, or the work ended
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint uq_assistance_recipients_request_employer unique (request_id, employer_id)
);

create index ix_assistance_recipients_employer_id on public.assistance_recipients (employer_id);

create trigger trg_assistance_recipients_updated_at
  before update on public.assistance_recipients
  for each row execute function public.set_updated_at();

create table public.assistance_pledges (
  id           uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.assistance_recipients (id) on delete cascade,
  amount       numeric(12, 2) not null,
  note         text,
  closed_at    timestamptz,                          -- taken back, or replaced by a new promise
  created_at   timestamptz not null default now(),

  -- Lets a contribution prove that it belongs to a promise of the same household.
  constraint uq_assistance_pledges_id_recipient unique (id, recipient_id),
  constraint ck_assistance_pledges_amount_range check (amount > 0 and amount <= 10000000),
  constraint ck_assistance_pledges_note_length check (note is null or length(note) <= 300)
);

create index ix_assistance_pledges_recipient_id on public.assistance_pledges (recipient_id);
create unique index uq_assistance_pledges_one_open
  on public.assistance_pledges (recipient_id) where closed_at is null;

-- A promise is never rewritten: close it and make a new one.
create trigger trg_assistance_pledges_no_update
  before update of recipient_id, amount, note, created_at on public.assistance_pledges
  for each row execute function private.no_update();

create table public.assistance_contributions (
  id                  uuid primary key default gen_random_uuid(),
  recipient_id        uuid not null references public.assistance_recipients (id) on delete cascade,
  pledge_id           uuid,                          -- null: given without a promise before
  amount              numeric(12, 2) not null,
  given_on            date not null,
  payment_method      text not null,
  note                text,
  -- Made once per form, so a double tap never records the same money twice.
  client_reference    uuid not null,
  worker_status       text not null default 'pending',
  worker_note         text,
  worker_responded_at timestamptz,
  voided_at           timestamptz,
  void_reason         text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint fk_assistance_contributions_pledge foreign key (pledge_id, recipient_id)
    references public.assistance_pledges (id, recipient_id) on delete cascade,
  constraint uq_assistance_contributions_client_reference unique (recipient_id, client_reference),
  constraint ck_assistance_contributions_amount_range check (amount > 0 and amount <= 10000000),
  constraint ck_assistance_contributions_method_valid
    check (payment_method in ('cash', 'upi', 'bank_transfer', 'cheque', 'other')),
  constraint ck_assistance_contributions_note_length check (note is null or length(note) <= 300),
  constraint ck_assistance_contributions_worker_status_valid
    check (worker_status in ('pending', 'acknowledged', 'disputed')),
  constraint ck_assistance_contributions_worker_note_length check (worker_note is null or length(worker_note) <= 500),
  constraint ck_assistance_contributions_void_consistency check ((voided_at is null) = (void_reason is null)),
  constraint ck_assistance_contributions_void_reason_length check (void_reason is null or length(void_reason) <= 500)
);

create index ix_assistance_contributions_pledge_id on public.assistance_contributions (pledge_id);

-- Money that was given cannot be rewritten by anyone, including the backend.
create or replace function private.contribution_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.voided_at is not null then
    raise exception 'A cancelled contribution cannot be changed.' using errcode = '42501';
  end if;
  if (new.recipient_id, new.pledge_id, new.amount, new.given_on, new.payment_method, new.note,
      new.client_reference, new.created_at)
     is distinct from
     (old.recipient_id, old.pledge_id, old.amount, old.given_on, old.payment_method, old.note,
      old.client_reference, old.created_at) then
    raise exception 'A recorded contribution cannot be changed. Cancel it and record a new one.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function private.contribution_guard() from public;

create trigger trg_assistance_contributions_guard
  before update on public.assistance_contributions
  for each row execute function private.contribution_guard();
create trigger trg_assistance_contributions_updated_at
  before update on public.assistance_contributions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Volunteers
-- ---------------------------------------------------------------------------
create table public.volunteer_profiles (
  user_id         uuid primary key references public.profiles (id) on delete cascade,
  status          text not null default 'pending',
  contact_phone   text not null,                     -- shown to a worker only after that worker said yes
  city            text not null,
  times           smallint not null,                 -- when the volunteer has time (see the top)
  about           text,
  decided_at      timestamptz,                       -- the BenefitShare team's decision
  decision_reason text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint ck_volunteer_profiles_status_valid
    check (status in ('pending', 'active', 'paused', 'rejected', 'stopped')),
  constraint ck_volunteer_profiles_decision_consistency check ((status = 'pending') = (decided_at is null)),
  constraint ck_volunteer_profiles_phone_format check (contact_phone ~ '^\+[1-9][0-9]{7,14}$'),
  constraint ck_volunteer_profiles_city_length check (length(city) between 2 and 100),
  constraint ck_volunteer_profiles_times_range check (times between 1 and 63),
  constraint ck_volunteer_profiles_about_length check (about is null or length(about) <= 300)
);

create index ix_volunteer_profiles_status on public.volunteer_profiles (status);

create trigger trg_volunteer_profiles_updated_at
  before update on public.volunteer_profiles
  for each row execute function public.set_updated_at();

create table public.volunteer_skills (
  volunteer_id uuid not null references public.volunteer_profiles (user_id) on delete cascade,
  kind         text not null,

  constraint pk_volunteer_skills primary key (volunteer_id, kind),
  constraint ck_volunteer_skills_kind_valid check (
    kind in ('identity_papers', 'bank', 'ration_card', 'scheme', 'health_papers', 'school_papers', 'letters', 'other')
  )
);

create index ix_volunteer_skills_kind on public.volunteer_skills (kind);

create table public.volunteer_areas (
  volunteer_id uuid not null references public.volunteer_profiles (user_id) on delete cascade,
  area         text not null,

  constraint pk_volunteer_areas primary key (volunteer_id, area),
  constraint ck_volunteer_areas_area_length check (length(area) between 2 and 80)
);

create table public.paper_help_requests (
  id         uuid primary key default gen_random_uuid(),
  worker_id  uuid not null references public.worker_profiles (user_id) on delete cascade,
  kind       text not null,
  details    text,                                   -- volunteers nearby can read this
  city       text not null,
  area       text,
  times      smallint not null default 0,            -- 0: any time
  status     text not null default 'open',
  closed_at  timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint ck_paper_help_requests_kind_valid check (
    kind in ('identity_papers', 'bank', 'ration_card', 'scheme', 'health_papers', 'school_papers', 'letters', 'other')
  ),
  constraint ck_paper_help_requests_details_length check (details is null or length(details) <= 500),
  constraint ck_paper_help_requests_city_length check (length(city) between 2 and 100),
  constraint ck_paper_help_requests_area_length check (area is null or length(area) between 1 and 80),
  constraint ck_paper_help_requests_times_range check (times between 0 and 63),
  constraint ck_paper_help_requests_status_valid check (status in ('open', 'matched', 'done', 'cancelled')),
  constraint ck_paper_help_requests_closed_consistency
    check ((status in ('done', 'cancelled')) = (closed_at is not null))
);

create index ix_paper_help_requests_worker_id on public.paper_help_requests (worker_id);
create index ix_paper_help_requests_status_kind on public.paper_help_requests (status, kind);

create trigger trg_paper_help_requests_updated_at
  before update on public.paper_help_requests
  for each row execute function public.set_updated_at();

create table public.volunteer_matches (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references public.paper_help_requests (id) on delete cascade,
  volunteer_id uuid not null references public.volunteer_profiles (user_id) on delete cascade,
  -- offered -> accepted -> done, or: declined / ended by the worker, withdrawn by the volunteer
  status       text not null default 'offered',
  message      text,                                 -- from the volunteer to the worker
  accepted_at  timestamptz,
  closed_at    timestamptz,
  close_reason text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint ck_volunteer_matches_status_valid
    check (status in ('offered', 'accepted', 'declined', 'withdrawn', 'ended', 'done')),
  constraint ck_volunteer_matches_closed_consistency
    check ((status in ('offered', 'accepted')) = (closed_at is null)),
  constraint ck_volunteer_matches_message_length check (message is null or length(message) <= 300),
  constraint ck_volunteer_matches_close_reason_length check (close_reason is null or length(close_reason) <= 300)
);

-- One offer per volunteer at a time, and never two volunteers with the worker's number.
create unique index uq_volunteer_matches_open_offer
  on public.volunteer_matches (request_id, volunteer_id) where status in ('offered', 'accepted');
create unique index uq_volunteer_matches_one_accepted
  on public.volunteer_matches (request_id) where status = 'accepted';
create index ix_volunteer_matches_volunteer_id on public.volunteer_matches (volunteer_id);

create trigger trg_volunteer_matches_updated_at
  before update on public.volunteer_matches
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security: no policy and no rights, so only the backend has access
-- ---------------------------------------------------------------------------
alter table public.assistance_requests      enable row level security;
alter table public.assistance_recipients    enable row level security;
alter table public.assistance_pledges       enable row level security;
alter table public.assistance_contributions enable row level security;
alter table public.volunteer_profiles       enable row level security;
alter table public.volunteer_skills         enable row level security;
alter table public.volunteer_areas          enable row level security;
alter table public.paper_help_requests      enable row level security;
alter table public.volunteer_matches        enable row level security;

revoke all on table
  public.assistance_requests, public.assistance_recipients, public.assistance_pledges,
  public.assistance_contributions, public.volunteer_profiles, public.volunteer_skills, public.volunteer_areas,
  public.paper_help_requests, public.volunteer_matches
from anon, authenticated;

commit;
