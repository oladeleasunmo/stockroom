-- Stockroom SaaS Security Remediation Migration 1: Categories SELECT RLS Fix
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 20261128000001_initial_schema.sql,
--             20261129000002_workspace_onboarding_foundation.sql,
--             20261129000003_inventory_integrity_and_category_hardening.sql
-- Description: Fixes categories INSERT ... RETURNING for Owners, Admins, and all-scope
--              category-managing Staff by checking role/scope before can_access_category(),
--              while preserving restricted category visibility, cross-workspace protections,
--              archived-workspace exclusion, and fail-closed actor-type verification.

begin;

drop policy if exists "Workspace members can view categories per scope" on public.categories;

create policy "Workspace members can view categories per scope"
  on public.categories for select
  using (
    public.current_actor_type() = 'member'
    and public.has_workspace_access(workspace_id)
    and (
      public.has_workspace_role(workspace_id, array['owner', 'admin'])
      or exists (
        select 1
        from public.workspace_members wm
        where wm.workspace_id = categories.workspace_id
          and wm.user_id = auth.uid()
          and wm.status = 'active'
          and wm.category_scope = 'all'
      )
      or public.can_access_category(workspace_id, id)
    )
  );

notify pgrst, 'reload schema';

commit;
