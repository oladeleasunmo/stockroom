import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

let viteServer;
let auth;
let workspaces;
let appModule;
let productsModule;
let inventoryModule;

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
  };
}

const SAMPLE_DATA = {
  categories: [
    { id: "cat-elec", name: "Electronics", description: "Devices and cables" },
    { id: "cat-office", name: "Office Supplies", description: "Paper and pens" },
  ],
  products: [
    {
      id: "prod-1",
      name: "USB-C Dock",
      sku: "ELEC-001",
      categoryId: "cat-elec",
      description: "Multiport hub",
      unitCost: 40,
      sellingPrice: 75,
      quantity: 12,
      reorderLevel: 5,
      createdAt: "2026-12-01T10:00:00Z",
      updatedAt: "2026-12-02T10:00:00Z",
    },
    {
      id: "prod-2",
      name: "A4 Paper Box",
      sku: "OFF-002",
      categoryId: "cat-office",
      description: "5000 sheets",
      unitCost: 15,
      sellingPrice: 28,
      quantity: 3,
      reorderLevel: 5,
      createdAt: "2026-12-01T10:00:00Z",
      updatedAt: "2026-12-02T10:00:00Z",
    },
  ],
  movements: [
    {
      id: "mov-1",
      productId: "prod-1",
      type: "incoming",
      quantity: 12,
      previousStock: 0,
      updatedStock: 12,
      notes: "Initial stock",
      date: "2026-12-02T09:00:00Z",
    },
  ],
  settings: {
    businessName: "North Warehouse",
    businessInfo: "Distribution hub",
    currency: "GBP",
    userName: "Alex Morgan",
    userEmail: "alex@example.com",
    lowStockAlerts: true,
    weeklyDigest: false,
  },
};

const NOOP_ACTIONS = {
  createProduct: async () => true,
  updateProduct: async () => true,
  deleteProduct: async () => true,
  createCategory: async () => true,
  updateCategory: async () => true,
  deleteCategory: async () => true,
  recordStockAdjustment: async () => ({ ok: true, updatedStock: 10 }),
  saveSettings: async () => true,
};

const MULTI_ROLE_RPC_PAYLOAD = [
  {
    membership_id: "mem-owner",
    workspace_id: "ws-owner",
    role: "owner",
    category_scope: "all",
    permissions: {},
    status: "active",
    joined_at: "2026-12-01T00:00:00Z",
    slug: "owner-ws",
    business_name: "Owner Warehouse",
    business_info: "Primary site",
    currency: "GBP",
    low_stock_alerts: true,
    weekly_digest: true,
    archived_at: null,
  },
  {
    membership_id: "mem-admin",
    workspace_id: "ws-admin",
    role: "admin",
    category_scope: "all",
    permissions: {},
    status: "active",
    joined_at: "2026-12-01T01:00:00Z",
    slug: "admin-ws",
    business_name: "Admin Warehouse",
    business_info: "Regional site",
    currency: "GBP",
    low_stock_alerts: true,
    weekly_digest: false,
    archived_at: null,
  },
  {
    membership_id: "mem-staff",
    workspace_id: "ws-staff",
    role: "staff",
    category_scope: "all",
    permissions: {
      can_create_products: true,
      can_edit_products: true,
      can_delete_products: true,
      can_record_incoming: true,
      can_record_outgoing: true,
      can_record_adjustment: true,
      can_manage_categories: false,
    },
    status: "active",
    joined_at: "2026-12-01T02:00:00Z",
    slug: null,
    business_name: "Staff Warehouse",
    business_info: null,
    currency: "GBP",
    low_stock_alerts: null,
    weekly_digest: null,
    archived_at: null,
  },
  {
    membership_id: "mem-viewer",
    workspace_id: "ws-viewer",
    role: "viewer",
    category_scope: "restricted",
    permissions: {},
    status: "active",
    joined_at: "2026-12-01T03:00:00Z",
    slug: null,
    business_name: "Viewer Warehouse",
    business_info: null,
    currency: "GBP",
    low_stock_alerts: null,
    weekly_digest: null,
    archived_at: null,
  },
];

function renderDashboardForMembership(membership, data = SAMPLE_DATA) {
  const capabilities = workspaces.getWorkspaceUiCapabilities("cloud", membership);
  return {
    capabilities,
    html: renderToStaticMarkup(
      React.createElement(appModule.WorkspaceApp, {
        mode: "cloud",
        data,
        actions: NOOP_ACTIONS,
        capabilities,
        requireCategory: capabilities.isRestrictedMember,
        allowUncategorized: false,
        cloudAccount: {
          name: "Alex Morgan",
          email: "alex@example.com",
          onReturnToCloud: () => {},
          onSignOut: async () => ({ ok: true, data: null }),
        },
        theme: "light",
        onToggleTheme: () => {},
        toasts: [],
        notify: () => {},
        dismissToast: () => {},
      }),
    ),
  };
}

function assertDashboardCategoryWidgetsAbsent(html) {
  assert.doesNotMatch(html, /aria-label="Value by Category"/);
  assert.doesNotMatch(html, /Value by Category/);
  assert.doesNotMatch(html, /Units by Category/);
  assert.doesNotMatch(html, /aria-label="Catalogue categories"/);
  assert.doesNotMatch(html, /<h2>Categories<\/h2>/);
  assert.match(html, /class="snow-row-primary is-single"/);
  assert.match(html, /class="snow-row-secondary is-single"/);
  assert.match(html, /Stock Health/);
  assert.match(html, /Needs attention/);
  assert.match(html, /Recent movements/);
}

function assertDashboardCategoryWidgetsPresent(html) {
  assert.match(html, /aria-label="Value by Category"/);
  assert.match(html, /<h2>Value by Category<\/h2>/);
  assert.match(html, /Units by Category/);
  assert.match(html, /aria-label="Catalogue categories"/);
  assert.match(html, /<h2>Categories<\/h2>/);
  assert.doesNotMatch(html, /class="snow-row-primary is-single"/);
  assert.doesNotMatch(html, /class="snow-row-secondary is-single"/);
}

before(async () => {
  viteServer = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
  });
  auth = await viteServer.ssrLoadModule("/src/lib/auth.ts");
  workspaces = await viteServer.ssrLoadModule("/src/lib/workspaces.ts");
  appModule = await viteServer.ssrLoadModule("/src/app/App.tsx");
  productsModule = await viteServer.ssrLoadModule("/src/features/products/ProductsPage.tsx");
  inventoryModule = await viteServer.ssrLoadModule("/src/features/inventory/InventoryPage.tsx");
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

test("Viewer dashboard renders without any category widgets while Owner, Admin, and Staff render them", () => {
  const parsed = auth.parseUserWorkspaceMembershipsRpcPayload(MULTI_ROLE_RPC_PAYLOAD);
  assert.equal(parsed.ok, true);
  const memberships = parsed.data;

  const ownerMembership = memberships.find((m) => m.role === "owner");
  const adminMembership = memberships.find((m) => m.role === "admin");
  const staffMembership = memberships.find((m) => m.role === "staff");
  const viewerMembership = memberships.find((m) => m.role === "viewer");

  const ownerRender = renderDashboardForMembership(ownerMembership);
  assert.equal(ownerRender.capabilities.isViewer, false);
  assertDashboardCategoryWidgetsPresent(ownerRender.html);

  const adminRender = renderDashboardForMembership(adminMembership);
  assert.equal(adminRender.capabilities.isViewer, false);
  assertDashboardCategoryWidgetsPresent(adminRender.html);

  const staffRender = renderDashboardForMembership(staffMembership);
  assert.equal(staffRender.capabilities.isViewer, false);
  assertDashboardCategoryWidgetsPresent(staffRender.html);

  const viewerScopedData = workspaces.scopeStoreDataByCategoryAccess(
    SAMPLE_DATA,
    viewerMembership,
    {
      memberId: viewerMembership.id,
      categoryScope: "restricted",
      includeUncategorized: false,
      categoryIds: ["cat-elec"],
    },
  );
  const viewerRender = renderDashboardForMembership(viewerMembership, viewerScopedData);
  assert.equal(viewerRender.capabilities.isViewer, true);
  assertDashboardCategoryWidgetsAbsent(viewerRender.html);
});

test("Switching between workspaces with different roles updates dashboard category widget visibility", () => {
  const storage = createMemoryStorage();
  const userId = "user-multi-role";
  const parsed = auth.parseUserWorkspaceMembershipsRpcPayload(MULTI_ROLE_RPC_PAYLOAD);
  assert.equal(parsed.ok, true);
  const memberships = parsed.data;

  // 1. Start in Owner workspace
  workspaces.persistSelectedWorkspaceId(userId, "ws-owner", storage);
  let selectedId = workspaces.readPersistedWorkspaceId(userId, storage);
  let active = workspaces.resolveSelectedMembership(memberships, selectedId);
  assert.equal(active.role, "owner");
  assertDashboardCategoryWidgetsPresent(renderDashboardForMembership(active).html);

  // 2. Switch to Viewer workspace
  workspaces.persistSelectedWorkspaceId(userId, "ws-viewer", storage);
  selectedId = workspaces.readPersistedWorkspaceId(userId, storage);
  active = workspaces.resolveSelectedMembership(memberships, selectedId);
  assert.equal(active.role, "viewer");
  assertDashboardCategoryWidgetsAbsent(renderDashboardForMembership(active).html);

  // 3. Switch to Staff workspace
  workspaces.persistSelectedWorkspaceId(userId, "ws-staff", storage);
  selectedId = workspaces.readPersistedWorkspaceId(userId, storage);
  active = workspaces.resolveSelectedMembership(memberships, selectedId);
  assert.equal(active.role, "staff");
  assertDashboardCategoryWidgetsPresent(renderDashboardForMembership(active).html);

  // 4. Switch to Admin workspace
  workspaces.persistSelectedWorkspaceId(userId, "ws-admin", storage);
  selectedId = workspaces.readPersistedWorkspaceId(userId, storage);
  active = workspaces.resolveSelectedMembership(memberships, selectedId);
  assert.equal(active.role, "admin");
  assertDashboardCategoryWidgetsPresent(renderDashboardForMembership(active).html);
});

test("Page refresh with an authenticated Viewer session restores Viewer role and keeps dashboard category widgets hidden", () => {
  const storage = createMemoryStorage();
  const userId = "user-viewer-refresh";

  // Persist active Viewer workspace before refresh
  workspaces.persistSelectedWorkspaceId(userId, "ws-viewer", storage);

  // Simulate post-refresh reload: read persisted workspace ID & re-fetch memberships RPC
  const restoredWorkspaceId = workspaces.readPersistedWorkspaceId(userId, storage);
  assert.equal(restoredWorkspaceId, "ws-viewer");

  const refreshedMemberships = auth.parseUserWorkspaceMembershipsRpcPayload(MULTI_ROLE_RPC_PAYLOAD);
  assert.equal(refreshedMemberships.ok, true);

  const restoredMembership = workspaces.resolveSelectedMembership(
    refreshedMemberships.data,
    restoredWorkspaceId,
  );
  assert.equal(restoredMembership.role, "viewer");

  // Also test when the hash is #categories before refresh/redirect
  const previousLocation = globalThis.location;
  globalThis.location = { hash: "#categories" };
  try {
    const { capabilities, html } = renderDashboardForMembership(restoredMembership);
    assert.equal(capabilities.isViewer, true);
    assertDashboardCategoryWidgetsAbsent(html);
  } finally {
    if (previousLocation === undefined) {
      delete globalThis.location;
    } else {
      globalThis.location = previousLocation;
    }
  }
});

test("Viewers still see their authorized categories in Products and Inventory read-only views", () => {
  const parsed = auth.parseUserWorkspaceMembershipsRpcPayload(MULTI_ROLE_RPC_PAYLOAD);
  assert.equal(parsed.ok, true);
  const viewerMembership = parsed.data.find((m) => m.role === "viewer");
  const capabilities = workspaces.getWorkspaceUiCapabilities("cloud", viewerMembership);
  const scopedData = workspaces.scopeStoreDataByCategoryAccess(SAMPLE_DATA, viewerMembership, {
    memberId: viewerMembership.id,
    categoryScope: "restricted",
    includeUncategorized: false,
    categoryIds: ["cat-elec"],
  });

  const productsHtml = renderToStaticMarkup(
    React.createElement(productsModule.ProductsPage, {
      data: scopedData,
      actions: NOOP_ACTIONS,
      isCloudMode: true,
      notify: () => {},
      canCreateProducts: capabilities.canCreateProducts,
      canEditProducts: capabilities.canEditProducts,
      canArchiveProducts: capabilities.canArchiveProducts,
      requireCategory: capabilities.isRestrictedMember,
      allowUncategorized: false,
    }),
  );

  assert.match(productsHtml, /Electronics/);
  assert.doesNotMatch(productsHtml, /Office Supplies/);
  assert.match(productsHtml, /USB-C Dock/);
  assert.doesNotMatch(productsHtml, /Add product/);
  assert.doesNotMatch(productsHtml, /aria-label="Edit /);
  assert.doesNotMatch(productsHtml, /aria-label="Archive /);
  assert.doesNotMatch(productsHtml, /Viewers have read-only access\./);

  const inventoryHtml = renderToStaticMarkup(
    React.createElement(inventoryModule.InventoryPage, {
      data: scopedData,
      actions: NOOP_ACTIONS,
      notify: () => {},
      canCreateProducts: capabilities.canCreateProducts,
      canAdjustStock: capabilities.canAdjustStock,
      allowedMovementTypes: [],
      requireCategory: capabilities.isRestrictedMember,
      allowUncategorized: false,
    }),
  );

  assert.match(inventoryHtml, /Electronics/);
  assert.doesNotMatch(inventoryHtml, /Office Supplies/);
  assert.match(inventoryHtml, /USB-C Dock/);
  assert.doesNotMatch(inventoryHtml, /Update stock/);
  assert.doesNotMatch(inventoryHtml, /Viewers have read-only access\./);
});
