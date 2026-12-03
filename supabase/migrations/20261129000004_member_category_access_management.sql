-- Stockroom SaaS Follow-up Migration: Member Category Access Management (Stage 5.3 Revised)
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 20261128000001_initial_schema.sql, 20261129000001_category_permission_fix.sql,
--             20261129000002_workspace_onboarding_foundation.sql, 20261129000003_inventory_integrity_and_category_hardening.sql
-- Description: Adds hardened SECURITY DEFINER RPCs with fail-closed actor checks, shared advisory locking
--              with update_workspace_member, and active-member filtering in category access reads.

begin;

-- ============================================================================
-- 1. READ MEMBER CATEGORY ACCESS RPC (Active Members Only)
-- ============================================================================
-- Returns category_scope, include_uncategorized, and assigned category_ids for:
--   - All active members of the workspace when caller is an active owner or admin.
--   - Only the caller's own active membership row when caller is staff or viewer.
-- Keeps direct client writes on member_category_access completely blocked.

create or replace function public.list_workspace_member_category_access(
  p_workspace_id uuid
)
returns table (
  member_id uuid,
  category_scope text,
  include_uncategorized boolean,
  category_ids uuid[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_is_manager boolean := false;
begin
  if v_user_id is null or public.current_actor_type() IS DISTINCT FROM 'member' then
    raise exception 'Unauthorized: Authentication is required.';
  end if;

  if p_workspace_id is null or not public.has_workspace_access(p_workspace_id) then
    raise exception 'Unauthorized: Workspace not found, archived, or access denied.';
  end if;

  v_is_manager := public.has_workspace_role(p_workspace_id, array['owner', 'admin']);

  return query
  select
    wm.id as member_id,
    wm.category_scope,
    wm.include_uncategorized,
    coalesce(
      array_agg(mca.category_id order by c.name asc, mca.category_id asc)
        filter (where mca.category_id is not null),
      array[]::uuid[]
    ) as category_ids
  from public.workspace_members wm
  left join public.member_category_access mca
    on mca.member_id = wm.id
   and mca.workspace_id = wm.workspace_id
  left join public.categories c
    on c.id = mca.category_id
   and c.workspace_id = wm.workspace_id
  where wm.workspace_id = p_workspace_id
    and wm.status = 'active'
    and (v_is_manager or wm.user_id = v_user_id)
  group by wm.id, wm.category_scope, wm.include_uncategorized, wm.joined_at
  order by wm.joined_at asc, wm.id asc;
end;
$$;

revoke all on function public.list_workspace_member_category_access(uuid) from public, anon;
grant execute on function public.list_workspace_member_category_access(uuid) to authenticated;

-- ============================================================================
-- 2. ATOMIC UPDATE MEMBER CATEGORY ACCESS RPC
-- ============================================================================
-- Allows active workspace owners and admins to update category_scope,
-- include_uncategorized, and restricted category assignments for active staff/viewer
-- members within the same active workspace.

create or replace function public.update_member_category_access(
  p_workspace_id uuid,
  p_member_id uuid,
  p_category_scope text,
  p_include_uncategorized boolean,
  p_category_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller_id uuid := auth.uid();
  v_caller_role text;
  v_caller_name text;
  v_target public.workspace_members%rowtype;
  v_lock_key bigint;
  v_input_count integer := 0;
  v_distinct_count integer := 0;
  v_valid_count integer := 0;
  v_result_category_ids uuid[] := array[]::uuid[];
begin
  -- 1. Fail-closed authentication & actor type check
  if v_caller_id is null or public.current_actor_type() IS DISTINCT FROM 'member' then
    raise exception 'Unauthorized: Authentication is required to manage category access.';
  end if;

  -- 2. Validate mandatory scalar parameters
  if p_workspace_id is null or p_member_id is null then
    raise exception 'Workspace ID and target member ID are required.';
  end if;

  if p_category_scope is null or p_category_scope not in ('all', 'restricted') then
    raise exception 'Invalid category scope. Expected all or restricted.';
  end if;

  if p_include_uncategorized is null then
    raise exception 'Include uncategorized flag is required.';
  end if;

  if p_category_ids is null then
    raise exception 'Category IDs list cannot be null.';
  end if;

  -- 3. Pre-lock active workspace access check (excludes archived workspaces)
  if not public.has_workspace_access(p_workspace_id) then
    raise exception 'Unauthorized: Workspace not found, archived, or access denied.';
  end if;

  -- 4. Acquire workspace membership transaction advisory lock (compatible with update_workspace_member)
  v_lock_key := ('x' || substr(md5('workspace_member_mutation:' || p_workspace_id::text), 1, 16))::bit(64)::bigint;
  perform pg_advisory_xact_lock(v_lock_key);

  -- Re-verify active workspace access under the transaction lock
  if not public.has_workspace_access(p_workspace_id) then
    raise exception 'Unauthorized: Workspace not found, archived, or access denied.';
  end if;

  -- 5. Verify caller is an active owner or admin in this workspace
  select wm.role into v_caller_role
  from public.workspace_members wm
  where wm.workspace_id = p_workspace_id
    and wm.user_id = v_caller_id
    and wm.status = 'active';

  if v_caller_role is null or v_caller_role not in ('owner', 'admin') then
    raise exception 'Unauthorized: Only active owners and admins can manage member category permissions.';
  end if;

  -- 6. Lock target active member row inside the same workspace
  select * into v_target
  from public.workspace_members wm
  where wm.id = p_member_id
    and wm.workspace_id = p_workspace_id
    and wm.status = 'active'
  for update;

  if not found then
    raise exception 'Target active workspace member not found.';
  end if;

  -- 7. Disallow modifying own or owner/admin category settings
  if v_target.user_id = v_caller_id then
    raise exception 'Unauthorized: Users cannot modify their own category permissions.';
  end if;

  if v_target.role in ('owner', 'admin') then
    raise exception 'Unauthorized: Category permissions cannot be modified for owners or administrators.';
  end if;

  if v_target.role not in ('staff', 'viewer') then
    raise exception 'Unauthorized: Unsupported target member role.';
  end if;

  -- 8. Reject NULL elements and duplicate category IDs in supplied array
  if exists (
    select 1
    from unnest(p_category_ids) as cid
    where cid is null
  ) then
    raise exception 'Invalid category IDs: null category entries are not permitted.';
  end if;

  select count(*), count(distinct cid)
  into v_input_count, v_distinct_count
  from unnest(p_category_ids) as cid;

  if v_input_count <> v_distinct_count then
    raise exception 'Invalid category IDs: duplicate category IDs are not permitted.';
  end if;

  -- 9. Validate every supplied category exists in this workspace (and lock FOR SHARE)
  if v_distinct_count > 0 then
    select count(*)
    into v_valid_count
    from (
      select c.id
      from public.categories c
      where c.workspace_id = p_workspace_id
        and c.id = any(p_category_ids)
      for share
    ) as verified_categories;

    if v_valid_count <> v_distinct_count then
      raise exception 'Invalid category IDs: one or more categories do not belong to this workspace.';
    end if;
  end if;

  -- 10. Update scope and include_uncategorized (preserving include_uncategorized independently)
  update public.workspace_members
  set category_scope = p_category_scope,
      include_uncategorized = p_include_uncategorized,
      updated_at = now()
  where id = p_member_id
    and workspace_id = p_workspace_id;

  -- 11. Replace or clear restricted category assignments atomically
  delete from public.member_category_access
  where workspace_id = p_workspace_id
    and member_id = p_member_id;

  if p_category_scope = 'restricted' and v_distinct_count > 0 then
    insert into public.member_category_access (
      workspace_id,
      member_id,
      category_id
    )
    select
      p_workspace_id,
      p_member_id,
      cid
    from unnest(p_category_ids) as cid;

    v_result_category_ids := p_category_ids;
  else
    v_result_category_ids := array[]::uuid[];
  end if;

  -- 12. Record audit trail entry
  select p.full_name into v_caller_name
  from public.profiles p
  where p.id = v_caller_id;

  insert into public.audit_logs (
    workspace_id,
    actor_type,
    actor_id,
    actor_name_snapshot,
    action,
    target_type,
    target_id,
    metadata
  ) values (
    p_workspace_id,
    'member',
    v_caller_id,
    coalesce(nullif(btrim(v_caller_name), ''), 'Workspace User'),
    'member.category_access_updated',
    'workspace_member',
    p_member_id::text,
    jsonb_build_object(
      'target_role', v_target.role,
      'category_scope', p_category_scope,
      'include_uncategorized', p_include_uncategorized,
      'category_ids', to_jsonb(v_result_category_ids)
    )
  );

  return jsonb_build_object(
    'success', true,
    'member_id', p_member_id,
    'category_scope', p_category_scope,
    'include_uncategorized', p_include_uncategorized,
    'category_ids', to_jsonb(v_result_category_ids)
  );
end;
$$;

revoke all on function public.update_member_category_access(uuid, uuid, text, boolean, uuid[]) from public, anon;
grant execute on function public.update_member_category_access(uuid, uuid, text, boolean, uuid[]) to authenticated;

commit;
