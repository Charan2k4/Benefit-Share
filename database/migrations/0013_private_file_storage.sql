-- =============================================================================
-- BenefitShare - 0013 Private storage for copies of papers
-- =============================================================================
-- Apply AFTER database/migrations/0012_shared_records_and_consent.sql.
-- Additive: creates one private bucket and its access rules.
--
-- * The bucket "worker-files" is private: there are no public addresses. A file
--   is opened with an address that works for one minute.
-- * A worker can add, open and delete files in the folder with their own id.
-- * Somebody else can open a file only while the worker shares it with them
--   (public.file_shares). Taking the permission back works at once.
-- * Nobody can list or open anything else, and files are never overwritten.
--
-- If the storage schema does not exist (a plain PostgreSQL), this file does nothing.
-- =============================================================================

begin;

create or replace function private.may_open_file(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.worker_files f
    join public.file_shares s on s.file_id = f.id
    join public.profiles reader on reader.id = s.shared_with
    where f.path = object_name
      and f.removed_at is null
      and s.revoked_at is null
      and s.shared_with = (select auth.uid())
      and reader.account_status = 'active'
  )
$$;

revoke execute on function private.may_open_file(text) from public;
grant execute on function private.may_open_file(text) to authenticated;

do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'No storage schema: private file storage was not set up.';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values (
    'worker-files', 'worker-files', false, 5242880,
    array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
  )
  on conflict (id) do update
    set public = false,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

  execute $policy$
    create policy worker_files_add_own on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'worker-files'
        and split_part(name, '/', 1) = (select auth.uid())::text
        and exists (
          select 1 from public.worker_profiles w where w.user_id = (select auth.uid())
        )
      )
  $policy$;

  execute $policy$
    create policy worker_files_open on storage.objects
      for select to authenticated
      using (
        bucket_id = 'worker-files'
        and (split_part(name, '/', 1) = (select auth.uid())::text or private.may_open_file(name))
      )
  $policy$;

  execute $policy$
    create policy worker_files_delete_own on storage.objects
      for delete to authenticated
      using (bucket_id = 'worker-files' and split_part(name, '/', 1) = (select auth.uid())::text)
  $policy$;
end
$$;

commit;
