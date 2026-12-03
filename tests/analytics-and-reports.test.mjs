import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { createServer } from "vite";

let viteServer;
let analytics;
let stock;
let inventoryExport;

before(async () => {
  viteServer = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
  });
  analytics = await viteServer.ssrLoadModule("/src/lib/analytics.ts");
  stock = await viteServer.ssrLoadModule("/src/lib/stock.ts");
  inventoryExport = await viteServer.ssrLoadModule("/src/lib/inventoryExport.ts");
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

function parseCsv(csv) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < csv.length; i += 1) {
    const ch = csv[i];
    if (inQuotes) {
      if (ch === '"' && csv[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const WS_A = "ws-alpha";
const WS_B = "ws-beta";

function buildFixtureStore() {
  const categories = [
    { id: "cat-elec", workspaceId: WS_A, name: "Electronics", description: "Devices & hubs" },
    { id: "cat-pack", workspaceId: WS_A, name: "Packaging", description: "Boxes & tape" },
    { id: "cat-other", workspaceId: WS_B, name: "Beta Only", description: "Other workspace" },
  ];

  const products = [
    {
      id: "p-out",
      workspaceId: WS_A,
      name: "USB-C Hub",
      sku: "HUB-01",
      categoryId: "cat-elec",
      unitCost: 25,
      sellingPrice: 55,
      quantity: 0,
      reorderLevel: 5,
      updatedAt: "2026-11-28T10:00:00Z",
    },
    {
      id: "p-low",
      workspaceId: WS_A,
      name: "Thermal Label Roll",
      sku: "LBL-02",
      categoryId: "cat-pack",
      unitCost: 10,
      sellingPrice: 22,
      quantity: 4,
      reorderLevel: 5,
      updatedAt: "2026-11-28T10:00:00Z",
    },
    {
      id: "p-near",
      workspaceId: WS_A,
      name: 'Kraft Box 12"',
      sku: "BOX-12",
      categoryId: "cat-pack",
      unitCost: 2.5,
      sellingPrice: 6,
      quantity: 12,
      reorderLevel: 10, // approaching ceiling = 10 + max(2, ceil(2.5)) = 13 -> approaching!
      updatedAt: "2026-11-28T10:00:00Z",
    },
    {
      id: "p-uncat",
      workspaceId: WS_A,
      name: "Dock Adapter",
      sku: "DCK-09",
      categoryId: "",
      unitCost: 15,
      sellingPrice: 30,
      quantity: 20,
      reorderLevel: 4, // approaching ceiling = 6 -> healthy
      updatedAt: "2026-11-28T10:00:00Z",
    },
    {
      id: "p-arch",
      workspaceId: WS_A,
      name: "Legacy Cable (Archived)",
      sku: "OLD-01",
      categoryId: "cat-elec",
      unitCost: 100,
      sellingPrice: 150,
      quantity: 50,
      reorderLevel: 10,
      updatedAt: "2026-11-01T10:00:00Z",
      archivedAt: "2026-11-15T10:00:00Z",
    },
    {
      id: "p-beta",
      workspaceId: WS_B,
      name: "Beta Sensor",
      sku: "BET-99",
      categoryId: "cat-other",
      unitCost: 99,
      sellingPrice: 199,
      quantity: 10,
      reorderLevel: 2,
      updatedAt: "2026-11-28T10:00:00Z",
    },
  ];

  const movements = [
    {
      id: "m-1",
      workspaceId: WS_A,
      productId: "p-low",
      type: "incoming",
      quantity: 15,
      previousStock: 0,
      updatedStock: 15,
      date: "2026-11-25T14:00:00Z",
      notes: "Supplier PO #104, pallet A",
    },
    {
      id: "m-2",
      workspaceId: WS_A,
      productId: "p-low",
      type: "outgoing",
      quantity: 9,
      previousStock: 15,
      updatedStock: 6,
      date: "2026-11-25T18:00:00Z",
      notes: "Order fulfillment",
    },
    {
      id: "m-3",
      workspaceId: WS_A,
      productId: "p-low",
      type: "adjustment",
      quantity: -2,
      previousStock: 6,
      updatedStock: 4,
      date: "2026-11-27T12:00:00Z",
      notes: 'Damaged roll "wet box"',
    },
    {
      id: "m-4",
      workspaceId: WS_A,
      productId: "p-near",
      type: "incoming",
      quantity: 20,
      previousStock: 0,
      updatedStock: 20,
      date: "2026-11-29T10:00:00Z",
      notes: "Restock",
    },
    {
      id: "m-5",
      workspaceId: WS_A,
      productId: "p-near",
      type: "outgoing",
      quantity: 8,
      previousStock: 20,
      updatedStock: 12,
      date: "2026-11-30T15:00:00Z",
      notes: "Dispatch batch",
    },
    {
      id: "m-6",
      workspaceId: WS_A,
      productId: "p-uncat",
      type: "adjustment",
      quantity: 3,
      previousStock: 17,
      updatedStock: 20,
      date: "2026-11-30T16:00:00Z",
      notes: "Cycle count surplus",
    },
    // Old movement (outside 7d, inside 30d/90d)
    {
      id: "m-old",
      workspaceId: WS_A,
      productId: "p-out",
      type: "outgoing",
      quantity: 12,
      previousStock: 12,
      updatedStock: 0,
      date: "2026-11-10T10:00:00Z",
      notes: "November clearance",
    },
    // Different workspace movement (must be excluded when scoped to WS_A)
    {
      id: "m-beta",
      workspaceId: WS_B,
      productId: "p-beta",
      type: "incoming",
      quantity: 100,
      previousStock: 0,
      updatedStock: 100,
      date: "2026-11-30T11:00:00Z",
      notes: "Beta warehouse",
    },
  ];

  return {
    categories,
    products,
    movements,
    settings: {
      businessName: "North Dock, HQ",
      currency: "USD",
      lowStockAlerts: true,
      emailSummaries: false,
    },
  };
}

test("1 & 2 & 3. incoming, outgoing, total volume, net change, and separate adjustments", () => {
  const { movements, products } = buildFixtureStore();
  // Add a duplicate movement ID to verify deduplication too
  const withDuplicate = [...movements, { ...movements[0] }];
  const now = new Date("2026-11-30T20:00:00Z");

  const series = analytics.buildMovementSeries(withDuplicate, {
    granularity: "daily",
    range: { preset: "7" }, // 2026-11-24 .. 2026-11-30
    now,
    timeZone: "UTC",
    workspaceId: WS_A,
  });

  // WS_A movements in Nov 24..30:
  // incoming: 15 (m-1) + 20 (m-4) = 35
  // outgoing: 9 (m-2) + 8 (m-5) = 17
  // totalVolume = 35 + 17 = 52
  // netChange = 35 - 17 = 18
  // adjustments: m-3 (-2), m-6 (+3) => count 2, net +1, gross 5 (NOT included in incoming/outgoing/volume!)
  assert.equal(series.incoming, 35);
  assert.equal(series.outgoing, 17);
  assert.equal(series.totalVolume, 52);
  assert.equal(series.totalMoved, 52);
  assert.equal(series.netChange, 18);
  assert.equal(series.adjustmentCount, 2);
  assert.equal(series.adjustmentNet, 1);
  assert.equal(series.adjustmentGross, 5);

  // Zero-filled daily buckets across all 7 calendar days (Nov 24..Nov 30)
  assert.equal(series.buckets.length, 7);
  assert.deepEqual(
    series.buckets.map((b) => b.dayKey),
    [
      "2026-11-24",
      "2026-11-25",
      "2026-11-26",
      "2026-11-27",
      "2026-11-28",
      "2026-11-29",
      "2026-11-30",
    ],
  );

  // Nov 26 has 0 movements and stays 0/0/0 (never omitted or fabricated)
  const nov26 = series.buckets.find((b) => b.dayKey === "2026-11-26");
  assert.equal(nov26.incoming, 0);
  assert.equal(nov26.outgoing, 0);
  assert.equal(nov26.totalVolume, 0);
  assert.equal(nov26.netChange, 0);
  assert.equal(nov26.adjustmentCount, 0);

  // Nov 27 has only adjustment (-2) -> volume 0, netChange 0, adjustmentNet -2
  const nov27 = series.buckets.find((b) => b.dayKey === "2026-11-27");
  assert.equal(nov27.incoming, 0);
  assert.equal(nov27.outgoing, 0);
  assert.equal(nov27.totalVolume, 0);
  assert.equal(nov27.netChange, 0);
  assert.equal(nov27.adjustmentCount, 1);
  assert.equal(nov27.adjustmentNet, -2);
  assert.equal(nov27.adjustmentGross, 2);

  // Nov 25 has incoming 15, outgoing 9 -> volume 24, net +6
  const nov25 = series.buckets.find((b) => b.dayKey === "2026-11-25");
  assert.equal(nov25.incoming, 15);
  assert.equal(nov25.outgoing, 9);
  assert.equal(nov25.totalVolume, 24);
  assert.equal(nov25.netChange, 6);

  // Top moved products in 7d window (ranked by totalVolume = incoming + outgoing)
  const filtered7 = analytics.filterMovementsByDateRange(withDuplicate, { preset: "7" }, {
    now,
    timeZone: "UTC",
    workspaceId: WS_A,
  });
  const topProducts = analytics.calculateTopMovedProducts(filtered7, products, 8, WS_A);
  assert.equal(topProducts[0].productId, "p-near"); // 20 + 8 = 28 volume
  assert.equal(topProducts[0].netChange, 12);
  assert.equal(topProducts[1].productId, "p-low"); // 15 + 9 = 24 volume, 1 adj (-2)
  assert.equal(topProducts[1].adjustmentCount, 1);
  assert.equal(topProducts[1].adjustmentNet, -2);
  assert.equal(topProducts[2].productId, "p-uncat"); // 0 volume, 1 adj (+3)
  assert.equal(topProducts[2].totalVolume, 0);
  assert.equal(topProducts[2].adjustmentNet, 3);
});

test("4. date-range filtering presets (today, 7, 30, all, custom, incomplete/swapped) & weekly/monthly buckets", () => {
  const { movements } = buildFixtureStore();
  const now = new Date("2026-11-30T20:00:00Z");

  // Today preset (UTC Nov 30): m-5 (outgoing 8) + m-6 (adj +3)
  const todayList = analytics.filterMovementsByDateRange(movements, { preset: "today" }, {
    now,
    timeZone: "UTC",
    workspaceId: WS_A,
  });
  assert.deepEqual(
    todayList.map((m) => m.id),
    ["m-5", "m-6"],
  );

  // 30d preset includes m-old (Nov 10)
  const list30 = analytics.filterMovementsByDateRange(movements, { preset: "30" }, {
    now,
    timeZone: "UTC",
    workspaceId: WS_A,
  });
  assert.equal(list30.length, 7);

  // Swapped custom dates auto-normalize cleanly
  const swappedCustom = analytics.filterMovementsByDateRange(
    movements,
    { preset: "custom", startDate: "2026-11-28", endDate: "2026-11-25" },
    { now, timeZone: "UTC", workspaceId: WS_A },
  );
  assert.deepEqual(
    swappedCustom.map((m) => m.id),
    ["m-1", "m-2", "m-3"],
  );

  // Incomplete custom range flags incomplete and returns empty without error
  const incompleteSeries = analytics.buildMovementSeries(movements, {
    granularity: "daily",
    range: { preset: "custom", startDate: "2026-11-25", endDate: "" },
    now,
    timeZone: "UTC",
    workspaceId: WS_A,
  });
  assert.equal(incompleteSeries.window.isIncompleteCustomRange, true);
  assert.equal(incompleteSeries.buckets.length, 0);
  assert.equal(incompleteSeries.totalVolume, 0);

  // Weekly aggregation (Monday-start): Nov 9..15, Nov 16..22, Nov 23..29, Nov 30..Dec 6
  const weeklyAll = analytics.buildMovementSeries(movements, {
    granularity: "weekly",
    range: { preset: "all" },
    now,
    timeZone: "UTC",
    workspaceId: WS_A,
  });
  assert.deepEqual(
    weeklyAll.buckets.map((b) => b.startKey),
    ["2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"],
  );
  assert.equal(weeklyAll.buckets[0].outgoing, 12); // m-old on Nov 10
  assert.equal(weeklyAll.buckets[1].totalVolume, 0); // empty gap week preserved
  assert.equal(weeklyAll.buckets[2].incoming, 35); // m-1 + m-4
  assert.equal(weeklyAll.buckets[2].outgoing, 9); // m-2
  assert.equal(weeklyAll.buckets[2].adjustmentNet, -2); // m-3
  assert.equal(weeklyAll.buckets[3].outgoing, 8); // m-5
  assert.equal(weeklyAll.buckets[3].adjustmentNet, 3); // m-6

  // Monthly aggregation across cross-month span
  const crossMonthMovements = [
    ...movements,
    {
      id: "m-sep",
      workspaceId: WS_A,
      productId: "p-out",
      type: "incoming",
      quantity: 10,
      previousStock: 0,
      updatedStock: 10,
      date: "2026-09-15T10:00:00Z",
      notes: "Sept initial",
    },
  ];
  const monthlyAll = analytics.buildMovementSeries(crossMonthMovements, {
    granularity: "monthly",
    range: { preset: "all" },
    now,
    timeZone: "UTC",
    workspaceId: WS_A,
  });
  assert.deepEqual(
    monthlyAll.buckets.map((b) => b.key),
    ["2026-09", "2026-10", "2026-11"],
  );
  assert.equal(monthlyAll.buckets[0].incoming, 10);
  assert.equal(monthlyAll.buckets[1].totalVolume, 0); // zero-filled Oct
  assert.equal(monthlyAll.buckets[2].outgoing, 29); // 9 + 8 + 12

  // >180d daily clipping preserves full summary while keeping daily buckets bounded to 180 days
  const veryOldMovements = [
    {
      id: "m-yr-old",
      workspaceId: WS_A,
      productId: "p-out",
      type: "incoming",
      quantity: 50,
      previousStock: 0,
      updatedStock: 50,
      date: "2026-01-05T10:00:00Z",
      notes: "January stock",
    },
    ...movements.filter((m) => m.workspaceId === WS_A),
  ];
  const clippedDaily = analytics.buildMovementSeries(veryOldMovements, {
    granularity: "daily",
    range: { preset: "all" },
    now,
    timeZone: "UTC",
    workspaceId: WS_A,
  });
  assert.equal(clippedDaily.isDailyClipped, true);
  assert.equal(clippedDaily.buckets.length, 180);
  assert.equal(clippedDaily.incoming, 85); // 50 + 15 + 20 full summary still exact
});

test("5. timezone boundary handling across midnight and DST", () => {
  // 2026-12-01T02:30:00Z is Nov 30 18:30 in America/Los_Angeles (-08:00), Dec 01 02:30 in UTC
  const lateNightIso = "2026-12-01T02:30:00.000Z";
  assert.equal(analytics.toDateKey(lateNightIso, "America/Los_Angeles"), "2026-11-30");
  assert.equal(analytics.toDateKey(lateNightIso, "UTC"), "2026-12-01");

  const tzMovements = [
    {
      id: "m-tz",
      workspaceId: WS_A,
      productId: "p-low",
      type: "incoming",
      quantity: 7,
      previousStock: 0,
      updatedStock: 7,
      date: lateNightIso,
      notes: "Late shift receipt",
    },
  ];

  // At 2026-12-01T06:00:00Z, it is still Nov 30 (22:00 PST) in LA, and Dec 1 (06:00) in UTC
  const now = new Date("2026-12-01T06:00:00.000Z");

  const laToday = analytics.buildMovementSeries(tzMovements, {
    granularity: "daily",
    range: { preset: "today" },
    now,
    timeZone: "America/Los_Angeles",
  });
  assert.equal(laToday.window.startKey, "2026-11-30");
  assert.equal(laToday.buckets[0].dayKey, "2026-11-30");
  assert.equal(laToday.buckets[0].incoming, 7);

  const utcToday = analytics.buildMovementSeries(tzMovements, {
    granularity: "daily",
    range: { preset: "today" },
    now,
    timeZone: "UTC",
  });
  assert.equal(utcToday.window.startKey, "2026-12-01");
  assert.equal(utcToday.buckets[0].dayKey, "2026-12-01");
  assert.equal(utcToday.buckets[0].incoming, 7);

  // DST fall-back day (2026-11-01 in America/New_York): adding days keeps exact calendar progression
  const nyDstDay = analytics.toDateKey("2026-11-01T05:30:00.000Z", "America/New_York");
  assert.equal(nyDstDay, "2026-11-01");
  assert.equal(analytics.addDaysToDateKey("2026-11-01", 1), "2026-11-02");
  assert.equal(analytics.getWeekStartKey("2026-11-01"), "2026-10-26"); // Sunday belongs to Mon Oct 26 week
});

test("6 & 7 & 8. archived exclusion, category aggregation, approaching reorder, and workspace isolation", () => {
  const { categories, products } = buildFixtureStore();

  // Stock overview for WS_A:
  // Active WS_A products: p-out (qty 0, cost 25), p-low (qty 4, cost 10), p-near (qty 12, cost 2.5), p-uncat (qty 20, cost 15)
  // Excluded: p-arch (archivedAt set, 50 units * $100), p-beta (WS_B, 10 units * $99)
  const overviewA = analytics.calculateStockOverview(products, WS_A);
  assert.equal(overviewA.totalProducts, 4);
  assert.equal(overviewA.availableCount, 3);
  assert.equal(overviewA.totalUnits, 36); // 0 + 4 + 12 + 20
  assert.equal(overviewA.inventoryValue, 370); // 0 + 40 + 30 + 300
  assert.deepEqual(
    overviewA.outOfStock.map((p) => p.id),
    ["p-out"],
  );
  assert.deepEqual(
    overviewA.lowStock.map((p) => p.id),
    ["p-low"],
  );
  assert.deepEqual(
    overviewA.approachingReorder.map((p) => p.id),
    ["p-near"],
  );
  assert.equal(stock.isApproachingReorder(products[2]), true);
  assert.equal(stock.isApproachingReorder(products[3]), false);

  // Category analytics for WS_A reconciles exactly with overview totals
  const catAnalytics = analytics.calculateCategoryAnalytics(categories, products, WS_A);
  const sumCatProducts = catAnalytics.items.reduce((s, r) => s + r.productCount, 0);
  const sumCatUnits = catAnalytics.items.reduce((s, r) => s + r.units, 0);
  const sumCatValue = catAnalytics.items.reduce((s, r) => s + r.value, 0);

  assert.equal(sumCatProducts, overviewA.totalProducts);
  assert.equal(sumCatUnits, overviewA.totalUnits);
  assert.equal(sumCatValue, overviewA.inventoryValue);

  // Beta Only (WS_B) must not leak into WS_A
  assert.equal(
    catAnalytics.items.some((r) => r.id === "cat-other"),
    false,
  );
  // Uncategorized active product p-uncat is included cleanly
  const uncat = catAnalytics.items.find((r) => r.isUncategorized);
  assert.ok(uncat);
  assert.equal(uncat.productCount, 1);
  assert.equal(uncat.units, 20);
  assert.equal(uncat.value, 300);

  // Packaging: p-low (4 * 10 = 40) + p-near (12 * 2.5 = 30) = 16 units, $70, 1 lowStock
  const pack = catAnalytics.items.find((r) => r.id === "cat-pack");
  assert.ok(pack);
  assert.equal(pack.productCount, 2);
  assert.equal(pack.units, 16);
  assert.equal(pack.value, 70);
  assert.equal(pack.lowStockCount, 1);
  assert.equal(pack.outOfStockCount, 0);

  // Electronics: p-out only (p-arch archived!) -> 1 product, 0 units, $0, 1 outOfStock
  const elec = catAnalytics.items.find((r) => r.id === "cat-elec");
  assert.ok(elec);
  assert.equal(elec.productCount, 1);
  assert.equal(elec.units, 0);
  assert.equal(elec.value, 0);
  assert.equal(elec.outOfStockCount, 1);
});

test("9. empty datasets and limited history detection", () => {
  const emptyOverview = analytics.calculateStockOverview([], WS_A);
  assert.equal(emptyOverview.totalProducts, 0);
  assert.equal(emptyOverview.totalUnits, 0);
  assert.equal(emptyOverview.inventoryValue, 0);

  const emptySeries = analytics.buildMovementSeries([], {
    granularity: "daily",
    range: { preset: "7" },
    now: new Date("2026-11-30T12:00:00Z"),
    timeZone: "UTC",
    workspaceId: WS_A,
  });
  assert.equal(emptySeries.buckets.length, 0);
  assert.equal(emptySeries.totalVolume, 0);
  assert.equal(emptySeries.hasLimitedHistory, false);

  // Single active day across a 7-day range flags hasLimitedHistory = true
  const singleDaySeries = analytics.buildMovementSeries(
    [
      {
        id: "m-one",
        workspaceId: WS_A,
        productId: "p-1",
        type: "incoming",
        quantity: 5,
        previousStock: 0,
        updatedStock: 5,
        date: "2026-11-30T10:00:00Z",
        notes: "Initial",
      },
    ],
    {
      granularity: "daily",
      range: { preset: "7" },
      now: new Date("2026-11-30T12:00:00Z"),
      timeZone: "UTC",
      workspaceId: WS_A,
    },
  );
  assert.equal(singleDaySeries.buckets.length, 7);
  assert.equal(singleDaySeries.activeBucketCount, 1);
  assert.equal(singleDaySeries.hasLimitedHistory, true);
});

test("10. CSV exports respect active filters, workspace scope, archived exclusion, and RFC-4180 escaping", () => {
  const store = buildFixtureStore();
  const now = new Date("2026-11-30T20:00:00Z");

  // 1) Movements CSV filtered to Last 7 days in WS_A
  const movFile = inventoryExport.buildMovementsCsvExport(store, {
    now,
    timeZone: "UTC",
    workspaceId: WS_A,
    range: { preset: "7" },
  });
  assert.equal(movFile.filename, "stockroom-north-dock-hq-movements.csv");
  const movRows = parseCsv(movFile.content);
  // Header + 6 movements in 7d for WS_A (excludes m-old and m-beta)
  assert.equal(movRows.length, 7);
  const movHeader = movRows[0];
  assert.deepEqual(movHeader.slice(0, 9), [
    "Occurred at",
    "Calendar date",
    "Product",
    "SKU",
    "Category",
    "Type",
    "Incoming units",
    "Outgoing units",
    "Adjustment delta",
  ]);
  // Verify RFC-4180 quote escaping preserved commas & quotes in notes
  const adjRow = movRows.find((r) => r[5] === "adjustment" && r[8] === "-2");
  assert.ok(adjRow);
  assert.equal(adjRow[6], "0");
  assert.equal(adjRow[7], "0");
  assert.equal(adjRow[11], 'Damaged roll "wet box"');

  // 2) Products CSV filtered to "attention" (out + low + approaching = 3 items, excludes p-uncat healthy, p-arch archived, p-beta WS_B)
  const prodAttentionFile = inventoryExport.buildProductsCsvExport(store, {
    workspaceId: WS_A,
    healthFilter: "attention",
  });
  const prodAttentionRows = parseCsv(prodAttentionFile.content);
  assert.equal(prodAttentionRows.length, 4); // header + 3 attention products
  assert.deepEqual(
    prodAttentionRows.slice(1).map((r) => r[1]),
    ["HUB-01", "LBL-02", "BOX-12"],
  );
  // Quotes inside product name Kraft Box 12" preserved cleanly
  assert.equal(prodAttentionRows[3][0], 'Kraft Box 12"');

  // 3) Categories CSV scoped to WS_A matches category analytics
  const catFile = inventoryExport.buildCategoriesCsvExport(store, { workspaceId: WS_A });
  const catRows = parseCsv(catFile.content);
  assert.equal(catRows.length, 4); // header + Uncategorized + Packaging + Electronics
  assert.equal(catRows[1][0], "Uncategorized");
  assert.equal(catRows[1][5], "300.00");
  assert.equal(catRows[2][0], "Packaging");
  assert.equal(catRows[2][5], "70.00");
  assert.equal(catRows[3][0], "Electronics");
  assert.equal(catRows[3][5], "0.00");
});
