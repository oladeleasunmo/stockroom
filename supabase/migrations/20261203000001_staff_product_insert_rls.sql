-- Stockroom SaaS Follow-up Migration: Staff Product INSERT RLS Fix
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 20261128000001_initial_schema.sql,
--             20261129000002_workspace_onboarding_foundation.sql,
--             20261129000003_inventory_integrity_and_category_hardening.sql
--
-- Root cause:
--   workspace_members.permissions defaults to '{}'::jsonb, and workspace onboarding /
--   accept_workspace_invitation() do not populate '{"can_create_products": true}'.
--   Because the initial products INSERT policy called:
--     public.get_permission(wm.permissions, 'can_create_products', false) = true
--   missing keys evaluated to FALSE, blocking active staff members (including restricted
--   staff creating products inside their assigned categories) with a 42501 RLS error.
--
-- Fix:
--   Default missing 'can_create_products' permission to TRUE for active staff members
--   (consistent with record_stock_movement defaults for incoming/outgoing), while still
--   enforcing workspace membership, category access scope, explicit false overrides,
--   and strict Viewer read-only exclusion.

begin;

drop policy if exists "Owners, admins, and permitted staff can create products" on public.products;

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
          and public.get_permission(wm.permissions, 'can_create_products', true) = true
      )
    )
  );

notify pgrst, 'reload schema';

commit;
