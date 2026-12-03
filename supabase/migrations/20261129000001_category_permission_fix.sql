-- Stockroom SaaS Follow-up Migration: Category Permission Fix
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 20261128000001_initial_schema.sql
-- Description: Enforces workspace access and category-level scope checks across categories INSERT, UPDATE, and DELETE RLS policies.

-- ============================================================================
-- 1. CATEGORIES INSERT POLICY
-- ============================================================================
-- Owners/admins retain full category creation capabilities.
-- Staff with can_manage_categories = true may create categories only when category_scope = 'all',
-- preventing restricted staff from creating categories outside their accessible scope.

drop policy if exists "Authorized members can insert categories" on public.categories;

create policy "Authorized members can insert categories"
  on public.categories for insert
  with check (
    public.has_workspace_access(workspace_id) and
    (
      public.has_workspace_role(workspace_id, array['owner', 'admin']) or
      exists (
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
-- 2. CATEGORIES UPDATE POLICY
-- ============================================================================
-- Requires active workspace access and category-level scope via can_access_category()
-- in both USING and WITH CHECK so restricted staff cannot modify unassigned categories.

drop policy if exists "Authorized members can update categories" on public.categories;

create policy "Authorized members can update categories"
  on public.categories for update
  using (
    public.has_workspace_access(workspace_id) and
    public.can_access_category(workspace_id, id) and
    (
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
  )
  with check (
    public.has_workspace_access(workspace_id) and
    public.can_access_category(workspace_id, id) and
    (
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
  );

-- ============================================================================
-- 3. CATEGORIES DELETE POLICY
-- ============================================================================
-- Requires active workspace access and category-level scope via can_access_category()
-- so restricted staff cannot delete unassigned empty categories via unfiltered statements.

drop policy if exists "Authorized members can delete categories" on public.categories;

create policy "Authorized members can delete categories"
  on public.categories for delete
  using (
    public.has_workspace_access(workspace_id) and
    public.can_access_category(workspace_id, id) and
    (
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
  );
