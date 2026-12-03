-- Stockroom SaaS Security Remediation Migration 2: Workspace Metadata & Member Privacy
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 20261128000001_initial_schema.sql,
--             20261129000002_workspace_onboarding_foundation.sql,
--             20261204000001_categories_select_rls_fix.sql
-- Description:
--   1. Tightens workspace_members SELECT RLS so non-managers only see their own active row
--      in non-archived workspaces, while Owners/Admins retain full workspace directory access.
--   2. Closes direct client INSERT on workspace_members and revokes direct client INSERT,
--      UPDATE, DELETE privileges (retaining SELECT for RLS policy subqueries).
--   3. Restricts public.workspaces SELECT columns to (id, business_name, currency, archived_at)
--      for authenticated callers and adds current_actor_type() = 'member' to workspaces RLS.
--   4. Restricts list_workspace_members(uuid) to Owners and Admins.
--   5. Adds list_user_workspace_memberships() RPC with per-workspace role masking for
--      sensitive metadata and Viewer permissions.
--   6. Adds update_workspace_settings(...) RPC for Owner/Admin settings updates.

begin;

-- ============================================================================
-- 1. HARDEN WORKSPACE_MEMBERS RLS & DIRECT CLIENT WRITE PRIVILEGES
-- ============================================================================

drop policy if exists "Members can view workspace members" on public.workspace_members;

create policy "Members can view workspace members"
  on public.workspace_members for select
  using (
    public.current_actor_type() = 'member'
    and (
      (
        user_id = auth.uid()
        and status = 'active'
        and exists (
          select 1
          from public.workspaces w
          where w.id = workspace_members.workspace_id
            and w.archived_at is null
        )
      )
      or public.has_workspace_role(workspace_id, array['owner', 'admin'])
    )
  );

drop policy if exists "Authorized owners and admins can insert members" on public.workspace_members;
drop policy if exists "No direct client insert on workspace_members" on public.workspace_members;

create policy "No direct client insert on workspace_members"
  on public.workspace_members for insert
  with check (false);

-- Close direct client DML while retaining SELECT for RLS policy subqueries on categories/products
revoke insert, update, delete on public.workspace_members from public, anon, authenticated;

-- ============================================================================
-- 2. RESTRICT PUBLIC.WORKSPACES TABLE-WIDE SELECT & SENSITIVE COLUMNS
-- ============================================================================

drop policy if exists "Members can view their workspaces" on public.workspaces;

create policy "Members can view their workspaces"
  on public.workspaces for select
  using (
    public.current_actor_type() = 'member'
    and public.has_workspace_access(id)
  );

revoke select on public.workspaces from public, anon, authenticated;
grant select (id, business_name, currency, archived_at) on public.workspaces to authenticated;

-- ============================================================================
-- 3. RESTRICT WORKSPACE MEMBER DIRECTORY RPC TO OWNERS & ADMINS
-- ============================================================================

create or replace function public.list_workspace_members(
  p_workspace_id uuid
)
returns table (
  member_id uuid,
  user_id uuid,
  full_name text,
  role text,
  status text,
  joined_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or public.current_actor_type() is distinct from 'member' then
    raise exception 'Unauthorized: Authentication is required.';
  end if;

  if p_workspace_id is null or not public.has_workspace_role(p_workspace_id, array['owner', 'admin']) then
    raise exception 'Unauthorized: Only workspace owners and administrators can view workspace members.';
  end if;

  return query
  select
    wm.id as member_id,
    wm.user_id,
    coalesce(nullif(btrim(p.full_name), ''), 'Workspace User') as full_name,
    wm.role,
    wm.status,
    wm.joined_at
  from public.workspace_members wm
  left join public.profiles p on p.id = wm.user_id
  where wm.workspace_id = p_workspace_id
  order by
    case wm.role
      when 'owner' then 1
      when 'admin' then 2
      when 'staff' then 3
      else 4
    end,
    wm.joined_at asc,
    wm.id asc;
end;
$$;

revoke all on function public.list_workspace_members(uuid) from public, anon;
grant execute on function public.list_workspace_members(uuid) to authenticated;

-- ============================================================================
-- 4. CALLER-SCOPED WORKSPACE MEMBERSHIPS RPC WITH ROLE-BASED METADATA MASKING
-- ============================================================================

create or replace function public.list_user_workspace_memberships()
returns table (
  membership_id uuid,
  workspace_id uuid,
  role text,
  category_scope text,
  permissions jsonb,
  status text,
  joined_at timestamptz,
  slug text,
  business_name text,
  business_info text,
  currency text,
  low_stock_alerts boolean,
  weekly_digest boolean,
  archived_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null or public.current_actor_type() is distinct from 'member' then
    raise exception 'Unauthorized: Authentication is required.';
  end if;

  return query
  select
    wm.id as membership_id,
    wm.workspace_id,
    wm.role,
    wm.category_scope,
    case
      when wm.role = 'viewer' then '{}'::jsonb
      else wm.permissions
    end as permissions,
    wm.status,
    wm.joined_at,
    case when wm.role in ('owner', 'admin') then w.slug else null end as slug,
    w.business_name,
    case when wm.role in ('owner', 'admin') then w.business_info else null end as business_info,
    w.currency,
    case when wm.role in ('owner', 'admin') then w.low_stock_alerts else null end as low_stock_alerts,
    case when wm.role in ('owner', 'admin') then w.weekly_digest else null end as weekly_digest,
    w.archived_at
  from public.workspace_members wm
  join public.workspaces w on w.id = wm.workspace_id
  where wm.user_id = v_user_id
    and wm.status = 'active'
    and w.archived_at is null
  order by wm.joined_at asc, wm.id asc;
end;
$$;

revoke all on function public.list_user_workspace_memberships() from public, anon;
grant execute on function public.list_user_workspace_memberships() to authenticated;

-- ============================================================================
-- 5. HARDENED WORKSPACE SETTINGS UPDATE RPC (OWNERS & ADMINS ONLY)
-- ============================================================================

create or replace function public.update_workspace_settings(
  p_workspace_id uuid,
  p_business_name text,
  p_business_info text,
  p_currency text,
  p_low_stock_alerts boolean,
  p_weekly_digest boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_business_name text;
  v_business_info text;
  v_currency text;
  v_workspace public.workspaces%rowtype;
begin
  if v_user_id is null or public.current_actor_type() is distinct from 'member' then
    raise exception 'Unauthorized: Authentication is required to update workspace settings.';
  end if;

  if p_workspace_id is null or not public.has_workspace_role(p_workspace_id, array['owner', 'admin']) then
    raise exception 'Unauthorized: Only workspace owners and administrators can update workspace settings.';
  end if;

  v_business_name := btrim(coalesce(p_business_name, ''));
  if v_business_name = '' then
    raise exception 'Business name is required.';
  end if;
  if char_length(v_business_name) > 120 then
    raise exception 'Business name must be 120 characters or fewer.';
  end if;

  v_business_info := btrim(coalesce(p_business_info, ''));
  if char_length(v_business_info) > 1000 then
    raise exception 'Business information must be 1000 characters or fewer.';
  end if;

  v_currency := upper(btrim(coalesce(p_currency, '')));
  if v_currency !~ '^[A-Z0-9-]{2,10}$' then
    raise exception 'Currency code must be 2 to 10 uppercase letters or digits.';
  end if;

  if p_low_stock_alerts is null or p_weekly_digest is null then
    raise exception 'Notification preference flags cannot be null.';
  end if;

  update public.workspaces
  set business_name = v_business_name,
      business_info = v_business_info,
      currency = v_currency,
      low_stock_alerts = p_low_stock_alerts,
      weekly_digest = p_weekly_digest
  where id = p_workspace_id
    and archived_at is null
  returning * into v_workspace;

  if not found then
    raise exception 'Workspace not found or archived.';
  end if;

  return jsonb_build_object(
    'id', v_workspace.id,
    'slug', v_workspace.slug,
    'business_name', v_workspace.business_name,
    'business_info', v_workspace.business_info,
    'currency', v_workspace.currency,
    'low_stock_alerts', v_workspace.low_stock_alerts,
    'weekly_digest', v_workspace.weekly_digest,
    'archived_at', v_workspace.archived_at
  );
end;
$$;

revoke all on function public.update_workspace_settings(uuid, text, text, text, boolean, boolean) from public, anon;
grant execute on function public.update_workspace_settings(uuid, text, text, text, boolean, boolean) to authenticated;

notify pgrst, 'reload schema';

commit;
