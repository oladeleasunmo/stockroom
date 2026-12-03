-- Stockroom SaaS Database Schema Migration v1.4.1 (Narrowly Scoped get_permission Fix)
-- Target: PostgreSQL 15+ / Supabase
-- Description: Updates public.get_permission() to robustly handle SQL NULL, non-object JSON values, missing keys, malformed non-boolean values, and explicit JSON booleans.

-- ============================================================================
-- 1. PROFILES (Linked to Supabase Auth Users)
-- ============================================================================
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null check (char_length(btrim(full_name)) > 0),
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Users can view their own profile"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Users can update their own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- ============================================================================
-- 2. WORKSPACES
-- ============================================================================
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  business_name text not null check (char_length(btrim(business_name)) > 0),
  business_info text not null default '',
  currency text not null default 'GBP' check (char_length(btrim(currency)) between 2 and 10),
  low_stock_alerts boolean not null default true,
  weekly_digest boolean not null default true,
  created_by uuid not null references public.profiles(id),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspaces_id_key unique (id)
);

alter table public.workspaces enable row level security;

-- ============================================================================
-- 3. WORKSPACE MEMBERS (Roles & Access)
-- ============================================================================
create table public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'staff', 'viewer')),
  category_scope text not null default 'all' check (category_scope in ('all', 'restricted')),
  include_uncategorized boolean not null default false,
  permissions jsonb not null default '{}'::jsonb,
  status text not null default 'active' check (status in ('active', 'suspended')),
  invited_by uuid references public.profiles(id),
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspace_members_user_workspace_key unique (workspace_id, user_id),
  constraint workspace_members_workspace_id_id_key unique (workspace_id, id)
);

alter table public.workspace_members enable row level security;

-- ============================================================================
-- 4. WORKSPACE INVITATIONS
-- ============================================================================
create table public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin', 'staff', 'viewer')),
  category_scope text not null default 'all' check (category_scope in ('all', 'restricted')),
  permissions jsonb not null default '{}'::jsonb,
  token_hash text not null unique,
  invited_by uuid not null references public.profiles(id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint workspace_invitations_workspace_id_id_key unique (workspace_id, id)
);

create unique index workspace_invitations_active_email_idx
  on public.workspace_invitations (workspace_id, lower(email))
  where accepted_at is null and revoked_at is null;

alter table public.workspace_invitations enable row level security;

-- ============================================================================
-- 5. CATEGORIES
-- ============================================================================
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  legacy_id text,
  name text not null check (char_length(btrim(name)) > 0),
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint categories_workspace_id_id_key unique (workspace_id, id)
);

create unique index categories_workspace_name_idx
  on public.categories (workspace_id, lower(btrim(name)));

create unique index categories_workspace_legacy_id_idx
  on public.categories (workspace_id, legacy_id)
  where legacy_id is not null;

alter table public.categories enable row level security;

-- ============================================================================
-- 6. INVITATION CATEGORY ACCESS (Composite workspace foreign keys)
-- ============================================================================
create table public.invitation_category_access (
  invitation_id uuid not null,
  category_id uuid not null,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  primary key (invitation_id, category_id),
  constraint invitation_category_invitation_fk foreign key (workspace_id, invitation_id)
    references public.workspace_invitations(workspace_id, id) on delete cascade,
  constraint invitation_category_category_fk foreign key (workspace_id, category_id)
    references public.categories(workspace_id, id) on delete cascade
);

alter table public.invitation_category_access enable row level security;

-- ============================================================================
-- 7. PIN USERS (Workspace-scoped temporary operators)
-- ============================================================================
create table public.pin_users (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  username text not null check (char_length(btrim(username)) between 2 and 40),
  display_name text not null check (char_length(btrim(display_name)) > 0),
  role text not null default 'staff' check (role in ('staff', 'viewer')),
  category_scope text not null default 'restricted' check (category_scope in ('all', 'restricted')),
  include_uncategorized boolean not null default false,
  permissions jsonb not null default '{}'::jsonb,
  pin_hash text not null,
  pin_version integer not null default 1,
  is_active boolean not null default true,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  expires_at timestamptz,
  last_login_at timestamptz,
  revoked_at timestamptz,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pin_users_workspace_id_id_key unique (workspace_id, id)
);

create unique index pin_users_workspace_username_idx
  on public.pin_users (workspace_id, lower(btrim(username)));

alter table public.pin_users enable row level security;

-- ============================================================================
-- 8. PIN SESSIONS (Revocable temporary operator sessions)
-- ============================================================================
create table public.pin_sessions (
  id uuid primary key default gen_random_uuid(),
  pin_user_id uuid not null,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  pin_version integer not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  ip_address inet,
  user_agent text,
  created_at timestamptz not null default now(),
  constraint pin_sessions_pin_user_fk foreign key (workspace_id, pin_user_id)
    references public.pin_users(workspace_id, id) on delete cascade
);

create index pin_sessions_lookup_idx on public.pin_sessions (pin_user_id, revoked_at, expires_at);

alter table public.pin_sessions enable row level security;

-- ============================================================================
-- 9. MEMBER CATEGORY ACCESS (Normalized with composite FKs)
-- ============================================================================
create table public.member_category_access (
  member_id uuid not null,
  category_id uuid not null,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  primary key (member_id, category_id),
  constraint member_category_member_fk foreign key (workspace_id, member_id)
    references public.workspace_members(workspace_id, id) on delete cascade,
  constraint member_category_category_fk foreign key (workspace_id, category_id)
    references public.categories(workspace_id, id) on delete cascade
);

alter table public.member_category_access enable row level security;

-- ============================================================================
-- 10. PIN USER CATEGORY ACCESS (Normalized with composite FKs)
-- ============================================================================
create table public.pin_user_category_access (
  pin_user_id uuid not null,
  category_id uuid not null,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  primary key (pin_user_id, category_id),
  constraint pin_user_category_user_fk foreign key (workspace_id, pin_user_id)
    references public.pin_users(workspace_id, id) on delete cascade,
  constraint pin_user_category_category_fk foreign key (workspace_id, category_id)
    references public.categories(workspace_id, id) on delete cascade
);

alter table public.pin_user_category_access enable row level security;

-- ============================================================================
-- 11. PRODUCTS
-- ============================================================================
create table public.products (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  category_id uuid,
  legacy_id text,
  name text not null check (char_length(btrim(name)) > 0),
  sku text not null check (char_length(btrim(sku)) > 0),
  description text not null default '',
  unit_cost numeric(12, 2) not null default 0 check (unit_cost >= 0),
  selling_price numeric(12, 2) not null default 0 check (selling_price >= 0),
  quantity integer not null default 0 check (quantity >= 0),
  reorder_level integer not null default 0 check (reorder_level >= 0),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_workspace_id_id_key unique (workspace_id, id),
  constraint products_category_fk foreign key (workspace_id, category_id)
    references public.categories(workspace_id, id) on delete restrict
);

create unique index products_workspace_sku_active_idx
  on public.products (workspace_id, lower(btrim(sku)))
  where archived_at is null;

create unique index products_workspace_legacy_id_idx
  on public.products (workspace_id, legacy_id)
  where legacy_id is not null;

create index products_workspace_category_idx on public.products (workspace_id, category_id);
create index products_workspace_updated_idx on public.products (workspace_id, updated_at desc);

alter table public.products enable row level security;

-- ============================================================================
-- 12. STOCK MOVEMENTS (Audit Ledger)
-- ============================================================================
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  product_id uuid not null,
  legacy_id text,
  type text not null check (type in ('incoming', 'outgoing', 'adjustment')),
  quantity integer not null, -- Signed delta for adjustments/incoming/outgoing
  previous_stock integer not null check (previous_stock >= 0),
  updated_stock integer not null check (updated_stock >= 0),
  occurred_at timestamptz not null default now(),
  notes text not null check (char_length(btrim(notes)) > 0),
  actor_type text not null check (actor_type in ('member', 'pin_user', 'import', 'system')),
  actor_member_id uuid references public.profiles(id) on delete set null,
  actor_pin_user_id uuid references public.pin_users(id) on delete set null,
  actor_name_snapshot text not null,
  product_name_snapshot text not null,
  product_sku_snapshot text not null,
  idempotency_key uuid,
  created_at timestamptz not null default now(),
  constraint stock_movements_product_fk foreign key (workspace_id, product_id)
    references public.products(workspace_id, id) on delete restrict,
  constraint stock_movements_type_logic check (
    (type = 'incoming' and quantity >= 1 and updated_stock = previous_stock + quantity) or
    (type = 'outgoing' and quantity >= 1 and updated_stock = previous_stock - quantity) or
    (type = 'adjustment' and updated_stock = previous_stock + quantity and updated_stock >= 0)
  )
);

create unique index stock_movements_idempotency_idx
  on public.stock_movements (workspace_id, idempotency_key)
  where idempotency_key is not null;

create index stock_movements_occurred_idx on public.stock_movements (workspace_id, occurred_at desc);
create index stock_movements_product_occurred_idx on public.stock_movements (workspace_id, product_id, occurred_at desc);

alter table public.stock_movements enable row level security;

-- ============================================================================
-- 13. AUDIT LOGS
-- ============================================================================
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_type text not null check (actor_type in ('member', 'pin_user', 'system')),
  actor_id uuid,
  actor_name_snapshot text not null,
  action text not null,
  target_type text not null,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_logs_workspace_created_idx on public.audit_logs (workspace_id, created_at desc);

alter table public.audit_logs enable row level security;

-- ============================================================================
-- 14. HARDENED SECURITY HELPER FUNCTIONS (search_path = '')
-- ============================================================================

create or replace function public.current_actor_type()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(current_setting('request.jwt.claim.actor_type', true), ''), 'member');
$$;

create or replace function public.has_workspace_access(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = auth.uid()
      and wm.status = 'active'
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
    select 1 from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = auth.uid()
      and wm.status = 'active'
      and wm.role = any(p_roles)
  );
$$;

create or replace function public.is_last_active_owner(p_workspace_id uuid, p_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.role = 'owner'
      and wm.status = 'active'
      and wm.id <> p_member_id
  );
$$;

create or replace function public.can_access_category(p_workspace_id uuid, p_category_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.has_workspace_role(p_workspace_id, array['owner', 'admin']) then
    return true;
  end if;

  if exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = auth.uid()
      and wm.status = 'active'
      and wm.category_scope = 'all'
  ) then
    return true;
  end if;

  if p_category_id is null then
    return exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = p_workspace_id
        and wm.user_id = auth.uid()
        and wm.status = 'active'
        and wm.include_uncategorized = true
    );
  end if;

  return exists (
    select 1 from public.workspace_members wm
    join public.member_category_access mca on mca.member_id = wm.id
    where wm.workspace_id = p_workspace_id
      and wm.user_id = auth.uid()
      and wm.status = 'active'
      and mca.category_id = p_category_id
  );
end;
$$;

-- Precise fail-closed JSONB boolean permission helper (v1.4.1)
create or replace function public.get_permission(p_permissions jsonb, p_key text, p_default boolean)
returns boolean
language plpgsql
immutable
security definer
set search_path = ''
as $$
begin
  -- 1. If p_permissions is SQL NULL, return p_default
  if p_permissions is null then
    return p_default;
  end if;

  -- 2. If p_permissions is not a JSON object (e.g. array, string, number, boolean), return false
  if jsonb_typeof(p_permissions) <> 'object' then
    return false;
  end if;

  -- 3. If the requested key is absent from a valid JSON object, return p_default
  if not (p_permissions ? p_key) then
    return p_default;
  end if;

  -- 4 & 5. If the key exists, check if its value is a JSON boolean. If yes, return its boolean value. If no, return false.
  if jsonb_typeof(p_permissions -> p_key) = 'boolean' then
    return (p_permissions ->> p_key)::boolean;
  else
    return false;
  end if;
end;
$$;

-- ============================================================================
-- 15. SECURE MEMBERSHIP MUTATION RPC (Concurrency-safe owner protection)
-- ============================================================================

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
  -- 1. Acquire transaction advisory lock for workspace membership mutations
  v_lock_key := ('x' || substr(md5('workspace_member_mutation:' || p_workspace_id::text), 1, 16))::bit(64)::bigint;
  perform pg_advisory_xact_lock(v_lock_key);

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

-- ============================================================================
-- 16. ROW LEVEL SECURITY POLICIES (Closed admin-to-admin INSERT gap)
-- ============================================================================

-- Workspaces
create policy "Members can view their workspaces"
  on public.workspaces for select
  using (public.has_workspace_access(id));

create policy "Owners and admins can update workspaces"
  on public.workspaces for update
  using (public.has_workspace_role(id, array['owner', 'admin']))
  with check (public.has_workspace_role(id, array['owner', 'admin']));

-- Workspace Members (Strict INSERT privilege separation)
create policy "Members can view workspace members"
  on public.workspace_members for select
  using (public.has_workspace_access(workspace_id));

create policy "Authorized owners and admins can insert members"
  on public.workspace_members for insert
  with check (
    (
      public.has_workspace_role(workspace_id, array['owner']) and
      role in ('owner', 'admin', 'staff', 'viewer')
    ) or (
      public.has_workspace_role(workspace_id, array['admin']) and
      role in ('staff', 'viewer')
    )
  );

create policy "No direct client update on workspace_members"
  on public.workspace_members for update
  using (false);

create policy "No direct client delete on workspace_members"
  on public.workspace_members for delete
  using (false);

-- Categories
create policy "Workspace members can view categories per scope"
  on public.categories for select
  using (public.has_workspace_access(workspace_id) and public.can_access_category(workspace_id, id));

create policy "Authorized members can insert categories"
  on public.categories for insert
  with check (
    public.has_workspace_role(workspace_id, array['owner', 'admin']) or
    exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = categories.workspace_id
        and wm.user_id = auth.uid()
        and wm.status = 'active'
        and wm.role = 'staff'
        and public.get_permission(wm.permissions, 'can_manage_categories', false) = true
    )
  );

create policy "Authorized members can update categories"
  on public.categories for update
  using (
    public.has_workspace_role(workspace_id, array['owner', 'admin']) or
    exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = categories.workspace_id
        and wm.user_id = auth.uid()
        and wm.status = 'active'
        and wm.role = 'staff'
        and public.get_permission(wm.permissions, 'can_manage_categories', false) = true
    )
  )
  with check (
    public.has_workspace_role(workspace_id, array['owner', 'admin']) or
    exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = categories.workspace_id
        and wm.user_id = auth.uid()
        and wm.status = 'active'
        and wm.role = 'staff'
        and public.get_permission(wm.permissions, 'can_manage_categories', false) = true
    )
  );

create policy "Authorized members can delete categories"
  on public.categories for delete
  using (
    public.has_workspace_role(workspace_id, array['owner', 'admin']) or
    exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = categories.workspace_id
        and wm.user_id = auth.uid()
        and wm.status = 'active'
        and wm.role = 'staff'
        and public.get_permission(wm.permissions, 'can_manage_categories', false) = true
    )
  );

-- Products (Strict capability enforcement with fail-closed JSONB helpers)
create policy "Workspace members can view products per category scope"
  on public.products for select
  using (public.has_workspace_access(workspace_id) and public.can_access_category(workspace_id, category_id));

create policy "Owners, admins, and permitted staff can create products"
  on public.products for insert
  with check (
    public.has_workspace_access(workspace_id) and
    public.can_access_category(workspace_id, category_id) and
    (
      public.has_workspace_role(workspace_id, array['owner', 'admin']) or
      exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = products.workspace_id
          and wm.user_id = auth.uid()
          and wm.status = 'active'
          and wm.role = 'staff'
          and public.get_permission(wm.permissions, 'can_create_products', false) = true
      )
    )
  );

create policy "Owners, admins, and permitted staff can update products"
  on public.products for update
  using (
    public.has_workspace_access(workspace_id) and
    public.can_access_category(workspace_id, category_id) and
    (
      public.has_workspace_role(workspace_id, array['owner', 'admin']) or
      exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = products.workspace_id
          and wm.user_id = auth.uid()
          and wm.status = 'active'
          and wm.role = 'staff'
          and public.get_permission(wm.permissions, 'can_edit_products', false) = true
      )
    )
  )
  with check (
    public.has_workspace_access(workspace_id) and
    public.can_access_category(workspace_id, category_id) and
    (
      public.has_workspace_role(workspace_id, array['owner', 'admin']) or
      exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = products.workspace_id
          and wm.user_id = auth.uid()
          and wm.status = 'active'
          and wm.role = 'staff'
          and public.get_permission(wm.permissions, 'can_edit_products', false) = true
      )
    )
  );

create policy "Owners, admins, or permitted staff can delete products (when no movement history exists)"
  on public.products for delete
  using (
    public.has_workspace_access(workspace_id) and
    public.can_access_category(workspace_id, category_id) and
    (
      public.has_workspace_role(workspace_id, array['owner', 'admin']) or
      exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = products.workspace_id
          and wm.user_id = auth.uid()
          and wm.status = 'active'
          and wm.role = 'staff'
          and public.get_permission(wm.permissions, 'can_delete_products', false) = true
      )
    ) and
    not exists (
      select 1 from public.stock_movements sm
      where sm.product_id = products.id
    )
  );

-- Stock Movements (Append-only ledger with secure SELECT joining products)
create policy "Workspace members can view stock movements per category scope"
  on public.stock_movements for select
  using (
    public.has_workspace_access(workspace_id) and
    exists (
      select 1 from public.products p
      where p.id = stock_movements.product_id
        and p.workspace_id = stock_movements.workspace_id
        and public.can_access_category(workspace_id, p.category_id)
    )
  );

create policy "No direct client insert/update/delete on stock_movements"
  on public.stock_movements for insert
  with check (false);

-- Audit Logs
create policy "Owners and admins can view audit logs"
  on public.audit_logs for select
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']));

create policy "No client modification of audit logs"
  on public.audit_logs for insert
  with check (false);

-- ============================================================================
-- 17. ATOMIC STOCK MOVEMENT RPC FUNCTION (Corrected Authorization & Idempotency Order)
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

  -- 2. Verify workspace access and role/permissions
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

-- Explicit GRANT and REVOKE with complete function signatures
revoke all on function public.record_stock_movement(uuid, uuid, text, integer, text, uuid) from public, anon;
grant execute on function public.record_stock_movement(uuid, uuid, text, integer, text, uuid) to authenticated;

revoke all on function public.current_actor_type() from public, anon;
grant execute on function public.current_actor_type() to authenticated;

revoke all on function public.has_workspace_access(uuid) from public, anon;
grant execute on function public.has_workspace_access(uuid) to authenticated;

revoke all on function public.has_workspace_role(uuid, text[]) from public, anon;
grant execute on function public.has_workspace_role(uuid, text[]) to authenticated;

revoke all on function public.is_last_active_owner(uuid, uuid) from public, anon;
grant execute on function public.is_last_active_owner(uuid, uuid) to authenticated;

revoke all on function public.can_access_category(uuid, uuid) from public, anon;
grant execute on function public.can_access_category(uuid, uuid) to authenticated;

revoke all on function public.get_permission(jsonb, text, boolean) from public, anon;
grant execute on function public.get_permission(jsonb, text, boolean) to authenticated;

revoke all on function public.update_workspace_member(uuid, uuid, text, text) from public, anon;
grant execute on function public.update_workspace_member(uuid, uuid, text, text) to authenticated;
