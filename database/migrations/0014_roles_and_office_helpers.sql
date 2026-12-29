-- =============================================================================
-- BenefitShare - 0014 Operator, office helper and volunteer accounts
-- =============================================================================
-- Apply AFTER database/migrations/0013_private_file_storage.sql.
-- Additive: no existing row is changed or removed.
--
-- * Three roles are added:
--     operator        the BenefitShare team. Created only by
--                     `python -m app.cli create-operator`, never by the website.
--     society_helper  somebody who helps in a society's office. Invited by a
--                     society administrator, who approves them and chooses what
--                     they may do.
--     volunteer       somebody who joined only to help workers with papers.
--                     Accounts of other roles can still volunteer, as before.
-- * society_helpers holds the invitation and what became of it. Only a SHA-256
--   hash of the invitation token is stored.
-- * The browser roles get no rights at all: only the backend reads the table.
-- =============================================================================

begin;

alter table public.profiles drop constraint ck_profiles_role_valid;
alter table public.profiles
  add constraint ck_profiles_role_valid
    check (role in (
      'worker', 'employer', 'society_admin', 'staffing_agency', 'society_helper', 'volunteer', 'operator'
    ));

create table public.society_helpers (
  id                    uuid primary key default gen_random_uuid(),
  society_id            uuid not null references public.societies (id) on delete cascade,
  user_id               uuid references public.profiles (id) on delete cascade,
  invited_name          text not null,
  invited_email         text not null,
  invitation_token_hash text not null,
  expires_at            timestamptz not null,
  -- invited: the link was not used yet; pending: they joined and wait for the administrator
  status                text not null default 'invited',
  can_homes             boolean not null default false,
  can_workers           boolean not null default false,
  can_report            boolean not null default false,
  invited_by            uuid references public.profiles (id) on delete set null,
  accepted_at           timestamptz,
  decided_by            uuid references public.profiles (id) on delete set null,
  decided_at            timestamptz,
  decision_note         text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),

  constraint uq_society_helpers_invitation_token_hash unique (invitation_token_hash),
  constraint ck_society_helpers_status_valid
    check (status in ('invited', 'pending', 'active', 'rejected', 'revoked')),
  constraint ck_society_helpers_invited_name_length check (length(invited_name) between 2 and 100),
  constraint ck_society_helpers_note_length check (decision_note is null or length(decision_note) <= 500),
  -- Nobody can work for a society without an account, and an unused invitation belongs to nobody.
  constraint ck_society_helpers_user_consistency
    check ((status <> 'invited' or user_id is null) and (status not in ('pending', 'active') or user_id is not null)),
  -- Who is active was approved by somebody at a known time.
  constraint ck_society_helpers_decision_consistency
    check (status not in ('active', 'rejected', 'revoked') or decided_at is not null)
);

create unique index uq_society_helpers_one_open_invitation
  on public.society_helpers (society_id, invited_email) where status in ('invited', 'pending', 'active');
create unique index uq_society_helpers_one_society
  on public.society_helpers (user_id) where status in ('pending', 'active');
create index ix_society_helpers_user_id on public.society_helpers (user_id);

create trigger trg_society_helpers_updated_at
  before update on public.society_helpers
  for each row execute function public.set_updated_at();

-- For the operator's history page.
create index ix_audit_logs_actor on public.audit_logs (actor_role, created_at desc);

alter table public.society_helpers enable row level security;
revoke all on table public.society_helpers from anon, authenticated;

commit;
