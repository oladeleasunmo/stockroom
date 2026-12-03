-- Stockroom SaaS Migration: Workspace Invitations & Security Functions (Stage 1)
-- Target: PostgreSQL 15+ / Supabase
-- Description: Adds atomic functions for creating, listing, revoking, and accepting workspace invitations with SHA-256 token hashing and secure RLS enforcement.

create extension if not exists pgcrypto;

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
  v_raw_token text;
  v_token_hash text;
  v_invitation_id uuid;
  v_cat_id uuid;
begin
  if v_user_id is null then
    raise exception 'Unauthorized: Authentication is required to invite members.';
  end if;

  -- 1. Verify caller is active owner or admin
  if not public.has_workspace_role(p_workspace_id, array['owner', 'admin']) then
    raise exception 'Unauthorized: Only workspace owners and administrators can invite members.';
  end if;

  -- 2. Normalize & validate email
  v_normalized_email := lower(btrim(coalesce(p_email, '')));
  if v_normalized_email = '' or v_normalized_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' then
    raise exception 'Invalid email address specified for invitation.';
  end if;

  -- 3. Validate role
  if p_role not in ('admin', 'staff', 'viewer') then
    raise exception 'Invalid role specified for invitation. Allowed roles: admin, staff, viewer.';
  end if;

  -- Admins cannot invite owners or other admins unless owner
  if p_role = 'admin' and not public.has_workspace_role(p_workspace_id, array['owner']) then
    raise exception 'Unauthorized: Only workspace owners can invite other administrators.';
  end if;

  -- 4. Validate category scope & IDs
  if p_category_scope not in ('all', 'restricted') then
    raise exception 'Invalid category scope specified.';
  end if;

  if p_category_scope = 'restricted' and p_category_ids is not null and array_length(p_category_ids, 1) > 0 then
    foreach v_cat_id in array p_category_ids loop
      if not exists (
        select 1 from public.categories c
        where c.id = v_cat_id
          and c.workspace_id = p_workspace_id
      ) then
        raise exception 'Invalid category reference: category does not belong to this workspace.';
      end if;
    end loop;
  end if;

  -- 5. Generate secure token & SHA-256 hash
  v_raw_token := encode(gen_random_bytes(32), 'hex');
  v_token_hash := encode(digest(v_raw_token, 'sha256'), 'hex');

  -- 6. Insert invitation record (unique index prevents duplicates for active invites)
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
    jsonb_build_object('include_uncategorized', p_include_uncategorized),
    v_token_hash,
    v_user_id,
    now() + interval '7 days'
  )
  returning id into v_invitation_id;

  -- 7. Insert invitation category access if restricted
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
  if not public.has_workspace_access(p_workspace_id) then
    raise exception 'Unauthorized: User lacks access to this workspace.';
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
      when wi.expires_at < now() then 'expired'
      else 'pending'
    end::text as status,
    wi.expires_at,
    wi.created_at,
    p.full_name as invited_by_name
  from public.workspace_invitations wi
  join public.profiles p on p.id = wi.invited_by
  left join public.invitation_category_access ica on ica.invitation_id = wi.id and ica.workspace_id = wi.workspace_id
  where wi.workspace_id = p_workspace_id
  group by wi.id, wi.workspace_id, wi.email, wi.role, wi.category_scope, wi.permissions, wi.token_hash, wi.invited_by, wi.expires_at, wi.accepted_at, wi.revoked_at, wi.created_at, p.full_name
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
begin
  if not public.has_workspace_role(p_workspace_id, array['owner', 'admin']) then
    raise exception 'Unauthorized: Only workspace owners and administrators can revoke invitations.';
  end if;

  update public.workspace_invitations
  set revoked_at = now()
  where id = p_invitation_id
    and workspace_id = p_workspace_id
    and accepted_at is null
    and revoked_at is null;

  if not found then
    raise exception 'Invitation not found, already accepted, or already revoked.';
  end if;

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
  v_user_email text;
  v_token_hash text;
  v_invitation record;
  v_member_id uuid;
  v_cat record;
begin
  if v_user_id is null then
    raise exception 'Unauthorized: Authentication is required to accept an invitation.';
  end if;

  -- 1. Get authenticated user email
  select lower(btrim(email)) into v_user_email
  from auth.users
  where id = v_user_id;

  if v_user_email is null or v_user_email = '' then
    raise exception 'Authenticated user email could not be resolved.';
  end if;

  -- 2. Hash token and locate active invitation
  v_token_hash := encode(digest(btrim(p_token), 'sha256'), 'hex');

  select * into v_invitation
  from public.workspace_invitations
  where token_hash = v_token_hash
    and accepted_at is null
    and revoked_at is null
    and expires_at > now()
  for update;

  if not found then
    raise exception 'Invalid, expired, or already accepted invitation token.';
  end if;

  -- 3. Verify user email matches invitation email
  if v_invitation.email <> v_user_email then
    raise exception 'Email mismatch: This invitation was sent to % but your account email is %.', v_invitation.email, v_user_email;
  end if;

  -- 4. Check if workspace is archived
  if exists (
    select 1 from public.workspaces
    where id = v_invitation.workspace_id
      and archived_at is not null
  ) then
    raise exception 'This workspace has been archived and no longer accepts new members.';
  end if;

  -- 5. Insert or update membership atomically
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
  on conflict (workspace_id, user_id) do update
  set role = excluded.role,
      category_scope = excluded.category_scope,
      include_uncategorized = excluded.include_uncategorized,
      status = 'active',
      updated_at = now()
  returning id into v_member_id;

  -- 6. Sync category access
  delete from public.member_category_access
  where member_id = v_member_id
    and workspace_id = v_invitation.workspace_id;

  if v_invitation.category_scope = 'restricted' then
    for v_cat in
      select category_id
      from public.invitation_category_access
      where invitation_id = v_invitation.id
        and workspace_id = v_invitation.workspace_id
    loop
      insert into public.member_category_access (
        member_id,
        category_id,
        workspace_id
      ) values (
        v_member_id,
        v_cat.category_id,
        v_invitation.workspace_id
      )
      on conflict do nothing;
    end loop;
  end if;

  -- 7. Mark invitation accepted
  update public.workspace_invitations
  set accepted_at = now()
  where id = v_invitation.id;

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
