-- Stockroom SaaS Migration: Optimize Stock Movement Pagination & Keyset Index
-- Target: PostgreSQL 15+ / Supabase
-- Depends on: 20261128000001_initial_schema.sql
-- Description:
--   Creates a composite index on public.stock_movements (workspace_id, occurred_at DESC, id DESC)
--   to ensure high-performance, deterministic cursor-based pagination for large movement histories.

begin;

drop index if exists public.stock_movements_workspace_occurred_id_idx;

create index stock_movements_workspace_occurred_id_idx
  on public.stock_movements (workspace_id, occurred_at desc, id desc);

notify pgrst, 'reload schema';

commit;
