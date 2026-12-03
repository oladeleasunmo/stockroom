-- Stockroom SaaS Security Remediation Migration: Harden Profiles Updates (QA Phase A)
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 20261128000001_initial_schema.sql,
--             20261129000002_workspace_onboarding_foundation.sql,
--             20261204000003_staff_permissions_reconciliation.sql
-- Description:
--   1. Restricts direct client UPDATE privileges on public.profiles exclusively to
--      (full_name, avatar_url) and revokes client INSERT/DELETE privileges.
--   2. Adds explicit fail-closed INSERT/DELETE RLS policies on public.profiles and
--      requires active member actor identity on self-profile updates.
--   3. Enforces a BEFORE UPDATE protection trigger blocking client mutations to id,
--      email, created_at, and client-supplied updated_at while validating full_name
--      and avatar_url and keeping server-managed updated_at authoritative.
--   4. Preserves existing profile SELECT reads and SECURITY DEFINER onboarding hooks.

begin;

-- ============================================================================
-- 1. PROFILE COLUMN PRIVILEGES (Allow Only full_name and avatar_url Updates)
-- ============================================================================

revoke insert, update, delete on public.profiles from public, anon, authenticated;

grant update (
  full_name,
  avatar_url
) on public.profiles to authenticated;

-- ============================================================================
-- 2. PROFILE RLS POLICY HARDENING
-- ============================================================================

drop policy if exists "Users can update their own profile" on public.profiles;

create policy "Users can update their own profile"
  on public.profiles for update
  using (
    public.current_actor_type() = 'member'
    and auth.uid() = id
  )
  with check (
    public.current_actor_type() = 'member'
    and auth.uid() = id
  );

drop policy if exists "No direct client insert on profiles" on public.profiles;

create policy "No direct client insert on profiles"
  on public.profiles for insert
  with check (false);

drop policy if exists "No direct client delete on profiles" on public.profiles;

create policy "No direct client delete on profiles"
  on public.profiles for delete
  using (false);

-- ============================================================================
-- 3. PROFILE UPDATE PROTECTION TRIGGER
-- ============================================================================
-- SECURITY INVOKER so current_user reflects direct client callers ('authenticated'
-- or 'anon') while allowing SECURITY DEFINER maintenance functions if needed.

create or replace function public.protect_profile_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'Profile ID is immutable.';
  end if;

  if new.created_at is distinct from old.created_at then
    raise exception 'Profile creation timestamp is immutable.';
  end if;

  if current_user in ('authenticated', 'anon') then
    if new.email is distinct from old.email then
      raise exception 'Profile email cannot be modified directly.';
    end if;

    if new.updated_at is distinct from old.updated_at then
      raise exception 'Profile updated_at is server-managed and cannot be modified directly.';
    end if;
  end if;

  new.full_name := btrim(coalesce(new.full_name, ''));
  if new.full_name = '' then
    raise exception 'Profile full_name cannot be empty.';
  end if;
  if char_length(new.full_name) > 120 then
    raise exception 'Profile full_name must be 120 characters or fewer.';
  end if;

  if new.avatar_url is distinct from old.avatar_url then
    new.avatar_url := nullif(btrim(coalesce(new.avatar_url, '')), '');
    if new.avatar_url is not null then
      if char_length(new.avatar_url) > 2048 then
        raise exception 'Profile avatar_url must be 2048 characters or fewer.';
      end if;
      if new.avatar_url !~* '^https?://' then
        raise exception 'Profile avatar_url must be an http:// or https:// URL.';
      end if;
    end if;
  end if;

  new.updated_at := now();

  return new;
end;
$$;

revoke all on function public.protect_profile_update() from public, anon, authenticated;

drop trigger if exists protect_profiles_before_update on public.profiles;
create trigger protect_profiles_before_update
  before update on public.profiles
  for each row execute function public.protect_profile_update();

notify pgrst, 'reload schema';

commit;
