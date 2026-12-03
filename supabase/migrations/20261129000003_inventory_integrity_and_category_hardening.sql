-- Stockroom SaaS Follow-up Migration: Critical Inventory Integrity & Category Hardening (Stage 5.2)
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 20261128000001_initial_schema.sql, 20261129000001_category_permission_fix.sql, 20261129000002_workspace_onboarding_foundation.sql
-- Description: Restricts direct client UPDATE privileges on public.products to editable metadata fields,
--              enforces a BEFORE UPDATE trigger protecting quantity, archived_at, workspace_id, created_at,
--              id, and legacy_id against direct client mutations while allowing SECURITY DEFINER RPCs,
--              adds a hardened archive_product() RPC, and hardens can_access_category() to enforce
--              active non-archived workspaces, fail-closed actor checks, and explicit workspace scoping.

begin;

-- ============================================================================
-- 1. PRODUCT COLUMN UPDATE PRIVILEGES (Close Direct Quantity/Archive Bypass)
-- ============================================================================
-- Mirrors the Stage 4.2 column-privilege hardening applied to public.workspaces.
-- Authenticated clients may only update descriptive/pricing/reorder metadata
-- and category assignment (still governed by products RLS policies).
-- Stock quantity changes must flow exclusively through record_stock_movement(),
-- and archival must flow exclusively through archive_product().

revoke update on public.products from public, anon, authenticated;
grant update (
  category_id,
  name,
  sku,
  description,
  unit_cost,
  selling_price,
  reorder_level
) on public.products to authenticated;

-- ============================================================================
-- 2. PRODUCT UPDATE PROTECTION TRIGGER
-- ============================================================================
-- SECURITY INVOKER so current_user reflects the executing statement's role:
--   - Direct PostgREST client updates execute as 'authenticated' (or 'anon')
--     and are blocked from mutating protected columns.
--   - Hardened SECURITY DEFINER RPCs (record_stock_movement, archive_product)
--     execute as the function owner (e.g. 'postgres'), allowing legitimate
--     stock quantity and archived_at updates to proceed.

create or replace function public.protect_product_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'Product ID is immutable.';
  end if;

  if new.workspace_id is distinct from old.workspace_id then
    raise exception 'Product workspace_id cannot be modified.';
  end if;

  if new.created_at is distinct from old.created_at then
    raise exception 'Product creation timestamp is immutable.';
  end if;

  if current_user in ('authenticated', 'anon') then
    if new.quantity is distinct from old.quantity then
      raise exception 'Product quantity can only be updated via stock movements.';
    end if;

    if new.archived_at is distinct from old.archived_at then
      raise exception 'Product archive status can only be changed via archive_product.';
    end if;

    if new.legacy_id is distinct from old.legacy_id then
      raise exception 'Product legacy identifier cannot be modified.';
    end if;
  end if;

  new.updated_at := now();

  return new;
end;
$$;

revoke all on function public.protect_product_update() from public, anon, authenticated;

drop trigger if exists protect_products_before_update on public.products;
create trigger protect_products_before_update
  before update on public.products
  for each row execute function public.protect_product_update();

-- ============================================================================
-- 3. HARDENED PRODUCT ARCHIVE RPC
-- ============================================================================
-- Replaces direct client archived_at updates with a dedicated SECURITY DEFINER
-- RPC enforcing active workspace access, owner/admin/can_delete_products role
-- checks, category scope access, row locking, movement-history checks, and
-- audit_logs recording. Preserves hard DELETE for 0-movement products via RLS.

create or replace function public.archive_product(
  p_workspace_id uuid,
  p_product_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_member public.workspace_members%rowtype;
  v_product public.products%rowtype;
  v_has_movements boolean := false;
  v_actor_name text;
  v_archived_at timestamptz;
begin
  -- 1. Validate mandatory parameters
  if p_workspace_id is null or p_product_id is null then
    raise exception 'Invalid archive parameters: workspace_id and product_id are required.';
  end if;

  -- 2. Reject unauthenticated or unsupported actor types (fail closed)
  if v_user_id is null or public.current_actor_type() <> 'member' then
    raise exception 'Unauthorized: Authentication is required to archive products.';
  end if;

  -- 3. Enforce active, non-archived workspace membership
  if not public.has_workspace_access(p_workspace_id) then
    raise exception 'Unauthorized: Workspace not found, archived, or access denied.';
  end if;

  -- 4. Verify member role and product-removal capability
  select * into v_member
  from public.workspace_members
  where workspace_id = p_workspace_id
    and user_id = v_user_id
    and status = 'active';

  if not found or v_member.role = 'viewer' then
    raise exception 'Unauthorized: Viewers and inactive members cannot archive products.';
  end if;

  if v_member.role = 'staff'
     and public.get_permission(v_member.permissions, 'can_delete_products', false) = false then
    raise exception 'Unauthorized: Staff role lacks permission to archive products.';
  end if;

  if v_member.role not in ('owner', 'admin', 'staff') then
    raise exception 'Unauthorized: Member role cannot archive products.';
  end if;

  -- 5. Lock product row inside workspace before authorization/state inspection
  select * into v_product
  from public.products
  where id = p_product_id
    and workspace_id = p_workspace_id
  for update;

  if not found then
    raise exception 'Product not found or access restricted.';
  end if;

  -- 6. Enforce category scope BEFORE revealing archive or movement state
  if not public.can_access_category(p_workspace_id, v_product.category_id) then
    raise exception 'Product not found or access restricted.';
  end if;

  -- 7. Check whether stock movement history exists for this product
  select exists (
    select 1
    from public.stock_movements sm
    where sm.workspace_id = p_workspace_id
      and sm.product_id = p_product_id
  ) into v_has_movements;

  -- 8. Return idempotently if already archived without altering original timestamp
  if v_product.archived_at is not null then
    return jsonb_build_object(
      'success', true,
      'already_archived', true,
      'product_id', v_product.id,
      'archived_at', v_product.archived_at,
      'has_movement_history', v_has_movements
    );
  end if;

  -- 9. Archive product atomically (allowed under SECURITY DEFINER)
  v_archived_at := now();

  update public.products
  set archived_at = v_archived_at,
      updated_at = v_archived_at
  where id = p_product_id
    and workspace_id = p_workspace_id;

  -- 10. Record administrative audit trail entry
  select full_name into v_actor_name
  from public.profiles
  where id = v_user_id;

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
    v_user_id,
    coalesce(nullif(btrim(v_actor_name), ''), 'Workspace User'),
    'product.archived',
    'product',
    v_product.id::text,
    jsonb_build_object(
      'sku', v_product.sku,
      'name', v_product.name,
      'has_movement_history', v_has_movements
    )
  );

  return jsonb_build_object(
    'success', true,
    'already_archived', false,
    'product_id', v_product.id,
    'archived_at', v_archived_at,
    'has_movement_history', v_has_movements
  );
end;
$$;

revoke all on function public.archive_product(uuid, uuid) from public, anon;
grant execute on function public.archive_product(uuid, uuid) to authenticated;

-- ============================================================================
-- 4. HARDEN CATEGORY ACCESS HELPER
-- ============================================================================
-- Ensures every successful path verifies:
--   1. Non-null workspace_id and authenticated user (auth.uid()).
--   2. Supported actor type ('member' only; PIN support deferred to later stage).
--   3. Workspace exists and archived_at IS NULL.
--   4. Every non-null p_category_id exists in public.categories with
--      id = p_category_id and workspace_id = p_workspace_id (validated before
--      any owner/admin or category-scope success path).
--   5. Explicit workspace_id scoping across workspace_members,
--      member_category_access, and categories.

create or replace function public.can_access_category(p_workspace_id uuid, p_category_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if p_workspace_id is null or v_user_id is null then
    return false;
  end if;

  if public.current_actor_type() <> 'member' then
    return false;
  end if;

  if not exists (
    select 1
    from public.workspaces w
    where w.id = p_workspace_id
      and w.archived_at is null
  ) then
    return false;
  end if;

  if p_category_id is not null and not exists (
    select 1
    from public.categories c
    where c.id = p_category_id
      and c.workspace_id = p_workspace_id
  ) then
    return false;
  end if;

  if public.has_workspace_role(p_workspace_id, array['owner', 'admin']) then
    return true;
  end if;

  if exists (
    select 1
    from public.workspace_members wm
    join public.workspaces w on w.id = wm.workspace_id
    where wm.workspace_id = p_workspace_id
      and wm.user_id = v_user_id
      and wm.status = 'active'
      and wm.category_scope = 'all'
      and w.archived_at is null
  ) then
    return true;
  end if;

  if p_category_id is null then
    return exists (
      select 1
      from public.workspace_members wm
      join public.workspaces w on w.id = wm.workspace_id
      where wm.workspace_id = p_workspace_id
        and wm.user_id = v_user_id
        and wm.status = 'active'
        and wm.include_uncategorized = true
        and w.archived_at is null
    );
  end if;

  return exists (
    select 1
    from public.workspace_members wm
    join public.workspaces w on w.id = wm.workspace_id
    join public.member_category_access mca
      on mca.member_id = wm.id
     and mca.workspace_id = wm.workspace_id
    join public.categories c
      on c.id = mca.category_id
     and c.workspace_id = wm.workspace_id
    where wm.workspace_id = p_workspace_id
      and wm.user_id = v_user_id
      and wm.status = 'active'
      and w.archived_at is null
      and mca.category_id = p_category_id
  );
end;
$$;

revoke all on function public.can_access_category(uuid, uuid) from public, anon;
grant execute on function public.can_access_category(uuid, uuid) to authenticated;

commit;
