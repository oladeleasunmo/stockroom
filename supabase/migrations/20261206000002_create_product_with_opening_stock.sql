-- Stockroom SaaS Migration: Secure create_product RPC with Opening Stock Ledger Recording
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 20261128000001_initial_schema.sql,
--             20261129000003_inventory_integrity_and_category_hardening.sql,
--             20261203000001_staff_product_insert_rls.sql
-- Description:
--   1. Introduces an atomic SECURITY DEFINER RPC create_product(...) to handle product
--      creation and opening stock movement ledger recording in a single transaction.
--   2. Enforces fail-closed role checks (Owners, Admins, permitted Staff; Viewers denied).
--   3. Evaluates public.can_access_category() for all products (assigned and uncategorized).
--   4. Requires 'can_record_incoming' permission for staff when initial quantity > 0.
--   5. Validates input bounds strictly without silent clamping and records opening stock
--      in stock_movements as an incoming movement (previous_stock = 0, updated_stock = initial_quantity).

begin;

create or replace function public.create_product(
  p_workspace_id uuid,
  p_name text,
  p_sku text,
  p_category_id uuid default null,
  p_description text default '',
  p_unit_cost numeric default 0,
  p_selling_price numeric default 0,
  p_initial_quantity integer default 0,
  p_reorder_level integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_member record;
  v_name text;
  v_sku text;
  v_category_id uuid;
  v_description text;
  v_unit_cost numeric;
  v_selling_price numeric;
  v_initial_qty integer;
  v_reorder_level integer;
  v_product public.products%rowtype;
  v_actor_name text;
  v_movement_id uuid;
begin
  -- 1. Validate authentication and active workspace access
  if v_user_id is null or p_workspace_id is null or not public.has_workspace_access(p_workspace_id) then
    raise exception 'Unauthorized: Workspace not found, archived, or access denied.';
  end if;

  select * into v_member
  from public.workspace_members
  where workspace_id = p_workspace_id
    and user_id = v_user_id
    and status = 'active';

  if not found then
    raise exception 'Unauthorized: User is not an active member of this workspace.';
  end if;

  -- 2. Fail-closed role validation & permission checks
  if v_member.role = 'viewer' then
    raise exception 'Unauthorized: Viewers cannot create products.';
  end if;

  if v_member.role not in ('owner', 'admin', 'staff') then
    raise exception 'Unauthorized: Invalid member role for product creation.';
  end if;

  if v_member.role = 'staff' then
    if public.get_permission(v_member.permissions, 'can_create_products', true) = false then
      raise exception 'Unauthorized: Staff role lacks permission to create products.';
    end if;
  end if;

  -- 3. Strict input validation (no silent clamping)
  if p_initial_quantity is null or p_initial_quantity < 0 then
    raise exception 'Initial quantity cannot be negative.';
  end if;
  if p_initial_quantity > 1000000000 then
    raise exception 'Initial quantity exceeds maximum allowed bounds.';
  end if;

  if p_unit_cost is null or p_unit_cost < 0 then
    raise exception 'Unit cost cannot be negative.';
  end if;
  if p_selling_price is null or p_selling_price < 0 then
    raise exception 'Selling price cannot be negative.';
  end if;
  if p_unit_cost > 1000000000 or p_selling_price > 1000000000 then
    raise exception 'Price exceeds maximum allowed bounds.';
  end if;

  if p_reorder_level is null or p_reorder_level < 0 then
    raise exception 'Reorder level cannot be negative.';
  end if;
  if p_reorder_level > 2147483647 then
    raise exception 'Reorder level exceeds maximum integer capacity.';
  end if;

  v_name := btrim(coalesce(p_name, ''));
  if v_name = '' then
    raise exception 'Product name is required.';
  end if;
  if char_length(v_name) > 120 then
    raise exception 'Product name must be 120 characters or fewer.';
  end if;

  v_sku := upper(btrim(coalesce(p_sku, '')));
  if v_sku = '' then
    raise exception 'Product SKU is required.';
  end if;
  if char_length(v_sku) > 50 then
    raise exception 'Product SKU must be 50 characters or fewer.';
  end if;

  v_category_id := p_category_id;
  v_description := btrim(coalesce(p_description, ''));
  if char_length(v_description) > 1000 then
    raise exception 'Product description must be 1000 characters or fewer.';
  end if;

  v_unit_cost := p_unit_cost;
  v_selling_price := p_selling_price;
  v_initial_qty := p_initial_quantity;
  v_reorder_level := p_reorder_level;

  -- 4. Category existence and permission authorization (handles both assigned and uncategorized/NULL)
  if v_category_id is not null then
    if not exists (
      select 1 from public.categories
      where id = v_category_id
        and workspace_id = p_workspace_id
    ) then
      raise exception 'Selected category not found in this workspace.';
    end if;
  end if;

  if not public.can_access_category(p_workspace_id, v_category_id) then
    raise exception 'Product not found or access restricted.';
  end if;

  -- 5. If initial quantity > 0, enforce incoming stock recording permission for staff
  if v_initial_qty > 0 and v_member.role = 'staff' then
    if public.get_permission(v_member.permissions, 'can_record_incoming', true) = false then
      raise exception 'Unauthorized: Staff role lacks permission to record opening stock movements.';
    end if;
  end if;

  -- 6. Insert product row
  insert into public.products (
    workspace_id,
    category_id,
    name,
    sku,
    description,
    unit_cost,
    selling_price,
    quantity,
    reorder_level
  ) values (
    p_workspace_id,
    v_category_id,
    v_name,
    v_sku,
    v_description,
    v_unit_cost,
    v_selling_price,
    v_initial_qty,
    v_reorder_level
  )
  returning * into v_product;

  -- 7. Record opening stock movement in ledger if initial quantity > 0
  if v_initial_qty > 0 then
    select full_name into v_actor_name
    from public.profiles
    where id = v_user_id;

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
      product_sku_snapshot
    ) values (
      p_workspace_id,
      v_product.id,
      'incoming',
      v_initial_qty,
      0,
      v_initial_qty,
      'Opening stock upon product creation',
      'member',
      v_user_id,
      coalesce(v_actor_name, 'Workspace User'),
      v_product.name,
      v_product.sku
    )
    returning id into v_movement_id;
  end if;

  -- 8. Return row matching frontend product contract
  return jsonb_build_object(
    'id', v_product.id,
    'category_id', v_product.category_id,
    'name', v_product.name,
    'sku', v_product.sku,
    'description', v_product.description,
    'unit_cost', v_product.unit_cost,
    'selling_price', v_product.selling_price,
    'quantity', v_product.quantity,
    'reorder_level', v_product.reorder_level,
    'created_at', v_product.created_at,
    'updated_at', v_product.updated_at
  );
end;
$$;

revoke all on function public.create_product(uuid, text, text, uuid, text, numeric, numeric, integer, integer) from public, anon;
grant execute on function public.create_product(uuid, text, text, uuid, text, numeric, numeric, integer, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
