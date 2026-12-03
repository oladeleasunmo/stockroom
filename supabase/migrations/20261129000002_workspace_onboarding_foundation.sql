-- Stockroom SaaS Follow-up Migration: Workspace Onboarding & Foundation (Stage 4.2)
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 20261128000001_initial_schema.sql, 20261129000001_category_permission_fix.sql
-- Description: Adds auth.users profile provisioning trigger + backfill, atomic create_workspace RPC,
--              safe list_workspace_members RPC, workspace update column protections, archived
--              workspace exclusion in active access helpers, and active-workspace checks in
--              update_workspace_member and record_stock_movement.

-- ============================================================================
-- 1. PROFILE PROVISIONING (auth.users Trigger + Idempotent Backfill)
-- ============================================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_full_name text;
  v_avatar_url text;
begin
  v_email := coalesce(btrim(new.email), '');
  v_full_name := coalesce(
    nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''),
    nullif(btrim(coalesce(new.raw_user_meta_data ->> 'name', '')), ''),
    nullif(btrim(split_part(v_email, '@', 1)), ''),
    'Stockroom User'
  );
  v_avatar_url := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'avatar_url', '')), '');

  insert into public.profiles (id, email, full_name, avatar_url)
  values (new.id, v_email, v_full_name, v_avatar_url)
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Idempotent backfill for existing Auth users missing a public.profiles row
insert into public.profiles (id, email, full_name, avatar_url)
select
  u.id,
  coalesce(btrim(u.email), ''),
  coalesce(
    nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
    nullif(btrim(coalesce(u.raw_user_meta_data ->> 'name', '')), ''),
    nullif(btrim(split_part(coalesce(btrim(u.email), ''), '@', 1)), ''),
    'Stockroom User'
  ),
  nullif(btrim(coalesce(u.raw_user_meta_data ->> 'avatar_url', '')), '')
from auth.users u
where not exists (
  select 1 from public.profiles p where p.id = u.id
)
on conflict (id) do nothing;

-- ============================================================================
-- 2. ARCHIVED WORKSPACE EXCLUSION IN ACCESS HELPERS
-- ============================================================================
-- Ensures archived workspaces (archived_at is not null) are excluded from
-- ordinary active workspace access and role checks without breaking
-- last-owner protection, category access, or existing membership rules.

create or replace function public.has_workspace_access(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members wm
    join public.workspaces w on w.id = wm.workspace_id
    where wm.workspace_id = p_workspace_id
      and wm.user_id = auth.uid()
      and wm.status = 'active'
      and w.archived_at is null
  );
$$;

create or replace function public.has_workspace_role(p_workspace_id uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members wm
    join public.workspaces w on w.id = wm.workspace_id
    where wm.workspace_id = p_workspace_id
      and wm.user_id = auth.uid()
      and wm.status = 'active'
      and wm.role = any(p_roles)
      and w.archived_at is null
  );
$$;

revoke all on function public.has_workspace_access(uuid) from public, anon;
grant execute on function public.has_workspace_access(uuid) to authenticated;

revoke all on function public.has_workspace_role(uuid, text[]) from public, anon;
grant execute on function public.has_workspace_role(uuid, text[]) to authenticated;

-- ============================================================================
-- 3. WORKSPACE UPDATE PROTECTION (Column Privileges + Trigger Guard)
-- ============================================================================
-- Restricts authenticated client updates to settings fields only, keeps
-- created_by/id/created_at immutable, and blocks slug & archived_at edits.

revoke update on public.workspaces from public, anon, authenticated;
grant update (
  business_name,
  business_info,
  currency,
  low_stock_alerts,
  weekly_digest
) on public.workspaces to authenticated;

create or replace function public.protect_workspace_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_client_session boolean := (auth.uid() is not null) or (current_user in ('authenticated', 'anon'));
begin
  if new.id is distinct from old.id then
    raise exception 'Workspace ID is immutable.';
  end if;

  if new.created_by is distinct from old.created_by then
    raise exception 'Workspace creator is immutable.';
  end if;

  if new.created_at is distinct from old.created_at then
    raise exception 'Workspace creation timestamp is immutable.';
  end if;

  if v_is_client_session then
    if new.slug is distinct from old.slug then
      raise exception 'Workspace slug cannot be modified.';
    end if;

    if new.archived_at is distinct from old.archived_at then
      raise exception 'Workspace archiving is not permitted.';
    end if;
  end if;

  new.business_name := btrim(coalesce(new.business_name, ''));
  if char_length(new.business_name) > 120 then
    raise exception 'Business name must be 120 characters or fewer.';
  end if;

  new.business_info := btrim(coalesce(new.business_info, ''));
  if char_length(new.business_info) > 1000 then
    raise exception 'Business information must be 1000 characters or fewer.';
  end if;

  new.currency := upper(btrim(coalesce(new.currency, '')));
  if new.currency !~ '^[A-Z0-9-]{2,10}$' then
    raise exception 'Currency code must be 2 to 10 uppercase letters or digits.';
  end if;

  new.updated_at := now();

  return new;
end;
$$;

revoke all on function public.protect_workspace_update() from public, anon, authenticated;

drop trigger if exists protect_workspaces_before_update on public.workspaces;
create trigger protect_workspaces_before_update
  before update on public.workspaces
  for each row execute function public.protect_workspace_update();

-- ============================================================================
-- 4. ATOMIC WORKSPACE CREATION RPC
-- ============================================================================

create or replace function public.create_workspace(
  p_business_name text,
  p_business_info text default '',
  p_currency text default 'GBP'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_auth_email text;
  v_auth_meta jsonb;
  v_profile_email text;
  v_profile_name text;
  v_profile_avatar text;
  v_business_name text;
  v_business_info text;
  v_currency text;
  v_base_slug text;
  v_candidate_slug text;
  v_constraint_name text;
  v_attempt integer;
  v_inserted boolean := false;
  v_workspace public.workspaces%rowtype;
  v_member public.workspace_members%rowtype;
begin
  -- 1. Reject unauthenticated callers
  if v_user_id is null then
    raise exception 'Unauthorized: Authentication is required to create a workspace.';
  end if;

  -- 2. Validate and normalize inputs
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

  v_currency := upper(btrim(coalesce(p_currency, 'GBP')));
  if v_currency !~ '^[A-Z0-9-]{2,10}$' then
    raise exception 'Currency code must be 2 to 10 uppercase letters or digits.';
  end if;

  -- 3. Profile-existence fallback for caller
  select u.email, u.raw_user_meta_data
  into v_auth_email, v_auth_meta
  from auth.users u
  where u.id = v_user_id;

  if not found then
    raise exception 'Unauthorized: Authenticated user account not found.';
  end if;

  v_profile_email := coalesce(btrim(v_auth_email), '');
  v_profile_name := coalesce(
    nullif(btrim(coalesce(v_auth_meta ->> 'full_name', '')), ''),
    nullif(btrim(coalesce(v_auth_meta ->> 'name', '')), ''),
    nullif(btrim(split_part(v_profile_email, '@', 1)), ''),
    'Stockroom User'
  );
  v_profile_avatar := nullif(btrim(coalesce(v_auth_meta ->> 'avatar_url', '')), '');

  insert into public.profiles (id, email, full_name, avatar_url)
  values (v_user_id, v_profile_email, v_profile_name, v_profile_avatar)
  on conflict (id) do nothing;

  -- 4. Derive URL-safe base slug and insert workspace with collision retry
  v_base_slug := regexp_replace(lower(v_business_name), '[^a-z0-9]+', '-', 'g');
  v_base_slug := regexp_replace(v_base_slug, '^-+|-+$', '', 'g');
  v_base_slug := left(v_base_slug, 48);
  v_base_slug := regexp_replace(v_base_slug, '-+$', '', 'g');
  if v_base_slug = '' then
    v_base_slug := 'workspace';
  end if;

  for v_attempt in 1..10 loop
    if v_attempt = 1 then
      v_candidate_slug := v_base_slug;
    else
      v_candidate_slug := v_base_slug || '-' || substr(md5(pg_catalog.gen_random_uuid()::text), 1, 6);
    end if;

    begin
      insert into public.workspaces (
        slug,
        business_name,
        business_info,
        currency,
        created_by
      ) values (
        v_candidate_slug,
        v_business_name,
        v_business_info,
        v_currency,
        v_user_id
      )
      returning * into v_workspace;

      v_inserted := true;
      exit;
    exception
      when unique_violation then
        get stacked diagnostics v_constraint_name = CONSTRAINT_NAME;
        if v_constraint_name = 'workspaces_slug_key' and v_attempt < 10 then
          continue;
        end if;
        raise;
    end;
  end loop;

  if not v_inserted then
    raise exception 'Unable to allocate a unique workspace slug. Please try again.';
  end if;

  -- 5. Atomically create caller's Owner membership in the same transaction
  insert into public.workspace_members (
    workspace_id,
    user_id,
    role,
    category_scope,
    include_uncategorized,
    permissions,
    status,
    invited_by
  ) values (
    v_workspace.id,
    v_user_id,
    'owner',
    'all',
    false,
    '{}'::jsonb,
    'active',
    null
  )
  returning * into v_member;

  -- 6. Return identifiers and summary fields for frontend state
  return jsonb_build_object(
    'workspace_id', v_workspace.id,
    'member_id', v_member.id,
    'workspace', jsonb_build_object(
      'id', v_workspace.id,
      'slug', v_workspace.slug,
      'business_name', v_workspace.business_name,
      'business_info', v_workspace.business_info,
      'currency', v_workspace.currency,
      'low_stock_alerts', v_workspace.low_stock_alerts,
      'weekly_digest', v_workspace.weekly_digest,
      'archived_at', v_workspace.archived_at,
      'created_at', v_workspace.created_at,
      'updated_at', v_workspace.updated_at
    ),
    'membership', jsonb_build_object(
      'id', v_member.id,
      'workspace_id', v_member.workspace_id,
      'role', v_member.role,
      'category_scope', v_member.category_scope,
      'status', v_member.status,
      'joined_at', v_member.joined_at
    )
  );
end;
$$;

revoke all on function public.create_workspace(text, text, text) from public, anon;
grant execute on function public.create_workspace(text, text, text) to authenticated;

-- ============================================================================
-- 5. WORKSPACE MEMBER LISTING RPC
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
  if auth.uid() is null then
    raise exception 'Unauthorized: Authentication is required.';
  end if;

  if p_workspace_id is null or not public.has_workspace_access(p_workspace_id) then
    raise exception 'Unauthorized: Workspace not found or access denied.';
  end if;

  return query
  select
    wm.id as member_id,
    wm.user_id,
    p.full_name,
    wm.role,
    wm.status,
    wm.joined_at
  from public.workspace_members wm
  join public.profiles p on p.id = wm.user_id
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
-- 6. ACTIVE-WORKSPACE ENFORCEMENT IN EXISTING SECURITY DEFINER RPCS
-- ============================================================================
-- Ensures update_workspace_member and record_stock_movement enforce
-- public.has_workspace_access(p_workspace_id) so unauthenticated callers and
-- members of archived workspaces cannot invoke either mutation.

create or replace function public.update_workspace_member(
  p_workspace_id uuid,
  p_member_id uuid,
  p_new_role text default null,
  p_new_status text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller_id uuid := auth.uid();
  v_caller_role text;
  v_target record;
  v_lock_key bigint;
begin
  -- 0. Reject unauthenticated callers and missing/archived/inaccessible workspaces before locking
  if v_caller_id is null or p_workspace_id is null or not public.has_workspace_access(p_workspace_id) then
    raise exception 'Unauthorized: Workspace not found, archived, or access denied.';
  end if;

  -- 1. Acquire transaction advisory lock for workspace membership mutations
  v_lock_key := ('x' || substr(md5('workspace_member_mutation:' || p_workspace_id::text), 1, 16))::bit(64)::bigint;
  perform pg_advisory_xact_lock(v_lock_key);

  -- Re-verify active workspace access under the transaction lock
  if not public.has_workspace_access(p_workspace_id) then
    raise exception 'Unauthorized: Workspace not found, archived, or access denied.';
  end if;

  -- 2. Verify caller role (must be owner or admin)
  select role into v_caller_role
  from public.workspace_members
  where workspace_id = p_workspace_id
    and user_id = v_caller_id
    and status = 'active';

  if v_caller_role is null or v_caller_role not in ('owner', 'admin') then
    raise exception 'Unauthorized: Only owners and admins can manage membership roles and statuses.';
  end if;

  -- 3. Fetch target member
  select * into v_target
  from public.workspace_members
  where id = p_member_id
    and workspace_id = p_workspace_id;

  if not found then
    raise exception 'Target workspace member not found.';
  end if;

  -- 4. Prevent users from modifying their own role or status
  if v_target.user_id = v_caller_id then
    raise exception 'Unauthorized: Users cannot modify their own membership role or status.';
  end if;

  -- 5. Enforce role restriction rules
  if v_caller_role = 'admin' then
    if v_target.role in ('owner', 'admin') then
      raise exception 'Unauthorized: Admins cannot modify owners or other administrators.';
    end if;
    if p_new_role is not null and p_new_role in ('owner', 'admin') then
      raise exception 'Unauthorized: Admins cannot assign owner or admin roles.';
    end if;
  end if;

  if p_new_role is not null and p_new_role not in ('owner', 'admin', 'staff', 'viewer') then
    raise exception 'Invalid role specified.';
  end if;

  if p_new_status is not null and p_new_status not in ('active', 'suspended') then
    raise exception 'Invalid status specified.';
  end if;

  -- 6. Enforce last-active-owner protection
  if v_target.role = 'owner' and (
    (p_new_role is not null and p_new_role <> 'owner') or
    (p_new_status is not null and p_new_status <> 'active')
  ) then
    if public.is_last_active_owner(p_workspace_id, p_member_id) then
      raise exception 'Operation denied: Cannot demote or suspend the last active owner of the workspace.';
    end if;
  end if;

  -- 7. Execute update
  update public.workspace_members
  set role = coalesce(p_new_role, role),
      status = coalesce(p_new_status, status),
      updated_at = now()
  where id = p_member_id
    and workspace_id = p_workspace_id;

  return jsonb_build_object('success', true, 'member_id', p_member_id);
end;
$$;

revoke all on function public.update_workspace_member(uuid, uuid, text, text) from public, anon;
grant execute on function public.update_workspace_member(uuid, uuid, text, text) to authenticated;

create or replace function public.record_stock_movement(
  p_workspace_id uuid,
  p_product_id uuid,
  p_type text,
  p_quantity integer,
  p_notes text,
  p_idempotency_key uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_member record;
  v_product record;
  v_previous_stock integer;
  v_updated_stock integer;
  v_signed_qty integer;
  v_movement_id uuid;
  v_actor_name text;
  v_existing record;
  v_lock_key bigint;
begin
  -- 1. Validate mandatory parameters against NULL injection
  if p_workspace_id is null or p_product_id is null or p_type is null or p_quantity is null or p_notes is null then
    raise exception 'Invalid stock movement parameters: mandatory fields cannot be null.';
  end if;

  -- 2. Verify active workspace access (excludes unauthenticated callers & archived workspaces) and role/permissions
  if v_user_id is null or not public.has_workspace_access(p_workspace_id) then
    raise exception 'Unauthorized: User does not have active access to this workspace.';
  end if;

  select * into v_member
  from public.workspace_members
  where workspace_id = p_workspace_id
    and user_id = v_user_id
    and status = 'active';

  if not found then
    raise exception 'Unauthorized: User is not an active member of this workspace.';
  end if;

  if v_member.role = 'viewer' then
    raise exception 'Unauthorized: Viewers cannot record stock movements.';
  end if;

  -- Enforce default staff capabilities using fail-closed helper
  if v_member.role = 'staff' then
    if p_type = 'incoming' and public.get_permission(v_member.permissions, 'can_record_incoming', true) = false then
      raise exception 'Unauthorized: Staff role lacks permission to record incoming stock.';
    end if;
    if p_type = 'outgoing' and public.get_permission(v_member.permissions, 'can_record_outgoing', true) = false then
      raise exception 'Unauthorized: Staff role lacks permission to record outgoing stock.';
    end if;
    if p_type = 'adjustment' and public.get_permission(v_member.permissions, 'can_record_adjustment', false) = false then
      raise exception 'Unauthorized: Staff role cannot record direct stock adjustments by default.';
    end if;
  end if;

  -- 3. Validate inputs & bounds (prevent integer overflow)
  if btrim(p_notes) = '' then
    raise exception 'Stock movements require a short note explaining the change.';
  end if;

  if p_type not in ('incoming', 'outgoing', 'adjustment') then
    raise exception 'Invalid movement type. Expected incoming, outgoing, or adjustment.';
  end if;

  if p_type in ('incoming', 'outgoing') and p_quantity < 1 then
    raise exception 'Incoming and outgoing quantity must be at least 1.';
  end if;

  if abs(p_quantity) > 1000000000 then
    raise exception 'Quantity exceeds maximum allowed bounds.';
  end if;

  -- 4. Lock product row with FOR UPDATE (ensuring not archived) AFTER basic validation
  select * into v_product
  from public.products
  where id = p_product_id
    and workspace_id = p_workspace_id
    and archived_at is null
  for update;

  if not found then
    raise exception 'Product not found or archived in this workspace.';
  end if;

  -- 5. Enforce category access BEFORE checking idempotency (prevent unauthorized information disclosure)
  if not public.can_access_category(p_workspace_id, v_product.category_id) then
    raise exception 'Product not found or access restricted.';
  end if;

  -- 6. Check Idempotency ONLY AFTER full authorization & category validation
  if p_idempotency_key is not null then
    v_lock_key := ('x' || substr(md5(p_workspace_id::text || ':' || p_idempotency_key::text), 1, 16))::bit(64)::bigint;
    perform pg_advisory_xact_lock(v_lock_key);

    select id, product_id, type, quantity, notes into v_existing
    from public.stock_movements
    where workspace_id = p_workspace_id
      and idempotency_key = p_idempotency_key;

    if found then
      if v_existing.product_id = p_product_id
         and v_existing.type = p_type
         and v_existing.quantity = p_quantity
         and v_existing.notes = btrim(p_notes) then
        return jsonb_build_object(
          'success', true,
          'idempotent_replay', true,
          'movement_id', v_existing.id
        );
      else
        raise exception 'Idempotency conflict: Key already used with a different stock movement payload.';
      end if;
    end if;
  end if;

  v_previous_stock := v_product.quantity;

  -- 7. Calculate updated stock with signed delta preservation and overflow check
  if p_type = 'incoming' then
    v_signed_qty := p_quantity;
    v_updated_stock := v_previous_stock + v_signed_qty;
  elsif p_type = 'outgoing' then
    v_signed_qty := p_quantity;
    v_updated_stock := v_previous_stock - v_signed_qty;
    if v_updated_stock < 0 then
      raise exception 'Insufficient stock. Only % units available; outgoing cannot reduce stock below zero.', v_previous_stock;
    end if;
  elsif p_type = 'adjustment' then
    v_signed_qty := p_quantity;
    v_updated_stock := v_previous_stock + v_signed_qty;
    if v_updated_stock < 0 then
      raise exception 'Invalid adjustment: resulting stock cannot be negative (current: %, delta: %).', v_previous_stock, v_signed_qty;
    end if;
  end if;

  if v_updated_stock > 2147483647 then
    raise exception 'Resulting stock exceeds maximum integer capacity.';
  end if;

  -- Get actor display name
  select full_name into v_actor_name
  from public.profiles
  where id = v_user_id;

  -- 8. Update product quantity
  update public.products
  set quantity = v_updated_stock,
      updated_at = now()
  where id = p_product_id
    and workspace_id = p_workspace_id;

  -- 9. Insert movement ledger record atomically
  insert into public.stock_movements (
    workspace_id,
    product_id,
    type,
    quantity,
    previous_stock,
    updated_stock,
    notes,
    actor_type,
    actor_member_id,
    actor_name_snapshot,
    product_name_snapshot,
    product_sku_snapshot,
    idempotency_key
  ) values (
    p_workspace_id,
    p_product_id,
    p_type,
    v_signed_qty,
    v_previous_stock,
    v_updated_stock,
    btrim(p_notes),
    'member',
    v_user_id,
    coalesce(v_actor_name, 'Workspace User'),
    v_product.name,
    v_product.sku,
    p_idempotency_key
  )
  returning id into v_movement_id;

  return jsonb_build_object(
    'success', true,
    'movement_id', v_movement_id,
    'previous_stock', v_previous_stock,
    'updated_stock', v_updated_stock
  );
end;
$$;

revoke all on function public.record_stock_movement(uuid, uuid, text, integer, text, uuid) from public, anon;
grant execute on function public.record_stock_movement(uuid, uuid, text, integer, text, uuid) to authenticated;
