import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

let viteServer;
let auth;
let workspaces;
let appModule;
let overviewModule;
let productsModule;
let inventoryModule;
let stockModalModule;
let categoriesModule;
let reportsModule;
let settingsModule;
let hubModule;
let membersPanelModule;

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

const EMPTY_DATA = {
  categories: [],
  products: [],
  movements: [],
  settings: SAMPLE_DATA.settings,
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

const RPC_MEMBERSHIPS = [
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
    membership_id: "mem-staff-default",
    workspace_id: "ws-staff-default",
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
    business_name: "Staff Default Warehouse",
    business_info: null,
    currency: "GBP",
    low_stock_alerts: null,
    weekly_digest: null,
    archived_at: null,
  },
  {
    membership_id: "mem-staff-catmgr",
    workspace_id: "ws-staff-catmgr",
    role: "staff",
    category_scope: "all",
    permissions: {
      can_create_products: true,
      can_edit_products: true,
      can_delete_products: true,
      can_record_incoming: true,
      can_record_outgoing: true,
      can_record_adjustment: true,
      can_manage_categories: true,
    },
    status: "active",
    joined_at: "2026-12-01T02:30:00Z",
    slug: null,
    business_name: "Staff Category Manager Warehouse",
    business_info: null,
    currency: "GBP",
    low_stock_alerts: null,
    weekly_digest: null,
    archived_at: null,
  },
  {
    membership_id: "mem-staff-restricted",
    workspace_id: "ws-staff-restricted",
    role: "staff",
    category_scope: "restricted",
    permissions: {
      can_create_products: true,
      can_edit_products: false,
      can_delete_products: true,
      can_record_incoming: false,
      can_record_outgoing: true,
      can_record_adjustment: false,
      can_manage_categories: true, // must still fail closed because restricted
    },
    status: "active",
    joined_at: "2026-12-01T03:00:00Z",
    slug: null,
    business_name: "Restricted Staff Warehouse",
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
    joined_at: "2026-12-01T04:00:00Z",
    slug: null,
    business_name: "Viewer Warehouse",
    business_info: null,
    currency: "GBP",
    low_stock_alerts: null,
    weekly_digest: null,
    archived_at: null,
  },
];

function renderApp({ mode = "cloud", membership = null, data = SAMPLE_DATA }) {
  const capabilities = workspaces.getWorkspaceUiCapabilities(mode, membership);
  return {
    capabilities,
    html: renderToStaticMarkup(
      React.createElement(appModule.WorkspaceApp, {
        mode,
        data,
        actions: NOOP_ACTIONS,
        capabilities,
        requireCategory: capabilities.isRestrictedMember,
        allowUncategorized: false,
        cloudAccount:
          mode === "cloud"
            ? {
                name: "Alex Morgan",
                email: "alex@example.com",
                onReturnToCloud: () => {},
                onSignOut: async () => ({ ok: true, data: null }),
              }
            : null,
        theme: "light",
        onToggleTheme: () => {},
        toasts: [],
        notify: () => {},
        dismissToast: () => {},
      }),
    ),
  };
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
  overviewModule = await viteServer.ssrLoadModule("/src/features/overview/OverviewPage.tsx");
  productsModule = await viteServer.ssrLoadModule("/src/features/products/ProductsPage.tsx");
  inventoryModule = await viteServer.ssrLoadModule("/src/features/inventory/InventoryPage.tsx");
  stockModalModule = await viteServer.ssrLoadModule("/src/features/inventory/StockModal.tsx");
  categoriesModule = await viteServer.ssrLoadModule("/src/features/categories/CategoriesPage.tsx");
  reportsModule = await viteServer.ssrLoadModule("/src/features/reports/ReportsPage.tsx");
  settingsModule = await viteServer.ssrLoadModule("/src/features/settings/SettingsPage.tsx");
  hubModule = await viteServer.ssrLoadModule("/src/features/workspaces/WorkspaceHubPage.tsx");
  membersPanelModule = await viteServer.ssrLoadModule(
    "/src/features/workspaces/WorkspaceMembersPanel.tsx",
  );
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

test("Navigation and Dashboard omit inaccessible features cleanly per role and preserve layout", () => {
  const memberships = auth.parseUserWorkspaceMembershipsRpcPayload(RPC_MEMBERSHIPS).data;
  const byWs = new Map(memberships.map((m) => [m.workspaceId, m]));

  // 1. Owner: sees Categories nav link, Add product, dashboard categories, and interactive category rows
  const ownerRender = renderApp({ membership: byWs.get("ws-owner") });
  assert.match(ownerRender.html, />Categories<\/span><\/button>/);
  assert.match(ownerRender.html, /Add product/);
  assert.match(ownerRender.html, /aria-label="Value by Category"/);
  assert.match(ownerRender.html, /aria-label="Catalogue categories"/);
  assert.match(ownerRender.html, />Manage<\/button>/);
  assert.doesNotMatch(ownerRender.html, /is-single/);

  // 2. Staff (default): Categories nav link and Manage CTA are OMITTED, but dashboard category widgets show authorized categories passively
  const staffDefault = renderApp({ membership: byWs.get("ws-staff-default") });
  assert.doesNotMatch(staffDefault.html, />Categories<\/span><\/button>/);
  assert.match(staffDefault.html, /Add product/);
  assert.match(staffDefault.html, /aria-label="Value by Category"/);
  assert.match(staffDefault.html, /aria-label="Catalogue categories"/);
  assert.doesNotMatch(staffDefault.html, />Manage<\/button>/);
  assert.match(staffDefault.html, /rail-contact-item is-static/);
  assert.match(staffDefault.html, /snow-segment-row is-static/);

  // 3. Staff (can_manage_categories: true, unrestricted): Categories nav link and Manage CTA ARE rendered
  const staffCatMgr = renderApp({ membership: byWs.get("ws-staff-catmgr") });
  assert.match(staffCatMgr.html, />Categories<\/span><\/button>/);
  assert.match(staffCatMgr.html, />Manage<\/button>/);

  // 4. Restricted Staff: even if can_manage_categories: true in JSONB, Categories nav link & Manage CTA are OMITTED
  const restrictedMem = byWs.get("ws-staff-restricted");
  const restrictedData = workspaces.scopeStoreDataByCategoryAccess(SAMPLE_DATA, restrictedMem, {
    memberId: restrictedMem.id,
    categoryScope: "restricted",
    includeUncategorized: false,
    categoryIds: ["cat-elec"],
  });
  const staffRestricted = renderApp({ membership: restrictedMem, data: restrictedData });
  assert.doesNotMatch(staffRestricted.html, />Categories<\/span><\/button>/);
  assert.doesNotMatch(staffRestricted.html, />Manage<\/button>/);
  assert.match(staffRestricted.html, /Electronics/);
  assert.doesNotMatch(staffRestricted.html, /Office Supplies/);

  // 5. Viewer: Categories nav link, Add product, Record stock movement, and category widgets are all OMITTED, with is-single layout classes
  const viewerMem = byWs.get("ws-viewer");
  const viewerData = workspaces.scopeStoreDataByCategoryAccess(EMPTY_DATA, viewerMem, {
    memberId: viewerMem.id,
    categoryScope: "restricted",
    includeUncategorized: false,
    categoryIds: ["cat-elec"],
  });
  const viewerRender = renderApp({ membership: viewerMem, data: viewerData });
  assert.doesNotMatch(viewerRender.html, />Categories<\/span><\/button>/);
  assert.doesNotMatch(viewerRender.html, /Add product/);
  assert.doesNotMatch(viewerRender.html, /Record stock movement/);
  assert.doesNotMatch(viewerRender.html, /Value by Category/);
  assert.doesNotMatch(viewerRender.html, /Units by Category/);
  assert.doesNotMatch(viewerRender.html, /aria-label="Catalogue categories"/);
  assert.match(viewerRender.html, /snow-row-primary is-single/);
  assert.match(viewerRender.html, /snow-row-secondary is-single/);
});

test("ProductsPage, InventoryPage, CategoriesPage, and StockModal omit disallowed actions and columns cleanly", () => {
  const memberships = auth.parseUserWorkspaceMembershipsRpcPayload(RPC_MEMBERSHIPS).data;
  const byWs = new Map(memberships.map((m) => [m.workspaceId, m]));

  // Restricted Staff: can_create_products: true, can_edit_products: false, can_delete_products: true
  const staffMem = byWs.get("ws-staff-restricted");
  const staffCaps = workspaces.getWorkspaceUiCapabilities("cloud", staffMem);
  const staffScopedData = workspaces.scopeStoreDataByCategoryAccess(SAMPLE_DATA, staffMem, {
    memberId: staffMem.id,
    categoryScope: "restricted",
    includeUncategorized: false,
    categoryIds: ["cat-elec"],
  });

  const staffProductsHtml = renderToStaticMarkup(
    React.createElement(productsModule.ProductsPage, {
      data: staffScopedData,
      actions: NOOP_ACTIONS,
      isCloudMode: true,
      notify: () => {},
      canCreateProducts: staffCaps.canCreateProducts,
      canEditProducts: staffCaps.canEditProducts,
      canArchiveProducts: staffCaps.canArchiveProducts,
      requireCategory: staffCaps.isRestrictedMember,
      allowUncategorized: false,
    }),
  );
  assert.match(staffProductsHtml, /Add product/);
  assert.doesNotMatch(staffProductsHtml, /aria-label="Edit /);
  assert.match(staffProductsHtml, /aria-label="Archive USB-C Dock"/);
  assert.match(staffProductsHtml, /Electronics/);
  assert.doesNotMatch(staffProductsHtml, /Office Supplies/);

  // Staff with both edit & delete disabled: entire row-actions column is omitted
  const createOnlyProductsHtml = renderToStaticMarkup(
    React.createElement(productsModule.ProductsPage, {
      data: SAMPLE_DATA,
      actions: NOOP_ACTIONS,
      isCloudMode: true,
      notify: () => {},
      canCreateProducts: false,
      canEditProducts: false,
      canArchiveProducts: false,
    }),
  );
  assert.doesNotMatch(createOnlyProductsHtml, /Add product/);
  assert.doesNotMatch(createOnlyProductsHtml, /class="row-actions"/);
  assert.doesNotMatch(createOnlyProductsHtml, /aria-label="Edit /);
  assert.doesNotMatch(createOnlyProductsHtml, /aria-label="Archive /);

  // StockModal for Staff allowed only Outgoing movement renders only Outgoing tab
  const staffStockModalHtml = renderToStaticMarkup(
    React.createElement(stockModalModule.StockModal, {
      product: SAMPLE_DATA.products[0],
      allowedTypes: ["outgoing"],
      onClose: () => {},
      onSave: async () => {},
    }),
  );
  assert.match(staffStockModalHtml, />Outgoing</);
  assert.doesNotMatch(staffStockModalHtml, />Incoming</);
  assert.doesNotMatch(staffStockModalHtml, />Adjustment</);

  // Staff with all movement permissions false: InventoryPage omits Update stock column completely
  const noStockStaffInvHtml = renderToStaticMarkup(
    React.createElement(inventoryModule.InventoryPage, {
      data: SAMPLE_DATA,
      actions: NOOP_ACTIONS,
      notify: () => {},
      canCreateProducts: false,
      canAdjustStock: false,
      allowedMovementTypes: [],
    }),
  );
  assert.doesNotMatch(noStockStaffInvHtml, /Update stock/);
  assert.match(noStockStaffInvHtml, /Read-only stock availability across permitted products/);

  // CategoriesPage when !canManageCategories omits New category, row-actions, and applies readonly grid class
  const readonlyCategoriesHtml = renderToStaticMarkup(
    React.createElement(categoriesModule.CategoriesPage, {
      data: SAMPLE_DATA,
      actions: NOOP_ACTIONS,
      notify: () => {},
      canManageCategories: false,
    }),
  );
  assert.doesNotMatch(readonlyCategoriesHtml, /New category/);
  assert.doesNotMatch(readonlyCategoriesHtml, /class="row-actions"/);
  assert.match(readonlyCategoriesHtml, /class="category-row header readonly"/);
  assert.match(readonlyCategoriesHtml, /class="category-row readonly"/);

  // Viewer still retains authorized categories in ReportsPage
  const viewerMem = byWs.get("ws-viewer");
  const viewerData = workspaces.scopeStoreDataByCategoryAccess(SAMPLE_DATA, viewerMem, {
    memberId: viewerMem.id,
    categoryScope: "restricted",
    includeUncategorized: false,
    categoryIds: ["cat-elec"],
  });
  const viewerReportsHtml = renderToStaticMarkup(
    React.createElement(reportsModule.ReportsPage, {
      data: viewerData,
      notify: () => {},
    }),
  );
  assert.match(viewerReportsHtml, /Category analytics/);
  assert.match(viewerReportsHtml, /Electronics/);
  assert.doesNotMatch(viewerReportsHtml, /Office Supplies/);
});

test("SettingsPage, WorkspaceHubPage, and WorkspaceMembersPanel omit restricted tabs, metadata, and actions per role", () => {
  const memberships = auth.parseUserWorkspaceMembershipsRpcPayload(RPC_MEMBERSHIPS).data;
  const byWs = new Map(memberships.map((m) => [m.workspaceId, m]));

  // Owner SettingsPage renders workspace settings & backup
  const ownerSettingsHtml = renderToStaticMarkup(
    React.createElement(settingsModule.SettingsPage, {
      data: SAMPLE_DATA,
      onSave: async () => true,
      onImportData: () => {},
      onResetWorkspace: () => {},
      notify: () => {},
      isCloudMode: true,
      canViewWorkspaceSettings: true,
      canEditWorkspaceSettings: true,
    }),
  );
  assert.match(ownerSettingsHtml, /Business details/);
  assert.match(ownerSettingsHtml, /Workspace preferences/);
  assert.match(ownerSettingsHtml, /Save settings/);

  // Staff / Viewer SettingsPage omits workspace settings and renders zero disabled inputs
  const restrictedSettingsHtml = renderToStaticMarkup(
    React.createElement(settingsModule.SettingsPage, {
      data: SAMPLE_DATA,
      onSave: async () => true,
      onImportData: () => {},
      onResetWorkspace: () => {},
      notify: () => {},
      isCloudMode: true,
      canViewWorkspaceSettings: false,
      canEditWorkspaceSettings: false,
      onOpenWorkspaceHub: () => {},
      onSignOut: async () => ({ ok: true, data: null }),
    }),
  );
  assert.doesNotMatch(restrictedSettingsHtml, /Business details/);
  assert.doesNotMatch(restrictedSettingsHtml, /Save settings/);
  assert.doesNotMatch(restrictedSettingsHtml, /<input/);
  assert.doesNotMatch(restrictedSettingsHtml, /disabled=""/);
  assert.match(restrictedSettingsHtml, /settings-readonly-details/);
  assert.match(restrictedSettingsHtml, /Alex Morgan/);
  assert.match(restrictedSettingsHtml, /alex@example\.com/);
  assert.match(restrictedSettingsHtml, /Workspace hub/);

  // WorkspaceHubPage hides Settings & Members tabs and sensitive metadata for Staff and Viewer
  const viewerMem = byWs.get("ws-viewer");
  const viewerHubHtml = renderToStaticMarkup(
    React.createElement(hubModule.WorkspaceHubPage, {
      user: { id: "u-1", email: "alex@example.com", user_metadata: { full_name: "Alex Morgan" } },
      profile: { id: "u-1", email: "alex@example.com", fullName: "Alex Morgan", createdAt: "" },
      memberships,
      activeMembership: viewerMem,
      capabilities: workspaces.getWorkspaceUiCapabilities("cloud", viewerMem),
      error: null,
      refreshing: false,
      creatingWorkspace: false,
      createError: null,
      onClearCreateError: () => {},
      onSelectWorkspace: () => {},
      onCreateWorkspace: async () => ({ ok: false, error: "noop" }),
      onRefresh: async () => {},
      onSignOut: async () => ({ ok: true, data: null }),
      onEnterLocalDemo: () => {},
    }),
  );
  assert.doesNotMatch(viewerHubHtml, /role="tab">Settings</);
  assert.doesNotMatch(viewerHubHtml, /role="tab">Members</);
  assert.doesNotMatch(viewerHubHtml, /Low-stock alerts:/);
  assert.doesNotMatch(viewerHubHtml, /Slug: /);

  // Owner WorkspaceHubPage shows Settings and Members tabs
  const ownerMem = byWs.get("ws-owner");
  const ownerHubHtml = renderToStaticMarkup(
    React.createElement(hubModule.WorkspaceHubPage, {
      user: { id: "u-1", email: "alex@example.com", user_metadata: { full_name: "Alex Morgan" } },
      profile: { id: "u-1", email: "alex@example.com", fullName: "Alex Morgan", createdAt: "" },
      memberships,
      activeMembership: ownerMem,
      capabilities: workspaces.getWorkspaceUiCapabilities("cloud", ownerMem),
      error: null,
      refreshing: false,
      creatingWorkspace: false,
      createError: null,
      onClearCreateError: () => {},
      onSelectWorkspace: () => {},
      onCreateWorkspace: async () => ({ ok: false, error: "noop" }),
      onRefresh: async () => {},
      onSignOut: async () => ({ ok: true, data: null }),
      onEnterLocalDemo: () => {},
    }),
  );
  assert.match(ownerHubHtml, />Settings</);
  assert.match(ownerHubHtml, />Members</);
  assert.match(ownerHubHtml, /Slug: owner-ws/);

  // Admin in WorkspaceMembersPanel sees controls for Staff, but restriction notice instead of disabled controls for Owner/Admin
  const adminMem = byWs.get("ws-admin");
  const sampleMembers = [
    {
      memberId: "mem-owner",
      userId: "u-owner",
      fullName: "Owner Jane",
      role: "owner",
      status: "active",
      joinedAt: "2026-12-01T00:00:00Z",
      categoryScope: "all",
      includeUncategorized: true,
      categoryIds: [],
      categoryAccessLoaded: true,
    },
    {
      memberId: "mem-staff",
      userId: "u-staff",
      fullName: "Staff Bob",
      role: "staff",
      status: "active",
      joinedAt: "2026-12-01T01:00:00Z",
      categoryScope: "all",
      includeUncategorized: true,
      categoryIds: [],
      categoryAccessLoaded: true,
    },
  ];
  const adminPanelHtml = renderToStaticMarkup(
    React.createElement(membersPanelModule.WorkspaceMembersPanel, {
      membership: adminMem,
      currentUserId: "u-admin",
      members: sampleMembers,
      categories: [],
      invitations: [],
      loading: false,
      loadError: null,
      updatingMemberId: null,
      actionError: null,
      actionSuccess: null,
      onClearFeedback: () => {},
      onRefresh: async () => {},
      onUpdateMember: async () => ({ ok: true, data: { success: true, memberId: "mem-staff" } }),
    }),
  );
  assert.match(adminPanelHtml, /Admins cannot modify owners or other admins\./);
  assert.match(adminPanelHtml, /aria-label="Role for Staff Bob"/);
  assert.doesNotMatch(adminPanelHtml, /aria-label="Role for Owner Jane"/);
});

test("Workspace switching, session refresh, and Local Demo mode isolation update visibility dynamically", () => {
  const storage = createMemoryStorage();
  const userId = "user-switcher";
  const memberships = auth.parseUserWorkspaceMembershipsRpcPayload(RPC_MEMBERSHIPS).data;

  // Switch Owner -> Viewer -> Category-Manager Staff -> Local Demo
  workspaces.persistSelectedWorkspaceId(userId, "ws-owner", storage);
  let active = workspaces.resolveSelectedMembership(
    memberships,
    workspaces.readPersistedWorkspaceId(userId, storage),
  );
  let rendered = renderApp({ membership: active });
  assert.match(rendered.html, />Categories<\/span><\/button>/);
  assert.match(rendered.html, /Add product/);

  workspaces.persistSelectedWorkspaceId(userId, "ws-viewer", storage);
  active = workspaces.resolveSelectedMembership(
    memberships,
    workspaces.readPersistedWorkspaceId(userId, storage),
  );
  rendered = renderApp({ membership: active });
  assert.doesNotMatch(rendered.html, />Categories<\/span><\/button>/);
  assert.doesNotMatch(rendered.html, /Add product/);
  assert.doesNotMatch(rendered.html, /Value by Category/);

  // Simulated session refresh while active workspace is Restricted Staff & URL hash is #categories
  const refreshed = auth.parseUserWorkspaceMembershipsRpcPayload(RPC_MEMBERSHIPS).data;
  const restored = workspaces.resolveSelectedMembership(
    refreshed,
    workspaces.readPersistedWorkspaceId(userId, storage),
  );
  const previousLocation = globalThis.location;
  globalThis.location = { hash: "#categories" };
  try {
    const refreshedRender = renderApp({ membership: restored });
    assert.doesNotMatch(refreshedRender.html, />Categories<\/span><\/button>/);
    assert.doesNotMatch(refreshedRender.html, /New category/);
    assert.match(refreshedRender.html, /<h1>Overview<\/h1>/);
  } finally {
    if (previousLocation === undefined) {
      delete globalThis.location;
    } else {
      globalThis.location = previousLocation;
    }
  }

  // Local Demo mode keeps full capabilities isolated from Cloud Viewer state
  const localDemoRender = renderApp({ mode: "local-demo", membership: null });
  assert.match(localDemoRender.html, />Categories<\/span><\/button>/);
  assert.match(localDemoRender.html, /Add product/);
  assert.match(localDemoRender.html, /aria-label="Value by Category"/);
});
