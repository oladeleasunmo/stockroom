-- Stockroom SaaS Storage Migration: Profile Avatar Bucket & Owner-Scoped Policies
-- Target: PostgreSQL 15+ / Supabase Storage
-- Depends on: 20261128000001_initial_schema.sql,
--             20261205000002_harden_profiles_update_protection.sql
-- Description:
--   1. Idempotently creates the dedicated public 'avatars' bucket with a 2 MiB
--      file size limit and MIME allowlist restricted to JPEG, PNG, and WebP.
--   2. Adds Stockroom-scoped storage.objects RLS policies allowing public reads
--      from the 'avatars' bucket while restricting authenticated uploads,
--      updates, and deletes exclusively to the caller's own '<auth.uid()>/<filename>'
--      folder as an active member actor.
--   3. Preserves all existing storage policies and unrelated tables.

begin;

-- ============================================================================
-- 1. DEDICATED AVATARS BUCKET (2 MiB, JPEG / PNG / WebP, Public Read)
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- ============================================================================
-- 2. AVATAR STORAGE OBJECT RLS POLICIES (Own Folder: <auth.uid()>/<filename>)
-- ============================================================================

drop policy if exists "Stockroom avatars are publicly readable" on storage.objects;
create policy "Stockroom avatars are publicly readable"
  on storage.objects for select
  using (bucket_id = 'avatars');

drop policy if exists "Authenticated users can upload their own Stockroom avatar" on storage.objects;
create policy "Authenticated users can upload their own Stockroom avatar"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and auth.uid() is not null
    and public.current_actor_type() = 'member'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = auth.uid()::text
    and length(btrim(storage.filename(name))) > 0
  );

drop policy if exists "Authenticated users can update their own Stockroom avatar" on storage.objects;
create policy "Authenticated users can update their own Stockroom avatar"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and auth.uid() is not null
    and public.current_actor_type() = 'member'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = auth.uid()::text
    and length(btrim(storage.filename(name))) > 0
  )
  with check (
    bucket_id = 'avatars'
    and auth.uid() is not null
    and public.current_actor_type() = 'member'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = auth.uid()::text
    and length(btrim(storage.filename(name))) > 0
  );

drop policy if exists "Authenticated users can delete their own Stockroom avatar" on storage.objects;
create policy "Authenticated users can delete their own Stockroom avatar"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and auth.uid() is not null
    and public.current_actor_type() = 'member'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = auth.uid()::text
    and length(btrim(storage.filename(name))) > 0
  );

commit;
