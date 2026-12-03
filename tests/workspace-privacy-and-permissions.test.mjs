import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { after, before } from "node:test";
import { createServer } from "vite";

const repoRoot = process.cwd();

function readRepoFile(relativePath) {
  return fs.readFileSync(path.join(repoRoot, relativePath), "utf8");
}

let viteServer;
let auth;
let workspaces;

before(async () => {
  viteServer = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
  });
  auth = await viteServer.ssrLoadModule("/src/lib/auth.ts");
  workspaces = await viteServer.ssrLoadModule("/src/lib/workspaces.ts");
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

test("migration 20261204000002 closes direct workspace_members writes, protects member directory, and masks workspace metadata", () => {
  const migration2 = readRepoFile(
    "supabase/migrations/20261204000002_workspace_metadata_and_member_privacy.sql",
  );

  // 1. workspace_members SELECT RLS: self active row in non-archived workspace OR owner/admin
  assert.match(
    migration2,
    /create policy "Members can view workspace members"\s+on public\.workspace_members for select\s+using \(\s+public\.current_actor_type\(\) = 'member'[\s\S]*?user_id = auth\.uid\(\)\s+and status = 'active'[\s\S]*?w\.archived_at is null[\s\S]*?or public\.has_workspace_role\(workspace_id, array\['owner', 'admin'\]\)/,
  );

  // 2. Direct client INSERT/UPDATE/DELETE closed while SELECT remains granted for RLS subqueries
  assert.match(
    migration2,
    /drop policy if exists "Authorized owners and admins can insert members" on public\.workspace_members;/,
  );
  assert.match(
    migration2,
    /create policy "No direct client insert on workspace_members"\s+on public\.workspace_members for insert\s+with check \(false\);/,
  );
  assert.match(
    migration2,
    /revoke insert, update, delete on public\.workspace_members from public, anon, authenticated;/,
  );
  assert.doesNotMatch(
    migration2,
    /revoke\s+(?:all|select)\s+on\s+public\.workspace_members/i,
  );

  // 3. public.workspaces SELECT RLS & column-level privileges
  assert.match(
    migration2,
    /create policy "Members can view their workspaces"\s+on public\.workspaces for select\s+using \(\s+public\.current_actor_type\(\) = 'member'\s+and public\.has_workspace_access\(id\)\s+\);/,
  );
  assert.match(
    migration2,
    /revoke select on public\.workspaces from public, anon, authenticated;/,
  );
  assert.match(
    migration2,
    /grant select \(id, business_name, currency, archived_at\) on public\.workspaces to authenticated;/,
  );

  // 4. list_workspace_members restricted to Owners and Admins with profile fallback
  assert.match(
    migration2,
    /create or replace function public\.list_workspace_members\([\s\S]*?public\.has_workspace_role\(p_workspace_id, array\['owner', 'admin'\]\)[\s\S]*?left join public\.profiles p on p\.id = wm\.user_id[\s\S]*?revoke all on function public\.list_workspace_members\(uuid\) from public, anon;/,
  );

  // 5. list_user_workspace_memberships RPC masks sensitive columns and viewer permissions
  assert.match(
    migration2,
    /create or replace function public\.list_user_workspace_memberships\(\)[\s\S]*?v_user_id uuid := auth\.uid\(\);[\s\S]*?when wm\.role = 'viewer' then '\{\}'::jsonb[\s\S]*?case when wm\.role in \('owner', 'admin'\) then w\.slug else null end as slug[\s\S]*?case when wm\.role in \('owner', 'admin'\) then w\.business_info else null end as business_info[\s\S]*?case when wm\.role in \('owner', 'admin'\) then w\.low_stock_alerts else null end as low_stock_alerts[\s\S]*?case when wm\.role in \('owner', 'admin'\) then w\.weekly_digest else null end as weekly_digest[\s\S]*?where wm\.user_id = v_user_id\s+and wm\.status = 'active'\s+and w\.archived_at is null[\s\S]*?revoke all on function public\.list_user_workspace_memberships\(\) from public, anon;/,
  );

  // 6. update_workspace_settings RPC restricted to Owners & Admins
  assert.match(
    migration2,
    /create or replace function public\.update_workspace_settings\([\s\S]*?public\.has_workspace_role\(p_workspace_id, array\['owner', 'admin'\]\)[\s\S]*?revoke all on function public\.update_workspace_settings\(uuid, text, text, text, boolean, boolean\) from public, anon;/,
  );
});

test("all membership-writing RPCs remain SECURITY DEFINER with empty search_path after workspace_members privilege revocation", () => {
  const initialSchema = readRepoFile("supabase/migrations/20261128000001_initial_schema.sql");
  const onboardingFoundation = readRepoFile(
    "supabase/migrations/20261129000002_workspace_onboarding_foundation.sql",
  );
  const categoryAccess = readRepoFile(
    "supabase/migrations/20261129000004_member_category_access_management.sql",
  );
  const migration3 = readRepoFile(
    "supabase/migrations/20261204000003_staff_permissions_reconciliation.sql",
  );

  assert.match(
    onboardingFoundation,
    /create or replace function public\.create_workspace\([\s\S]*?security definer\s+set search_path = ''/,
  );
  assert.match(
    migration3,
    /create or replace function public\.accept_workspace_invitation\([\s\S]*?security definer\s+set search_path = ''/,
  );
  assert.match(
    initialSchema,
    /create or replace function public\.update_workspace_member\([\s\S]*?security definer\s+set search_path = ''/,
  );
  assert.match(
    categoryAccess,
    /create or replace function public\.update_member_category_access\([\s\S]*?security definer\s+set search_path = ''/,
  );
});

test("migration 20261204000003 reconciles Staff permissions across RLS, RPCs, invitations, and backfill", () => {
  const migration3 = readRepoFile(
    "supabase/migrations/20261204000003_staff_permissions_reconciliation.sql",
  );

  assert.match(
    migration3,
    /on public\.products for update[\s\S]*?public\.current_actor_type\(\) = 'member'[\s\S]*?public\.get_permission\(wm\.permissions, 'can_edit_products', true\) = true/,
  );
  assert.match(
    migration3,
    /on public\.products for delete[\s\S]*?public\.current_actor_type\(\) = 'member'[\s\S]*?public\.get_permission\(wm\.permissions, 'can_delete_products', true\) = true/,
  );
  assert.match(
    migration3,
    /create or replace function public\.archive_product\([\s\S]*?public\.get_permission\(v_member\.permissions, 'can_delete_products', true\) = false/,
  );
  assert.match(
    migration3,
    /create or replace function public\.record_stock_movement\([\s\S]*?public\.current_actor_type\(\) is distinct from 'member'[\s\S]*?public\.get_permission\(v_member\.permissions, 'can_record_incoming', true\) = false[\s\S]*?public\.get_permission\(v_member\.permissions, 'can_record_outgoing', true\) = false[\s\S]*?public\.get_permission\(v_member\.permissions, 'can_record_adjustment', true\) = false/,
  );
  assert.match(
    migration3,
    /create or replace function public\.accept_workspace_invitation\([\s\S]*?when v_invitation\.role = 'staff' then jsonb_build_object\([\s\S]*?'can_manage_categories', false[\s\S]*?else '\{\}'::jsonb/,
  );
  assert.match(
    migration3,
    /where wm\.role = 'staff'\s+and \(wm\.permissions is null or jsonb_typeof\(wm\.permissions\) = 'object'\)\s+and wm\.permissions is distinct from/,
  );
});

test("readPermission matches PostgreSQL public.get_permission fail-closed semantics", () => {
  // Null / undefined fall back to defaultValue
  assert.equal(workspaces.readPermission(null, "can_create_products", true), true);
  assert.equal(workspaces.readPermission(undefined, "can_manage_categories", false), false);

  // Missing key falls back to defaultValue
  assert.equal(workspaces.readPermission({}, "can_edit_products", true), true);
  assert.equal(workspaces.readPermission({}, "can_manage_categories", false), false);

  // Explicit booleans override defaults
  assert.equal(
    workspaces.readPermission({ can_create_products: false }, "can_create_products", true),
    false,
  );
  assert.equal(
    workspaces.readPermission({ can_manage_categories: true }, "can_manage_categories", false),
    true,
  );

  // Non-object JSONB values fail closed (false even when defaultValue is true)
  assert.equal(workspaces.readPermission([], "can_create_products", true), false);
  assert.equal(workspaces.readPermission("true", "can_create_products", true), false);
  assert.equal(workspaces.readPermission(123, "can_create_products", true), false);
  assert.equal(workspaces.readPermission(true, "can_create_products", true), false);

  // Non-boolean property values fail closed
  assert.equal(
    workspaces.readPermission({ can_create_products: "true" }, "can_create_products", true),
    false,
  );
  assert.equal(
    workspaces.readPermission({ can_create_products: 1 }, "can_create_products", true),
    false,
  );
  assert.equal(
    workspaces.readPermission({ can_create_products: null }, "can_create_products", true),
    false,
  );
});

test("getWorkspaceUiCapabilities enforces Staff defaults, explicit overrides, fail-closed malformed JSONB, and Viewer lockout", () => {
  const baseMembership = {
    id: "m-1",
    workspaceId: "ws-1",
    role: "staff",
    categoryScope: "all",
    permissions: {},
    status: "active",
    joinedAt: "2026-12-01T00:00:00Z",
    workspace: null,
  };

  // Restricted Staff with can_manage_categories: true in JSONB still cannot manage categories
  const restrictedCatFlag = workspaces.getWorkspaceUiCapabilities("cloud", {
    ...baseMembership,
    categoryScope: "restricted",
    permissions: { can_manage_categories: true },
  });
  assert.equal(restrictedCatFlag.canManageCategories, false);

  // Staff with selective denials reflects exact flags and disables specific movement types
  const partialStaff = workspaces.getWorkspaceUiCapabilities("cloud", {
    ...baseMembership,
    permissions: {
      can_create_products: false,
      can_edit_products: true,
      can_delete_products: false,
      can_record_incoming: false,
      can_record_outgoing: true,
      can_record_adjustment: false,
    },
  });
  assert.equal(partialStaff.canCreateProducts, false);
  assert.equal(partialStaff.canEditProducts, true);
  assert.equal(partialStaff.canArchiveProducts, false);
  assert.equal(partialStaff.canRecordIncoming, false);
  assert.equal(partialStaff.canRecordOutgoing, true);
  assert.equal(partialStaff.canRecordStockAdjustment, false);
  assert.equal(partialStaff.canAdjustStock, true);

  // When all three stock movement permissions are false, canAdjustStock becomes false
  const noMovementStaff = workspaces.getWorkspaceUiCapabilities("cloud", {
    ...baseMembership,
    permissions: {
      can_record_incoming: false,
      can_record_outgoing: false,
      can_record_adjustment: false,
    },
  });
  assert.equal(noMovementStaff.canAdjustStock, false);

  // Malformed non-object permissions fail closed for Staff
  const malformedStaff = workspaces.getWorkspaceUiCapabilities("cloud", {
    ...baseMembership,
    permissions: ["can_create_products"],
  });
  assert.equal(malformedStaff.canCreateProducts, false);
  assert.equal(malformedStaff.canEditProducts, false);
  assert.equal(malformedStaff.canArchiveProducts, false);
  assert.equal(malformedStaff.canAdjustStock, false);

  // Viewers remain strictly read-only even if poisoned permissions JSONB is supplied
  const poisonedViewer = workspaces.getWorkspaceUiCapabilities("cloud", {
    ...baseMembership,
    role: "viewer",
    categoryScope: "all",
    permissions: {
      can_create_products: true,
      can_edit_products: true,
      can_delete_products: true,
      can_record_incoming: true,
      can_record_outgoing: true,
      can_record_adjustment: true,
      can_manage_categories: true,
    },
  });
  assert.equal(poisonedViewer.isViewer, true);
  assert.equal(poisonedViewer.canManageCategories, false);
  assert.equal(poisonedViewer.canViewWorkspaceSettings, false);
  assert.equal(poisonedViewer.canViewWorkspaceMembers, false);
  assert.equal(poisonedViewer.canCreateProducts, false);
  assert.equal(poisonedViewer.canEditProducts, false);
  assert.equal(poisonedViewer.canArchiveProducts, false);
  assert.equal(poisonedViewer.canAdjustStock, false);

  // Suspended members get zero capabilities
  const suspendedOwner = workspaces.getWorkspaceUiCapabilities("cloud", {
    ...baseMembership,
    role: "owner",
    status: "suspended",
  });
  assert.equal(suspendedOwner.canViewWorkspaceSettings, false);
  assert.equal(suspendedOwner.canCreateProducts, false);
});

test("parseUserWorkspaceMembershipsRpcPayload handles masked role rows, empty results, and rejects malformed records", () => {
  // Empty workspace list
  const emptyResult = auth.parseUserWorkspaceMembershipsRpcPayload([]);
  assert.deepEqual(emptyResult, { ok: true, data: [] });

  // Multi-workspace payload with Owner full metadata, masked Staff metadata, and Viewer permissions
  const multiResult = auth.parseUserWorkspaceMembershipsRpcPayload([
    {
      membership_id: "mem-owner",
      workspace_id: "ws-owner",
      role: "owner",
      category_scope: "all",
      permissions: {},
      status: "active",
      joined_at: "2026-12-01T00:00:00Z",
      slug: "acme-warehouse",
      business_name: "Acme Warehouse",
      business_info: "Main facility",
      currency: "GBP",
      low_stock_alerts: true,
      weekly_digest: false,
      archived_at: null,
    },
    {
      membership_id: "mem-staff",
      workspace_id: "ws-staff",
      role: "staff",
      category_scope: "restricted",
      permissions: { can_create_products: true, can_manage_categories: false },
      status: "active",
      joined_at: "2026-12-02T00:00:00Z",
      slug: null,
      business_name: "Branch Store",
      business_info: null,
      currency: "USD",
      low_stock_alerts: null,
      weekly_digest: null,
      archived_at: null,
    },
    {
      membership_id: "mem-archived",
      workspace_id: "ws-archived",
      role: "staff",
      category_scope: "all",
      permissions: {},
      status: "active",
      joined_at: "2026-12-03T00:00:00Z",
      slug: null,
      business_name: "Old Branch",
      business_info: null,
      currency: "GBP",
      low_stock_alerts: null,
      weekly_digest: null,
      archived_at: "2026-12-04T00:00:00Z",
    },
  ]);

  assert.equal(multiResult.ok, true);
  assert.equal(multiResult.data.length, 2);
  assert.equal(multiResult.data[0].workspace.slug, "acme-warehouse");
  assert.equal(multiResult.data[0].workspace.businessInfo, "Main facility");
  assert.equal(multiResult.data[1].workspace.slug, null);
  assert.equal(multiResult.data[1].workspace.businessInfo, null);
  assert.equal(multiResult.data[1].workspace.lowStockAlerts, null);
  assert.equal(multiResult.data[1].workspace.weeklyDigest, null);
  assert.deepEqual(multiResult.data[1].permissions, {
    can_create_products: true,
    can_manage_categories: false,
  });

  // Malformed non-object permissions are preserved untouched so readPermission fails closed
  const malformedPerms = auth.parseUserWorkspaceMembershipsRpcPayload([
    {
      membership_id: "mem-bad-perms",
      workspace_id: "ws-staff",
      role: "staff",
      category_scope: "all",
      permissions: ["invalid"],
      status: "active",
      joined_at: "2026-12-02T00:00:00Z",
      slug: null,
      business_name: "Branch Store",
      business_info: null,
      currency: "USD",
      low_stock_alerts: null,
      weekly_digest: null,
      archived_at: null,
    },
  ]);
  assert.equal(malformedPerms.ok, true);
  assert.equal(workspaces.readPermission(malformedPerms.data[0].permissions, "can_create_products", true), false);

  // Non-array or malformed row fails closed
  assert.equal(auth.parseUserWorkspaceMembershipsRpcPayload(null).ok, false);
  assert.equal(auth.parseUserWorkspaceMembershipsRpcPayload({ bad: true }).ok, false);
  assert.equal(
    auth.parseUserWorkspaceMembershipsRpcPayload([
      { membership_id: "mem-1", workspace_id: "ws-1", role: "invalid_role" },
    ]).ok,
    false,
  );
});

test("frontend auth, workspace settings, hub, and StockModal wire RPCs and capability guards cleanly", () => {
  const authSource = readRepoFile("src/lib/auth.ts");
  const workspacesSource = readRepoFile("src/lib/workspaces.ts");
  const hubSource = readRepoFile("src/features/workspaces/WorkspaceHubPage.tsx");
  const stockModalSource = readRepoFile("src/features/inventory/StockModal.tsx");
  const inventoryPageSource = readRepoFile("src/features/inventory/InventoryPage.tsx");
  const appSource = readRepoFile("src/app/App.tsx");

  assert.match(authSource, /\.rpc\("list_user_workspace_memberships"\)/);
  assert.doesNotMatch(authSource, /\.from\("workspace_members"\)/);

  assert.match(workspacesSource, /\.rpc\("update_workspace_settings"/);
  assert.doesNotMatch(workspacesSource, /\.from\("workspaces"\)/);

  assert.match(
    hubSource,
    /effectiveCapabilities\.canViewWorkspaceSettings && activeWorkspace\?\.businessInfo/,
  );
  assert.match(
    hubSource,
    /membership\.role === "owner" \|\| membership\.role === "admin"/,
  );

  assert.match(stockModalSource, /allowedTypes = DEFAULT_MOVEMENT_TYPES/);
  assert.match(stockModalSource, /if \(!allowedTypes\.includes\(type\)\)/);
  assert.match(inventoryPageSource, /allowedTypes=\{allowedMovementTypes\}/);
  assert.match(appSource, /allowedMovementTypes=\{allowedMovementTypes\}/);
});
