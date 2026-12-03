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
let workspaces;
let validation;
let productForm;

before(async () => {
  viteServer = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
  });
  workspaces = await viteServer.ssrLoadModule("/src/lib/workspaces.ts");
  validation = await viteServer.ssrLoadModule("/src/lib/validation.ts");
  productForm = await viteServer.ssrLoadModule("/src/features/products/ProductForm.tsx");
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

/**
 * Simulates PostgreSQL RLS evaluation for `public.products` INSERT + SELECT RETURNING
 * comparing legacy default `get_permission(..., 'can_create_products', false)` vs
 * fixed default `get_permission(..., 'can_create_products', true)`.
 */
function simulateProductInsertRls({
  actorType = "member",
  workspaceArchived = false,
  member,
  existingCategories,
  targetProduct,
  policyDefault = true,
}) {
  const isMemberActor = actorType === "member";
  const hasWorkspaceAccess =
    Boolean(member) && member.status === "active" && !workspaceArchived && isMemberActor;
  const hasWorkspaceRole = (roles) => hasWorkspaceAccess && roles.includes(member.role);

  const canAccessCategory = (workspaceId, categoryId) => {
    if (!workspaceId || !member || !isMemberActor || workspaceArchived) return false;
    if (
      categoryId !== null &&
      !existingCategories.some((cat) => cat.id === categoryId && cat.workspaceId === workspaceId)
    ) {
      return false;
    }
    if (hasWorkspaceRole(["owner", "admin"])) return true;
    if (hasWorkspaceAccess && member.categoryScope === "all") return true;
    if (categoryId === null) {
      return hasWorkspaceAccess && member.includeUncategorized === true;
    }
    return hasWorkspaceAccess && member.assignedCategoryIds.includes(categoryId);
  };

  const getPermission = (permissions, key, defaultVal) => {
    if (!permissions || !(key in permissions)) return defaultVal;
    const raw = String(permissions[key]).toLowerCase();
    if (raw === "true") return true;
    if (raw === "false") return false;
    return defaultVal;
  };

  const insertWithCheck =
    hasWorkspaceAccess &&
    canAccessCategory(targetProduct.workspaceId, targetProduct.categoryId) &&
    (hasWorkspaceRole(["owner", "admin"]) ||
      (member.status === "active" &&
        member.role === "staff" &&
        getPermission(member.permissions, "can_create_products", policyDefault) === true));

  if (!insertWithCheck) {
    return { ok: false, code: "42501", stage: "INSERT_WITH_CHECK" };
  }

  // PostgreSQL also runs FOR SELECT USING on INSERT ... RETURNING
  const selectUsing =
    hasWorkspaceAccess && canAccessCategory(targetProduct.workspaceId, targetProduct.categoryId);

  if (!selectUsing) {
    return { ok: false, code: "42501", stage: "SELECT_RETURNING" };
  }

  return { ok: true, product: targetProduct };
}

test("staff product insert migration fixes missing can_create_products default without weakening RLS", () => {
  const migration = readRepoFile("supabase/migrations/20261203000001_staff_product_insert_rls.sql");
  assert.match(migration, /drop policy if exists "Owners, admins, and permitted staff can create products" on public\.products;/);
  assert.match(migration, /on public\.products for insert/);
  assert.match(migration, /public\.has_workspace_access\(workspace_id\)/);
  assert.match(migration, /public\.can_access_category\(workspace_id, category_id\)/);
  assert.match(migration, /wm\.status = 'active'/);
  assert.match(migration, /wm\.role = 'staff'/);
  assert.match(migration, /public\.get_permission\(wm\.permissions, 'can_create_products', true\) = true/);
  assert.match(migration, /notify pgrst, 'reload schema';/);

  const categories = [
    { id: "cat-allowed", workspaceId: "ws-1" },
    { id: "cat-denied", workspaceId: "ws-1" },
  ];

  const restrictedStaff = {
    role: "staff",
    status: "active",
    permissions: {}, // matches schema default '{}'::jsonb
    categoryScope: "restricted",
    includeUncategorized: false,
    assignedCategoryIds: ["cat-allowed"],
  };

  // Legacy policy failed even for assigned category
  const legacyResult = simulateProductInsertRls({
    member: restrictedStaff,
    existingCategories: categories,
    targetProduct: { workspaceId: "ws-1", categoryId: "cat-allowed" },
    policyDefault: false,
  });
  assert.equal(legacyResult.ok, false);
  assert.equal(legacyResult.code, "42501");

  // Fixed policy allows assigned category
  const fixedAllowed = simulateProductInsertRls({
    member: restrictedStaff,
    existingCategories: categories,
    targetProduct: { workspaceId: "ws-1", categoryId: "cat-allowed" },
    policyDefault: true,
  });
  assert.equal(fixedAllowed.ok, true);

  // Fixed policy still rejects unassigned category
  const fixedDeniedCat = simulateProductInsertRls({
    member: restrictedStaff,
    existingCategories: categories,
    targetProduct: { workspaceId: "ws-1", categoryId: "cat-denied" },
    policyDefault: true,
  });
  assert.equal(fixedDeniedCat.ok, false);

  // Fixed policy still rejects uncategorized when includeUncategorized = false
  const fixedDeniedNull = simulateProductInsertRls({
    member: restrictedStaff,
    existingCategories: categories,
    targetProduct: { workspaceId: "ws-1", categoryId: null },
    policyDefault: true,
  });
  assert.equal(fixedDeniedNull.ok, false);

  // Explicit false permission override still blocks staff
  const explicitBlockedStaff = simulateProductInsertRls({
    member: { ...restrictedStaff, permissions: { can_create_products: false } },
    existingCategories: categories,
    targetProduct: { workspaceId: "ws-1", categoryId: "cat-allowed" },
    policyDefault: true,
  });
  assert.equal(explicitBlockedStaff.ok, false);

  // Viewers remain strictly blocked from inserting products
  const viewerResult = simulateProductInsertRls({
    member: { ...restrictedStaff, role: "viewer" },
    existingCategories: categories,
    targetProduct: { workspaceId: "ws-1", categoryId: "cat-allowed" },
    policyDefault: true,
  });
  assert.equal(viewerResult.ok, false);

  // Suspended staff or archived workspace remain blocked
  assert.equal(
    simulateProductInsertRls({
      member: { ...restrictedStaff, status: "suspended" },
      existingCategories: categories,
      targetProduct: { workspaceId: "ws-1", categoryId: "cat-allowed" },
      policyDefault: true,
    }).ok,
    false,
  );
  assert.equal(
    simulateProductInsertRls({
      member: restrictedStaff,
      workspaceArchived: true,
      existingCategories: categories,
      targetProduct: { workspaceId: "ws-1", categoryId: "cat-allowed" },
      policyDefault: true,
    }).ok,
    false,
  );

  // Owners and admins continue to pass
  assert.equal(
    simulateProductInsertRls({
      member: { role: "owner", status: "active", permissions: {}, categoryScope: "all", includeUncategorized: true, assignedCategoryIds: [] },
      existingCategories: categories,
      targetProduct: { workspaceId: "ws-1", categoryId: "cat-denied" },
      policyDefault: true,
    }).ok,
    true,
  );
});

test("getWorkspaceUiCapabilities enforces restricted staff, viewer, owner/admin, and local demo roles", () => {
  const owner = {
    id: "m-owner",
    workspaceId: "ws-1",
    role: "owner",
    categoryScope: "all",
    status: "active",
    joinedAt: "2026-12-01T00:00:00Z",
    workspace: null,
  };
  const admin = { ...owner, id: "m-admin", role: "admin" };
  const unrestrictedStaff = { ...owner, id: "m-staff-all", role: "staff", categoryScope: "all" };
  const restrictedStaff = { ...owner, id: "m-staff-res", role: "staff", categoryScope: "restricted" };
  const restrictedViewer = { ...owner, id: "m-viewer-res", role: "viewer", categoryScope: "restricted" };
  const unrestrictedViewer = { ...owner, id: "m-viewer-all", role: "viewer", categoryScope: "all" };

  assert.deepEqual(workspaces.getWorkspaceUiCapabilities("local-demo", null), workspaces.FULL_WORKSPACE_UI_CAPABILITIES);
  assert.deepEqual(workspaces.getWorkspaceUiCapabilities("cloud", owner), workspaces.FULL_WORKSPACE_UI_CAPABILITIES);
  assert.deepEqual(workspaces.getWorkspaceUiCapabilities("cloud", admin), workspaces.FULL_WORKSPACE_UI_CAPABILITIES);

  const staffAllCaps = workspaces.getWorkspaceUiCapabilities("cloud", unrestrictedStaff);
  assert.equal(staffAllCaps.isRestrictedMember, false);
  assert.equal(staffAllCaps.canManageCategories, false);
  assert.equal(staffAllCaps.canViewWorkspaceSettings, false);
  assert.equal(staffAllCaps.canEditWorkspaceSettings, false);
  assert.equal(staffAllCaps.canViewWorkspaceMembers, false);
  assert.equal(staffAllCaps.canManageWorkspaceMembers, false);
  assert.equal(staffAllCaps.canCreateProducts, true);
  assert.equal(staffAllCaps.canEditProducts, true);
  assert.equal(staffAllCaps.canArchiveProducts, true);
  assert.equal(staffAllCaps.canRecordIncoming, true);
  assert.equal(staffAllCaps.canRecordOutgoing, true);
  assert.equal(staffAllCaps.canRecordStockAdjustment, true);
  assert.equal(staffAllCaps.canAdjustStock, true);

  const staffAllCategoryManagerCaps = workspaces.getWorkspaceUiCapabilities("cloud", {
    ...unrestrictedStaff,
    permissions: { can_manage_categories: true },
  });
  assert.equal(staffAllCategoryManagerCaps.canManageCategories, true);
  assert.equal(staffAllCategoryManagerCaps.canViewWorkspaceSettings, false);
  assert.equal(staffAllCategoryManagerCaps.canViewWorkspaceMembers, false);

  const staffRestrictedCaps = workspaces.getWorkspaceUiCapabilities("cloud", restrictedStaff);
  assert.equal(staffRestrictedCaps.isRestrictedMember, true);
  assert.equal(staffRestrictedCaps.canManageCategories, false);
  assert.equal(staffRestrictedCaps.canViewWorkspaceSettings, false);
  assert.equal(staffRestrictedCaps.canEditWorkspaceSettings, false);
  assert.equal(staffRestrictedCaps.canViewWorkspaceMembers, false);
  assert.equal(staffRestrictedCaps.canManageWorkspaceMembers, false);
  assert.equal(staffRestrictedCaps.canCreateProducts, true);
  assert.equal(staffRestrictedCaps.canEditProducts, true);
  assert.equal(staffRestrictedCaps.canArchiveProducts, true);
  assert.equal(staffRestrictedCaps.canAdjustStock, true);

  const viewerRestrictedCaps = workspaces.getWorkspaceUiCapabilities("cloud", restrictedViewer);
  assert.equal(viewerRestrictedCaps.isRestrictedMember, true);
  assert.equal(viewerRestrictedCaps.isViewer, true);
  assert.equal(viewerRestrictedCaps.canManageCategories, false);
  assert.equal(viewerRestrictedCaps.canViewWorkspaceSettings, false);
  assert.equal(viewerRestrictedCaps.canViewWorkspaceMembers, false);
  assert.equal(viewerRestrictedCaps.canCreateProducts, false);
  assert.equal(viewerRestrictedCaps.canEditProducts, false);
  assert.equal(viewerRestrictedCaps.canArchiveProducts, false);
  assert.equal(viewerRestrictedCaps.canRecordIncoming, false);
  assert.equal(viewerRestrictedCaps.canRecordOutgoing, false);
  assert.equal(viewerRestrictedCaps.canRecordStockAdjustment, false);
  assert.equal(viewerRestrictedCaps.canAdjustStock, false);

  const viewerAllCaps = workspaces.getWorkspaceUiCapabilities("cloud", unrestrictedViewer);
  assert.equal(viewerAllCaps.isRestrictedMember, false);
  assert.equal(viewerAllCaps.canManageCategories, false);
  assert.equal(viewerAllCaps.canViewWorkspaceSettings, false);
  assert.equal(viewerAllCaps.canViewWorkspaceMembers, false);
  assert.equal(viewerAllCaps.canCreateProducts, false);
  assert.equal(viewerAllCaps.canAdjustStock, false);
});

test("scopeStoreDataByCategoryAccess filters restricted data defensively while preserving unrestricted access", () => {
  const sampleData = {
    categories: [
      { id: "c1", name: "Packaging", description: "" },
      { id: "c2", name: "Hardware", description: "" },
    ],
    products: [
      { id: "p1", name: "Box", sku: "BOX-1", categoryId: "c1", description: "", unitCost: 1, sellingPrice: 2, quantity: 5, reorderLevel: 2, updatedAt: "2026-12-01T00:00:00Z" },
      { id: "p2", name: "Drill", sku: "DRL-1", categoryId: "c2", description: "", unitCost: 20, sellingPrice: 40, quantity: 3, reorderLevel: 1, updatedAt: "2026-12-01T00:00:00Z" },
      { id: "p3", name: "Loose Tag", sku: "TAG-1", categoryId: "", description: "", unitCost: 1, sellingPrice: 2, quantity: 10, reorderLevel: 2, updatedAt: "2026-12-01T00:00:00Z" },
    ],
    movements: [
      { id: "mv1", productId: "p1", type: "incoming", quantity: 5, previousStock: 0, updatedStock: 5, date: "2026-12-01T00:00:00Z", notes: "" },
      { id: "mv2", productId: "p2", type: "incoming", quantity: 3, previousStock: 0, updatedStock: 3, date: "2026-12-01T00:00:00Z", notes: "" },
      { id: "mv3", productId: "p3", type: "incoming", quantity: 10, previousStock: 0, updatedStock: 10, date: "2026-12-01T00:00:00Z", notes: "" },
    ],
    settings: {
      businessName: "Acme",
      businessInfo: "",
      currency: "GBP",
      userName: "Test User",
      userEmail: "test@example.com",
      lowStockAlerts: true,
      weeklyDigest: true,
    },
  };

  const restrictedMembership = {
    id: "m-res",
    workspaceId: "ws-1",
    role: "staff",
    categoryScope: "restricted",
    status: "active",
    joinedAt: "2026-12-01T00:00:00Z",
    workspace: null,
  };

  const scopedNoUncat = workspaces.scopeStoreDataByCategoryAccess(sampleData, restrictedMembership, {
    memberId: "m-res",
    categoryScope: "restricted",
    includeUncategorized: false,
    categoryIds: ["c1"],
  });
  assert.deepEqual(scopedNoUncat.categories.map((c) => c.id), ["c1"]);
  assert.deepEqual(scopedNoUncat.products.map((p) => p.id), ["p1"]);
  assert.deepEqual(scopedNoUncat.movements.map((m) => m.id), ["mv1"]);

  const scopedWithUncat = workspaces.scopeStoreDataByCategoryAccess(sampleData, restrictedMembership, {
    memberId: "m-res",
    categoryScope: "restricted",
    includeUncategorized: true,
    categoryIds: ["c1"],
  });
  assert.deepEqual(scopedWithUncat.products.map((p) => p.id), ["p1", "p3"]);
  assert.deepEqual(scopedWithUncat.movements.map((m) => m.id), ["mv1", "mv3"]);

  const ownerMembership = { ...restrictedMembership, role: "owner", categoryScope: "all" };
  const unscopedOwner = workspaces.scopeStoreDataByCategoryAccess(sampleData, ownerMembership, null);
  assert.equal(unscopedOwner.categories.length, 2);
  assert.equal(unscopedOwner.products.length, 3);
  assert.equal(unscopedOwner.movements.length, 3);
});

test("ProductForm category selection and validateProductDraft enforce permitted categories cleanly", () => {
  const catA = { id: "cat-a", name: "Packaging", description: "" };
  const catB = { id: "cat-b", name: "Electronics", description: "" };

  // Single category auto-selected on create
  assert.equal(productForm.resolveDefaultCategoryIdForCreate([catA]), "cat-a");
  // Multiple categories require explicit choice
  assert.equal(productForm.resolveDefaultCategoryIdForCreate([catA, catB]), "");
  // Zero categories leaves empty
  assert.equal(productForm.resolveDefaultCategoryIdForCreate([]), "");

  const baseDraft = {
    name: "Bubble Wrap",
    sku: "BW-100",
    categoryId: "",
    description: "",
    unitCost: 5,
    sellingPrice: 12,
    quantity: 10,
    reorderLevel: 3,
  };

  // Multi-category requires explicit selection
  const multiErrors = validation.validateProductDraft(baseDraft, [], [catA, catB], undefined, {
    requireCategory: true,
    allowUncategorized: false,
  });
  assert.equal(multiErrors.categoryId, "Select a category.");

  // Unknown category ID is rejected cleanly
  const foreignErrors = validation.validateProductDraft(
    { ...baseDraft, categoryId: "cat-unauthorized" },
    [],
    [catA],
    undefined,
    { requireCategory: true, allowUncategorized: false },
  );
  assert.equal(foreignErrors.categoryId, "Select a valid category.");

  // Zero permitted categories without uncategorized permission blocks submit
  const zeroRestrictedErrors = validation.validateProductDraft(baseDraft, [], [], undefined, {
    requireCategory: true,
    allowUncategorized: false,
  });
  assert.equal(
    zeroRestrictedErrors.categoryId,
    "No permitted categories are assigned to your account.",
  );

  // Permitted category passes
  const validRestricted = validation.validateProductDraft(
    { ...baseDraft, categoryId: "cat-a" },
    [],
    [catA],
    undefined,
    { requireCategory: true, allowUncategorized: false },
  );
  assert.deepEqual(validRestricted, {});

  // Owner / Admin / Local Demo with zero categories still works for Uncategorized
  const ownerZeroCats = validation.validateProductDraft(baseDraft, [], [], undefined, {
    requireCategory: false,
    allowUncategorized: true,
  });
  assert.deepEqual(ownerZeroCats, {});
});

test("UI components wire restricted navigation, settings, and hub guards", () => {
  const appSource = readRepoFile("src/app/App.tsx");
  const appShellSource = readRepoFile("src/components/layout/AppShell.tsx");
  const rightRailSource = readRepoFile("src/components/layout/RightRail.tsx");
  const overviewSource = readRepoFile("src/features/overview/OverviewPage.tsx");
  const settingsSource = readRepoFile("src/features/settings/SettingsPage.tsx");
  const hubSource = readRepoFile("src/features/workspaces/WorkspaceHubPage.tsx");
  const membersHookSource = readRepoFile("src/hooks/useWorkspaceMembers.ts");

  const categoriesSource = readRepoFile("src/features/categories/CategoriesPage.tsx");
  const productsSource = readRepoFile("src/features/products/ProductsPage.tsx");
  const inventorySource = readRepoFile("src/features/inventory/InventoryPage.tsx");

  assert.match(appSource, /canViewMembers: capabilities\.canViewWorkspaceMembers/);
  assert.match(appSource, /requireCategory=\{capabilities\.isRestrictedMember\}/);
  assert.match(appSource, /canAdjustStock=\{capabilities\.canAdjustStock\}/);
  assert.match(appShellSource, /canViewWorkspaceSettings &&/);
  assert.match(appShellSource, /canManageCategories \|\| item\.id !== "categories"/);
  assert.doesNotMatch(categoriesSource, /Viewers have read-only access\./);
  assert.doesNotMatch(productsSource, /Viewers have read-only access\./);
  assert.doesNotMatch(inventorySource, /Viewers have read-only access\./);
  assert.doesNotMatch(overviewSource, /Viewers have read-only access\./);
  assert.match(categoriesSource, /canManageCategories \?/);
  assert.match(productsSource, /const showRowActions = canEditProducts \|\| canArchiveProducts;/);
  assert.match(inventorySource, /effectiveCanAdjustStock &&/);
  assert.match(overviewSource, /canCreateProducts &&/);
  assert.match(overviewSource, /canAdjustStock \?/);
  assert.match(settingsSource, /const hideWorkspaceAdminSettings = isCloudMode && !canViewWorkspaceSettings;/);
  assert.match(settingsSource, /Workspace &amp; session/);
  assert.match(hubSource, /showSettingsTab && \(/);
  assert.match(hubSource, /showMembersTab && \(/);
  assert.match(membersHookSource, /if \(!canViewMembers && !canManageMembers\)/);
});

test("Viewer dashboard category widgets are completely absent for viewers in OverviewPage and RightRail", () => {
  const overviewSource = readRepoFile("src/features/overview/OverviewPage.tsx");
  const rightRailSource = readRepoFile("src/components/layout/RightRail.tsx");
  const appShellSource = readRepoFile("src/components/layout/AppShell.tsx");
  const appSource = readRepoFile("src/app/App.tsx");

  assert.match(overviewSource, /!isViewer && canViewDashboardCategories && \(/);
  assert.match(rightRailSource, /!isViewer && canViewDashboardCategories && \(/);
  assert.match(appShellSource, /isViewer=\{isViewer\}/);
  assert.match(appSource, /isViewer=\{capabilities\.isViewer\}/);
});
