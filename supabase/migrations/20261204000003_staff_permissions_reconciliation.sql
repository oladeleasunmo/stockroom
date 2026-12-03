-- Stockroom SaaS Security Remediation Migration 3: Staff Permissions Reconciliation
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 20261128000001_initial_schema.sql,
--             20261129000001_category_permission_fix.sql,
--             20261129000002_workspace_onboarding_foundation.sql,
--             20261129000003_inventory_integrity_and_category_hardening.sql,
--             20261202000001_repair_workspace_invitation_rpcs.sql,
--             20261203000001_staff_product_insert_rls.sql
-- Description:
--   1. Reconciles products UPDATE/DELETE RLS, archive_product(), and record_stock_movement()
--      with Staff operational defaults (can_edit_products, can_delete_products,
--      can_record_adjustment defaulting to true while preserving explicit false overrides,
--      category scope checks, fail-closed actor-type checks, and strict Viewer blocking).
--   2. Hardens categories INSERT/UPDATE/DELETE RLS to require current_actor_type() = 'member'
--      and wm.category_scope = 'all' across all three write operations.
--   3. Updates accept_workspace_invitation() to populate explicit Staff operational defaults
--      (with can_manage_categories = false) and '{}' for other roles, preserving all
--      security checks.
--   4. Safely backfills existing Staff members' permissions JSONB without overwriting explicit
--      true/false overrides or corrupting malformed non-object JSONB values.

begin;

-- ============================================================================
-- 1. RECONCILE PRODUCTS UPDATE & DELETE RLS POLICIES
-- ============================================================================

drop policy if exists "Owners, admins, and permitted staff can update products" on public.products;

create policy "Owners, admins, and permitted staff can update products"
  on public.products for update
  using (
    public.current_actor_type() = 'member'
    and public.has_workspace_access(workspace_id)
    and public.can_access_category(workspace_id, category_id)
    and (
      public.has_workspace_role(workspace_id, array['owner', 'admin'])
      or exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = products.workspace_id
          and wm.user_id = auth.uid()
          and wm.status = 'active'
          and wm.role = 'staff'
          and public.get_permission(wm.permissions, 'can_edit_products', true) = true
      )
    )
  )
  with check (
    public.current_actor_type() = 'member'
    and public.has_workspace_access(workspace_id)
    and public.can_access_category(workspace_id, category_id)
    and (
      public.has_workspace_role(workspace_id, array['owner', 'admin'])
      or exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = products.workspace_id
          and wm.user_id = auth.uid()
          and wm.status = 'active'
          and wm.role = 'staff'
          and public.get_permission(wm.permissions, 'can_edit_products', true) = true
      )
    )
  );

drop policy if exists "Owners, admins, or permitted staff can delete products (when no movement history exists)" on public.products;

create policy "Owners, admins, or permitted staff can delete products (when no movement history exists)"
  on public.products for delete
  using (
    public.current_actor_type() = 'member'
    and public.has_workspace_access(workspace_id)
    and public.can_access_category(workspace_id, category_id)
    and (
      public.has_workspace_role(workspace_id, array['owner', 'admin'])
      or exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = products.workspace_id
          and wm.user_id = auth.uid()
          and wm.status = 'active'
          and wm.role = 'staff'
          and public.get_permission(wm.permissions, 'can_delete_products', true) = true
      )
    )
    and not exists (
      select 1 from public.stock_movements sm
      where sm.product_id = products.id
    )
  );

-- ============================================================================
-- 2. HARDEN CATEGORIES INSERT, UPDATE, AND DELETE RLS POLICIES
-- ============================================================================

drop policy if exists "Authorized members can insert categories" on public.categories;

create policy "Authorized members can insert categories"
  on public.categories for insert
  with check (
    public.current_actor_type() = 'member'
    and public.has_workspace_access(workspace_id)
    and (
      public.has_workspace_role(workspace_id, array['owner', 'admin'])
      or exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = categories.workspace_id
          and wm.user_id = auth.uid()
          and wm.status = 'active'
          and wm.role = 'staff'
          and wm.category_scope = 'all'
          and public.get_permission(wm.permissions, 'can_manage_categories', false) = true
      )
    )
  );

drop policy if exists "Authorized members can update categories" on public.categories;

create policy "Authorized members can update categories"
  on public.categories for update
  using (
    public.current_actor_type() = 'member'
    and public.has_workspace_access(workspace_id)
    and public.can_access_category(workspace_id, id)
    and (
      public.has_workspace_role(workspace_id, array['owner', 'admin'])
      or exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = categories.workspace_id
          and wm.user_id = auth.uid()
          and wm.status = 'active'
          and wm.role = 'staff'
          and wm.category_scope = 'all'
          and public.get_permission(wm.permissions, 'can_manage_categories', false) = true
      )
    )
  )
  with check (
    public.current_actor_type() = 'member'
    and public.has_workspace_access(workspace_id)
    and public.can_access_category(workspace_id, id)
    and (
      public.has_workspace_role(workspace_id, array['owner', 'admin'])
      or exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = categories.workspace_id
          and wm.user_id = auth.uid()
          and wm.status = 'active'
          and wm.role = 'staff'
          and wm.category_scope = 'all'
          and public.get_permission(wm.permissions, 'can_manage_categories', false) = true
      )
    )
  );

drop policy if exists "Authorized members can delete categories" on public.categories;

create policy "Authorized members can delete categories"
  on public.categories for delete
  using (
    public.current_actor_type() = 'member'
    and public.has_workspace_access(workspace_id)
    and public.can_access_category(workspace_id, id)
    and (
      public.has_workspace_role(workspace_id, array['owner', 'admin'])
      or exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = categories.workspace_id
          and wm.user_id = auth.uid()
          and wm.status = 'active'
          and wm.role = 'staff'
          and wm.category_scope = 'all'
          and public.get_permission(wm.permissions, 'can_manage_categories', false) = true
      )
    )
  );

-- ============================================================================
-- 3. RECONCILE ARCHIVE_PRODUCT() RPC DEFAULT PERMISSION
-- ============================================================================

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
  if v_user_id is null or public.current_actor_type() is distinct from 'member' then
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
     and public.get_permission(v_member.permissions, 'can_delete_products', true) = false then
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
-- 4. RECONCILE RECORD_STOCK_MOVEMENT() ACTOR GUARD & DEFAULT PERMISSION
-- ============================================================================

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

  -- 2. Verify authenticated member actor and active workspace access (excludes archived workspaces)
  if v_user_id is null or public.current_actor_type() is distinct from 'member' then
    raise exception 'Unauthorized: Authentication is required to record stock movements.';
  end if;

  if not public.has_workspace_access(p_workspace_id) then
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

  if v_member.role not in ('owner', 'admin', 'staff') then
    raise exception 'Unauthorized: Member role cannot record stock movements.';
  end if;

  -- Enforce staff capabilities using fail-closed helper
  if v_member.role = 'staff' then
    if p_type = 'incoming' and public.get_permission(v_member.permissions, 'can_record_incoming', true) = false then
      raise exception 'Unauthorized: Staff role lacks permission to record incoming stock.';
    end if;
    if p_type = 'outgoing' and public.get_permission(v_member.permissions, 'can_record_outgoing', true) = false then
      raise exception 'Unauthorized: Staff role lacks permission to record outgoing stock.';
    end if;
    if p_type = 'adjustment' and public.get_permission(v_member.permissions, 'can_record_adjustment', true) = false then
      raise exception 'Unauthorized: Staff role lacks permission to record stock adjustments.';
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

-- ============================================================================
-- 5. UPDATE ACCEPT_WORKSPACE_INVITATION() TO ASSIGN STAFF DEFAULTS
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

  -- 8. Insert membership atomically with fixed operational defaults for Staff
  insert into public.workspace_members (
    workspace_id,
    user_id,
    role,
    category_scope,
    include_uncategorized,
    permissions,
    status,
    invited_by,
    joined_at
  ) values (
    v_invitation.workspace_id,
    v_user_id,
    v_invitation.role,
    v_invitation.category_scope,
    coalesce((v_invitation.permissions ->> 'include_uncategorized')::boolean, false),
    case
      when v_invitation.role = 'staff' then jsonb_build_object(
        'can_create_products', true,
        'can_edit_products', true,
        'can_delete_products', true,
        'can_record_incoming', true,
        'can_record_outgoing', true,
        'can_record_adjustment', true,
        'can_manage_categories', false
      )
      else '{}'::jsonb
    end,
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

-- ============================================================================
-- 6. SAFE, IDEMPOTENT STAFF PERMISSIONS BACKFILL
-- ============================================================================

with staff_defaults as (
  select jsonb_build_object(
    'can_create_products', true,
    'can_edit_products', true,
    'can_delete_products', true,
    'can_record_incoming', true,
    'can_record_outgoing', true,
    'can_record_adjustment', true,
    'can_manage_categories', false
  ) as val
)
update public.workspace_members wm
set permissions = case
      when wm.permissions is null then d.val
      else d.val || wm.permissions
    end,
    updated_at = now()
from staff_defaults d
where wm.role = 'staff'
  and (wm.permissions is null or jsonb_typeof(wm.permissions) = 'object')
  and wm.permissions is distinct from (
    case
      when wm.permissions is null then d.val
      else d.val || wm.permissions
    end
  );

notify pgrst, 'reload schema';

commit;
