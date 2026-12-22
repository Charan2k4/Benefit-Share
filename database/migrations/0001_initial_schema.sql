-- =============================================================================
-- Distributed HR - 0001 Initial schema (M1-M3: identity, profiles, societies)
-- =============================================================================
-- Apply in the Supabase SQL Editor BEFORE database/policies/0002_row_level_security.sql.
-- The whole script runs in one transaction: either everything is created or nothing.
--
-- Design notes
-- * profiles.id IS the Supabase auth user id (auth.users.id). Deleting the auth
--   user deletes the profile and, by cascade, the role-specific rows.
-- * Passwords are never stored here: Supabase Auth owns credentials.
-- * Roles are TEXT + CHECK constraints (easier to extend than Postgres ENUMs).
-- * worker_profiles / employer_profiles reference profiles(id, role), so the
--   database itself guarantees a worker row always belongs to a 'worker'.
-- * No salary, attendance, leave or welfare tables in this cycle.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at current on every UPDATE
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles: one row per application user
-- ---------------------------------------------------------------------------
create table public.profiles (
  id                 uuid primary key references auth.users (id) on delete cascade,
  full_name          text not null,
  email              text not null,
  phone              text,
  preferred_language text not null default 'en',
  role               text not null,
  account_status     text not null default 'active',
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  constraint ck_profiles_role_valid
    check (role in ('worker', 'employer', 'society_admin')),
  constraint ck_profiles_account_status_valid
    check (account_status in ('active', 'suspended', 'deactivated')),
  constraint ck_profiles_preferred_language_valid
    check (preferred_language in ('en', 'hi', 'te', 'ta', 'kn', 'mr', 'bn')),
  constraint ck_profiles_full_name_length
    check (length(full_name) between 2 and 100),
  constraint ck_profiles_email_lowercase
    check (email = lower(email)),
  constraint ck_profiles_phone_format
    check (phone is null or phone ~ '^\+?[0-9]{10,15}$'),
  constraint uq_profiles_id_role unique (id, role)
);

create unique index uq_profiles_email on public.profiles (email);
create index ix_profiles_role on public.profiles (role);

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

comment on table public.profiles is 'Application profile per Supabase auth user. role is assigned only by the backend.';

-- ---------------------------------------------------------------------------
-- societies
-- ---------------------------------------------------------------------------
create table public.societies (
  id           uuid primary key default gen_random_uuid(),
  society_name text not null,
  address      text not null,
  city         text not null,
  state        text not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint ck_societies_society_name_length check (length(society_name) between 2 and 150),
  constraint ck_societies_address_length check (length(address) between 2 and 300),
  constraint ck_societies_city_length check (length(city) between 2 and 100),
  constraint ck_societies_state_length check (length(state) between 2 and 100)
);

-- The same society name may exist in different cities, but not twice in one city.
create unique index uq_societies_name_city on public.societies (lower(society_name), lower(city));

create trigger trg_societies_updated_at
  before update on public.societies
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- worker_profiles: worker-specific details (1:1 with profiles)
-- ---------------------------------------------------------------------------
create table public.worker_profiles (
  user_id             uuid primary key,
  role                text not null default 'worker',
  general_location    text,
  profile_information text,
  verification_status text not null default 'unverified',
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint fk_worker_profiles_profile
    foreign key (user_id, role) references public.profiles (id, role) on delete cascade,
  constraint ck_worker_profiles_role_is_worker check (role = 'worker'),
  constraint ck_worker_profiles_verification_valid
    check (verification_status in ('unverified', 'pending', 'verified', 'rejected')),
  constraint ck_worker_profiles_general_location_length
    check (general_location is null or length(general_location) <= 120),
  constraint ck_worker_profiles_profile_information_length
    check (profile_information is null or length(profile_information) <= 1000)
);

create trigger trg_worker_profiles_updated_at
  before update on public.worker_profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- employer_profiles: household details (1:1 with profiles)
-- ---------------------------------------------------------------------------
create table public.employer_profiles (
  user_id                uuid primary key,
  role                   text not null default 'employer',
  household_address      text,
  society_id             uuid references public.societies (id) on delete set null,
  additional_information text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),

  constraint fk_employer_profiles_profile
    foreign key (user_id, role) references public.profiles (id, role) on delete cascade,
  constraint ck_employer_profiles_role_is_employer check (role = 'employer'),
  constraint ck_employer_profiles_household_address_length
    check (household_address is null or length(household_address) <= 300),
  constraint ck_employer_profiles_additional_information_length
    check (additional_information is null or length(additional_information) <= 1000)
);

create index ix_employer_profiles_society_id on public.employer_profiles (society_id);

create trigger trg_employer_profiles_updated_at
  before update on public.employer_profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- society_members: links users to a society (admins now; workers/staff in M9)
-- ---------------------------------------------------------------------------
create table public.society_members (
  id              uuid primary key default gen_random_uuid(),
  society_id      uuid not null references public.societies (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  membership_role text not null,
  status          text not null default 'active',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint uq_society_members_society_user unique (society_id, user_id),
  constraint ck_society_members_membership_role_valid
    check (membership_role in ('admin', 'worker', 'housekeeping_staff')),
  constraint ck_society_members_status_valid
    check (status in ('pending', 'active', 'inactive'))
);

create index ix_society_members_society_id on public.society_members (society_id);
create index ix_society_members_user_id on public.society_members (user_id);
-- In this version a society admin manages exactly one society.
create unique index uq_society_members_one_admin_society
  on public.society_members (user_id) where membership_role = 'admin';

create trigger trg_society_members_updated_at
  before update on public.society_members
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- society_invitations: single-use, expiring invitations for society admins
-- Only the SHA-256 hash of the token is stored.
-- ---------------------------------------------------------------------------
create table public.society_invitations (
  id                    uuid primary key default gen_random_uuid(),
  society_id            uuid not null references public.societies (id) on delete cascade,
  invitation_token_hash text not null,
  invited_email         text not null,
  expires_at            timestamptz not null,
  used_at               timestamptz,
  used_by               uuid references public.profiles (id) on delete set null,
  revoked_at            timestamptz,
  created_by            uuid references public.profiles (id) on delete set null,
  created_at            timestamptz not null default now(),

  constraint uq_society_invitations_invitation_token_hash unique (invitation_token_hash),
  constraint ck_society_invitations_token_hash_format check (invitation_token_hash ~ '^[0-9a-f]{64}$'),
  constraint ck_society_invitations_email_lowercase check (invited_email = lower(invited_email)),
  constraint ck_society_invitations_expiry_after_creation check (expires_at > created_at),
  constraint ck_society_invitations_used_consistency
    check ((used_at is null and used_by is null) or used_at is not null)
);

create index ix_society_invitations_society_id on public.society_invitations (society_id);
create index ix_society_invitations_invited_email on public.society_invitations (invited_email);

commit;
