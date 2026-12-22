-- =============================================================================
-- BenefitShare - 0005 Row Level Security for employment and salary (M4, M5)
-- =============================================================================
-- Apply AFTER database/migrations/0004_salary.sql.
--
-- Same model as 0002: deny by default, then narrow read-only access.
-- * The browser's publishable/anon key can never write these tables. All writes
--   go through FastAPI, which checks the caller's role and ownership.
-- * A signed-in user may READ:
--     - connection requests and employments where they are the worker or the employer;
--     - salary arrangements / advances / transactions of THOSE employments only;
--     - their own notifications.
-- * There is deliberately NO policy for society administrators: they can never
--   read salary, payment or advance records, even through the REST API.
-- * One employer can never see another employer's employments or money records,
--   because every policy is tied to the caller's own user id.
-- =============================================================================

begin;

alter table public.connection_requests enable row level security;
alter table public.employments         enable row level security;
alter table public.notifications       enable row level security;
alter table public.salary_arrangements enable row level security;
alter table public.salary_advances     enable row level security;
alter table public.salary_transactions enable row level security;

revoke all on table
  public.connection_requests, public.employments, public.notifications,
  public.salary_arrangements, public.salary_advances, public.salary_transactions
from anon, authenticated;

-- Is the current user the worker or the employer of this employment?
-- SECURITY DEFINER: reads employments without recursive RLS evaluation.
create or replace function private.is_employment_party(target_employment uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.employments e
    where e.id = target_employment
      and (e.worker_id = (select auth.uid()) or e.employer_id = (select auth.uid()))
  );
$$;

revoke execute on function private.is_employment_party(uuid) from public, anon;
grant execute on function private.is_employment_party(uuid) to authenticated;

-- connection_requests -------------------------------------------------------
grant select on public.connection_requests to authenticated;
create policy connection_requests_select_party on public.connection_requests
  for select to authenticated
  using (worker_id = (select auth.uid()) or employer_id = (select auth.uid()));

-- employments ----------------------------------------------------------------
grant select on public.employments to authenticated;
create policy employments_select_party on public.employments
  for select to authenticated
  using (worker_id = (select auth.uid()) or employer_id = (select auth.uid()));

-- notifications --------------------------------------------------------------
grant select on public.notifications to authenticated;
create policy notifications_select_own on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()));

-- salary records ---------------------------------------------------------------
grant select on public.salary_arrangements to authenticated;
create policy salary_arrangements_select_party on public.salary_arrangements
  for select to authenticated
  using (private.is_employment_party(employment_id));

grant select on public.salary_advances to authenticated;
create policy salary_advances_select_party on public.salary_advances
  for select to authenticated
  using (private.is_employment_party(employment_id));

grant select on public.salary_transactions to authenticated;
create policy salary_transactions_select_party on public.salary_transactions
  for select to authenticated
  using (private.is_employment_party(employment_id));

commit;
