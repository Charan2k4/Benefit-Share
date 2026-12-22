-- =============================================================================
-- Distributed HR - 0002 Row Level Security and privileges
-- =============================================================================
-- Apply in the Supabase SQL Editor AFTER database/migrations/0001_initial_schema.sql.
--
-- Why this matters even though the app talks to FastAPI:
-- The browser holds the Supabase anon key (it is public by design). Without
-- these rules, anyone could call Supabase's auto-generated REST API directly
-- and read or modify tables. This script makes the database deny by default:
--
-- 1. RLS is enabled on every table. With RLS on and no matching policy, a row
--    is invisible and cannot be changed.
-- 2. All table privileges are revoked from the `anon` and `authenticated`
--    roles, then only narrow, column-level grants are added back.
-- 3. Small policies allow a signed-in user to read their OWN rows and update
--    only harmless columns of their own profile. Role, account status, email
--    and verification status can never be changed through the public API.
-- 4. Invitations have no policies at all: only the backend can touch them.
--
-- The FastAPI backend connects as the `postgres` database role, which bypasses
-- RLS; it enforces its own authorization in Python (see backend/app/api/deps.py).
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Deny by default
-- ---------------------------------------------------------------------------
alter table public.profiles            enable row level security;
alter table public.worker_profiles     enable row level security;
alter table public.employer_profiles   enable row level security;
alter table public.societies           enable row level security;
alter table public.society_members     enable row level security;
alter table public.society_invitations enable row level security;

revoke all on table
  public.profiles, public.worker_profiles, public.employer_profiles,
  public.societies, public.society_members, public.society_invitations
from anon, authenticated;

-- Supabase grants new tables to anon/authenticated by default. Stop that for
-- tables created later by `postgres`, so future modules also start locked.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;

-- The trigger helper is not something API users should call.
revoke execute on function public.set_updated_at() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Helper functions in a schema that the REST API does not expose
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Is the current user an active admin of the given society?
-- SECURITY DEFINER lets the check read society_members without recursive RLS.
create or replace function private.is_society_admin(target_society uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.society_members m
    where m.society_id = target_society
      and m.user_id = (select auth.uid())
      and m.membership_role = 'admin'
      and m.status = 'active'
  );
$$;

revoke execute on function private.is_society_admin(uuid) from public, anon;
grant execute on function private.is_society_admin(uuid) to authenticated;

-- Last line of defence: even if a grant is added by mistake later, API users
-- can never change identity or authorization columns.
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
  ) then
    raise exception 'Changing id, role, account status or email is not allowed'
      using errcode = '42501';  -- insufficient_privilege
  end if;
  return new;
end;
$$;

create trigger trg_profiles_protect_columns
  before update on public.profiles
  for each row execute function private.protect_profile_columns();

create or replace function private.protect_worker_verification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and (
       new.verification_status is distinct from old.verification_status
    or new.user_id is distinct from old.user_id
    or new.role is distinct from old.role
  ) then
    raise exception 'Changing verification status is not allowed'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger trg_worker_profiles_protect_columns
  before update on public.worker_profiles
  for each row execute function private.protect_worker_verification();

-- ---------------------------------------------------------------------------
-- 3. profiles: read own row; update own name / phone / language only
-- ---------------------------------------------------------------------------
grant select on public.profiles to authenticated;
grant update (full_name, phone, preferred_language) on public.profiles to authenticated;

create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- No INSERT or DELETE policy: profiles are created only by the backend during
-- onboarding, which is where roles are assigned.

-- ---------------------------------------------------------------------------
-- 4. worker_profiles: read own row; update descriptive fields only
-- ---------------------------------------------------------------------------
grant select on public.worker_profiles to authenticated;
grant update (general_location, profile_information) on public.worker_profiles to authenticated;

create policy worker_profiles_select_own on public.worker_profiles
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy worker_profiles_update_own on public.worker_profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 5. employer_profiles: read own row; update descriptive fields only
--    (society affiliation is changed through the backend, which validates it)
-- ---------------------------------------------------------------------------
grant select on public.employer_profiles to authenticated;
grant update (household_address, additional_information) on public.employer_profiles to authenticated;

create policy employer_profiles_select_own on public.employer_profiles
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy employer_profiles_update_own on public.employer_profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 6. societies: visible only to that society's admins (read-only via API)
-- ---------------------------------------------------------------------------
grant select on public.societies to authenticated;

create policy societies_select_for_admins on public.societies
  for select to authenticated
  using ((select private.is_society_admin(id)));

-- ---------------------------------------------------------------------------
-- 7. society_members: a user sees their own memberships; admins see their
--    society's membership list. No direct writes through the API.
-- ---------------------------------------------------------------------------
grant select on public.society_members to authenticated;

create policy society_members_select_own_or_admin on public.society_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_society_admin(society_id))
  );

-- ---------------------------------------------------------------------------
-- 8. society_invitations: no grants, no policies -> completely inaccessible to
--    anon and authenticated users. Only the backend can create or read them.
-- ---------------------------------------------------------------------------

commit;
