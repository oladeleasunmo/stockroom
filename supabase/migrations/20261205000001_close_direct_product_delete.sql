-- Stockroom SaaS Security Remediation Migration: Close Direct Product Delete (QA Phase A)
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 20261128000001_initial_schema.sql,
--             20261129000003_inventory_integrity_and_category_hardening.sql,
--             20261204000003_staff_permissions_reconciliation.sql
-- Description:
--   1. Drops the permissive DELETE RLS policy on public.products and replaces it with
--      a fail-closed DELETE policy (using (false)).
--   2. Revokes direct DELETE table privileges on public.products from public, anon,
--      and authenticated clients so all product removals flow exclusively through
--      public.archive_product(uuid, uuid) with full permission and audit logging.
--   3. Preserves existing SELECT, INSERT, UPDATE policies/privileges and archive_product().

begin;

-- ============================================================================
-- 1. REPLACE PRODUCTS DELETE RLS WITH FAIL-CLOSED POLICY
-- ============================================================================

drop policy if exists "Owners, admins, or permitted staff can delete products (when no movement history exists)" on public.products;
drop policy if exists "No direct client delete on products" on public.products;

create policy "No direct client delete on products"
  on public.products for delete
  using (false);

-- ============================================================================
-- 2. REVOKE DIRECT CLIENT DELETE PRIVILEGE ON PUBLIC.PRODUCTS
-- ============================================================================

revoke delete on public.products from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
