-- Stockroom SaaS Follow-up Migration: Repair Workspace Invitation RPCs
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 20261128000001_initial_schema.sql,
--             20261129000002_workspace_onboarding_foundation.sql,
--             20261129000004_member_category_access_management.sql,
--             20261130000001_workspace_invitations.sql
-- Description: Restores the four workspace invitation SECURITY DEFINER RPCs
--              (create_workspace_invitation, list_workspace_invitations,
--              revoke_workspace_invitation, accept_workspace_invitation) with
--              extensions-qualified pgcrypto calls, mandatory auth.users email
--              confirmation verification, consistent <= now() expiration checks,
--              advisory locking, and hardened role/actor protections.

begin;

-- ============================================================================
-- 1. CREATE WORKSPACE INVITATION RPC
-- ============================================================================
create or replace function public.create_workspace_invitation(
  p_workspace_id uuid,
  p_email text,
  p_role text default 'staff',
  p_category_scope text default 'all',
  p_include_uncategorized boolean default false,
  p_category_ids uuid[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_normalized_email text;
  v_include_uncategorized boolean := coalesce(p_include_uncategorized, false);
  v_raw_token text;
  v_token_hash text;
  v_invitation_id uuid;
  v_cat_id uuid;
begin
  if v_user_id is null or public.current_actor_type() is distinct from 'member' then
    raise exception 'Unauthorized: Authentication is required to invite members.';
  end if;

  -- 1. Verify workspace and caller is active owner or admin
  if p_workspace_id is null or not public.has_workspace_role(p_workspace_id, array['owner', 'admin']) then
    raise exception 'Unauthorized: Only workspace owners and administrators can invite members.';
  end if;

  -- 2. Normalize & validate email
  v_normalized_email := lower(btrim(coalesce(p_email, '')));
  if v_normalized_email = '' or v_normalized_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' then
    raise exception 'Invalid email address specified for invitation.';
  end if;

  -- 3. Validate role (explicit NULL guard)
  if p_role is null or p_role not in ('admin', 'staff', 'viewer') then
    raise exception 'Invalid role specified for invitation. Allowed roles: admin, staff, viewer.';
  end if;

  -- Admins cannot invite owners or other admins unless owner
  if p_role = 'admin' and not public.has_workspace_role(p_workspace_id, array['owner']) then
    raise exception 'Unauthorized: Only workspace owners can invite other administrators.';
  end if;

  -- 4. Validate category scope & IDs (explicit NULL guard)
  if p_category_scope is null or p_category_scope not in ('all', 'restricted') then
    raise exception 'Invalid category scope specified.';
  end if;

  if p_category_scope = 'restricted' and p_category_ids is not null and array_length(p_category_ids, 1) > 0 then
    foreach v_cat_id in array p_category_ids loop
      if v_cat_id is null or not exists (
        select 1 from public.categories c
        where c.id = v_cat_id
          and c.workspace_id = p_workspace_id
      ) then
        raise exception 'Invalid category reference: category does not belong to this workspace.';
      end if;
    end loop;
  end if;

  -- 5. Prevent duplicate active invitations; retire any stale expired ones for the same email
  if exists (
    select 1
    from public.workspace_invitations wi
    where wi.workspace_id = p_workspace_id
      and lower(wi.email) = v_normalized_email
      and wi.accepted_at is null
      and wi.revoked_at is null
      and wi.expires_at > now()
  ) then
    raise exception 'An active pending invitation already exists for this email address in this workspace.';
  end if;

  update public.workspace_invitations
  set revoked_at = now()
  where workspace_id = p_workspace_id
    and lower(email) = v_normalized_email
    and accepted_at is null
    and revoked_at is null
    and expires_at <= now();

  -- 6. Generate secure token & SHA-256 hash using extensions schema
  v_raw_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_token_hash := encode(extensions.digest(v_raw_token, 'sha256'), 'hex');

  -- 7. Insert invitation record
  insert into public.workspace_invitations (
    workspace_id,
    email,
    role,
    category_scope,
    permissions,
    token_hash,
    invited_by,
    expires_at
  ) values (
    p_workspace_id,
    v_normalized_email,
    p_role,
    p_category_scope,
    jsonb_build_object('include_uncategorized', v_include_uncategorized),
    v_token_hash,
    v_user_id,
    now() + interval '7 days'
  )
  returning id into v_invitation_id;

  -- 8. Insert invitation category access if restricted
  if p_category_scope = 'restricted' and p_category_ids is not null and array_length(p_category_ids, 1) > 0 then
    foreach v_cat_id in array p_category_ids loop
      insert into public.invitation_category_access (
        invitation_id,
        category_id,
        workspace_id
      ) values (
        v_invitation_id,
        v_cat_id,
        p_workspace_id
      )
      on conflict do nothing;
    end loop;
  end if;

  return jsonb_build_object(
    'success', true,
    'invitation_id', v_invitation_id,
    'token', v_raw_token,
    'email', v_normalized_email,
    'role', p_role
  );
end;
$$;

revoke all on function public.create_workspace_invitation(uuid, text, text, text, boolean, uuid[]) from public, anon;
grant execute on function public.create_workspace_invitation(uuid, text, text, text, boolean, uuid[]) to authenticated;


-- ============================================================================
-- 2. LIST WORKSPACE INVITATIONS RPC
-- ============================================================================
create or replace function public.list_workspace_invitations(
  p_workspace_id uuid
)
returns table (
  invitation_id uuid,
  workspace_id uuid,
  email text,
  role text,
  category_scope text,
  include_uncategorized boolean,
  category_ids uuid[],
  status text,
  expires_at timestamptz,
  created_at timestamptz,
  invited_by_name text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or public.current_actor_type() is distinct from 'member' then
    raise exception 'Unauthorized: Authentication is required.';
  end if;

  if p_workspace_id is null or not public.has_workspace_role(p_workspace_id, array['owner', 'admin']) then
    raise exception 'Unauthorized: Only workspace owners and administrators can view invitations.';
  end if;

  return query
  select
    wi.id as invitation_id,
    wi.workspace_id,
    wi.email,
    wi.role,
    wi.category_scope,
    coalesce((wi.permissions ->> 'include_uncategorized')::boolean, false) as include_uncategorized,
    coalesce(array_agg(ica.category_id) filter (where ica.category_id is not null), '{}'::uuid[]) as category_ids,
    case
      when wi.accepted_at is not null then 'accepted'
      when wi.revoked_at is not null then 'revoked'
      when wi.expires_at <= now() then 'expired'
      else 'pending'
    end::text as status,
    wi.expires_at,
    wi.created_at,
    coalesce(nullif(btrim(p.full_name), ''), 'Workspace User') as invited_by_name
  from public.workspace_invitations wi
  left join public.profiles p on p.id = wi.invited_by
  left join public.invitation_category_access ica
    on ica.invitation_id = wi.id
   and ica.workspace_id = wi.workspace_id
  where wi.workspace_id = p_workspace_id
  group by
    wi.id,
    wi.workspace_id,
    wi.email,
    wi.role,
    wi.category_scope,
    wi.permissions,
    wi.token_hash,
    wi.invited_by,
    wi.expires_at,
    wi.accepted_at,
    wi.revoked_at,
    wi.created_at,
    p.full_name
  order by wi.created_at desc;
end;
$$;

revoke all on function public.list_workspace_invitations(uuid) from public, anon;
grant execute on function public.list_workspace_invitations(uuid) to authenticated;


-- ============================================================================
-- 3. REVOKE WORKSPACE INVITATION RPC
-- ============================================================================
create or replace function public.revoke_workspace_invitation(
  p_workspace_id uuid,
  p_invitation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitation record;
begin
  if auth.uid() is null or public.current_actor_type() is distinct from 'member' then
    raise exception 'Unauthorized: Authentication is required to revoke invitations.';
  end if;

  if p_workspace_id is null or p_invitation_id is null then
    raise exception 'Invalid workspace or invitation reference.';
  end if;

  if not public.has_workspace_role(p_workspace_id, array['owner', 'admin']) then
    raise exception 'Unauthorized: Only workspace owners and administrators can revoke invitations.';
  end if;

  select wi.id, wi.role, wi.accepted_at, wi.revoked_at
  into v_invitation
  from public.workspace_invitations wi
  where wi.id = p_invitation_id
    and wi.workspace_id = p_workspace_id
  for update;

  if not found then
    raise exception 'Invitation not found in this workspace.';
  end if;

  if v_invitation.role = 'admin' and not public.has_workspace_role(p_workspace_id, array['owner']) then
    raise exception 'Unauthorized: Only workspace owners can revoke administrator invitations.';
  end if;

  if v_invitation.accepted_at is not null or v_invitation.revoked_at is not null then
    raise exception 'Invitation not found, already accepted, or already revoked.';
  end if;

  update public.workspace_invitations
  set revoked_at = now()
  where id = p_invitation_id
    and workspace_id = p_workspace_id
    and accepted_at is null
    and revoked_at is null;

  return jsonb_build_object('success', true, 'invitation_id', p_invitation_id);
end;
$$;

revoke all on function public.revoke_workspace_invitation(uuid, uuid) from public, anon;
grant execute on function public.revoke_workspace_invitation(uuid, uuid) to authenticated;


-- ============================================================================
-- 4. ACCEPT WORKSPACE INVITATION RPC
-- ============================================================================
create or replace function public.accept_workspace_invitation(
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_auth_email text;
  v_email_confirmed_at timestamptz;
  v_auth_meta jsonb;
  v_user_email text;
  v_profile_name text;
  v_profile_avatar text;
  v_token_hash text;
  v_invitation record;
  v_existing_member record;
  v_lock_key bigint;
  v_member_id uuid;
begin
  if v_user_id is null or public.current_actor_type() is distinct from 'member' then
    raise exception 'Unauthorized: Authentication is required to accept an invitation.';
  end if;

  if p_token is null or btrim(p_token) = '' then
    raise exception 'Invalid, expired, or already accepted invitation token.';
  end if;

  -- 1. Resolve authenticated user email, confirmation status, and metadata from auth.users
  select u.email, u.email_confirmed_at, u.raw_user_meta_data
  into v_auth_email, v_email_confirmed_at, v_auth_meta
  from auth.users u
  where u.id = v_user_id;

  v_user_email := lower(btrim(coalesce(v_auth_email, '')));
  if v_user_email = '' then
    raise exception 'Authenticated user email could not be resolved.';
  end if;

  if v_email_confirmed_at is null then
    raise exception 'Email verification is required before accepting a workspace invitation.';
  end if;

  -- 2. Hash token using extensions.digest and lock matching invitation row
  v_token_hash := encode(extensions.digest(btrim(p_token), 'sha256'), 'hex');

  select * into v_invitation
  from public.workspace_invitations wi
  where wi.token_hash = v_token_hash
    and wi.accepted_at is null
    and wi.revoked_at is null
    and wi.expires_at > now()
  for update;

  if not found then
    raise exception 'Invalid, expired, or already accepted invitation token.';
  end if;

  -- 3. Verify authenticated user email matches invitation email
  if lower(btrim(v_invitation.email)) <> v_user_email then
    raise exception 'Email mismatch: This invitation was sent to % but your account email is %.', v_invitation.email, v_user_email;
  end if;

  -- 4. Check that target workspace exists and is not archived
  if not exists (
    select 1 from public.workspaces w
    where w.id = v_invitation.workspace_id
      and w.archived_at is null
  ) then
    raise exception 'This workspace is unavailable or has been archived and no longer accepts new members.';
  end if;

  -- 5. Acquire workspace membership advisory lock (compatible with update_workspace_member)
  v_lock_key := ('x' || substr(md5('workspace_member_mutation:' || v_invitation.workspace_id::text), 1, 16))::bit(64)::bigint;
  perform pg_advisory_xact_lock(v_lock_key);

  -- 6. Prevent overwriting existing owners, suspended members, or active members
  select wm.id, wm.role, wm.status
  into v_existing_member
  from public.workspace_members wm
  where wm.workspace_id = v_invitation.workspace_id
    and wm.user_id = v_user_id
  for update;

  if found then
    if v_existing_member.role = 'owner' then
      raise exception 'You are already an owner of this workspace.';
    elsif v_existing_member.status = 'suspended' then
      raise exception 'Your membership in this workspace is currently suspended. Contact a workspace administrator.';
    else
      raise exception 'You are already an active member of this workspace.';
    end if;
  end if;

  -- 7. Ensure profile row exists before inserting workspace membership
  v_profile_name := coalesce(
    nullif(btrim(coalesce(v_auth_meta ->> 'full_name', '')), ''),
    nullif(btrim(coalesce(v_auth_meta ->> 'name', '')), ''),
    nullif(btrim(split_part(v_user_email, '@', 1)), ''),
    'Stockroom User'
  );
  v_profile_avatar := nullif(btrim(coalesce(v_auth_meta ->> 'avatar_url', '')), '');

  insert into public.profiles (id, email, full_name, avatar_url)
  values (v_user_id, coalesce(btrim(v_auth_email), v_user_email), v_profile_name, v_profile_avatar)
  on conflict (id) do nothing;

  -- 8. Insert membership atomically
  insert into public.workspace_members (
    workspace_id,
    user_id,
    role,
    category_scope,
    include_uncategorized,
    status,
    invited_by,
    joined_at
  ) values (
    v_invitation.workspace_id,
    v_user_id,
    v_invitation.role,
    v_invitation.category_scope,
    coalesce((v_invitation.permissions ->> 'include_uncategorized')::boolean, false),
    'active',
    v_invitation.invited_by,
    now()
  )
  returning id into v_member_id;

  -- 9. Transfer validated restricted category permissions to member_category_access
  if v_invitation.category_scope = 'restricted' then
    insert into public.member_category_access (
      member_id,
      category_id,
      workspace_id
    )
    select
      v_member_id,
      ica.category_id,
      v_invitation.workspace_id
    from public.invitation_category_access ica
    join public.categories c
      on c.id = ica.category_id
     and c.workspace_id = v_invitation.workspace_id
    where ica.invitation_id = v_invitation.id
      and ica.workspace_id = v_invitation.workspace_id
    on conflict do nothing;
  end if;

  -- 10. Mark invitation accepted in the same transaction
  update public.workspace_invitations
  set accepted_at = now()
  where id = v_invitation.id
    and accepted_at is null;

  return jsonb_build_object(
    'success', true,
    'workspace_id', v_invitation.workspace_id,
    'member_id', v_member_id,
    'role', v_invitation.role
  );
end;
$$;

revoke all on function public.accept_workspace_invitation(text) from public, anon;
grant execute on function public.accept_workspace_invitation(text) to authenticated;

notify pgrst, 'reload schema';

commit;
