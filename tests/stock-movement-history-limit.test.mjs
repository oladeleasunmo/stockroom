import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { after, before } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const ROOT = process.cwd();
let viteServer;
let inventoryApi;
let inventoryExport;
let analytics;
let workspaceMutations;
let movementsPageModule;
let reportsPageModule;
let workspaceBackup;
let settingsPageModule;

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function parseTimestampKey(iso) {
  // Normalize +00:00/+00 -> Z and expand fractional digits to 6 places for exact lexical+epoch ordering
  const normalized = String(iso).trim().replace(/([+-]00(?::?00)?)$/, "Z");
  const ms = Date.parse(normalized);
  const match = normalized.match(/\.(\d+)/);
  const micros = match ? Number(match[1].slice(0, 6).padEnd(6, "0")) : 0;
  return { ms, micros };
}

function compareTimestampDesc(a, b) {
  const ta = parseTimestampKey(a);
  const tb = parseTimestampKey(b);
  if (tb.ms !== ta.ms) return tb.ms - ta.ms;
  return tb.micros - ta.micros;
}

function compareTimestamp(a, b) {
  const ta = parseTimestampKey(a);
  const tb = parseTimestampKey(b);
  if (ta.ms !== tb.ms) return ta.ms - tb.ms;
  return ta.micros - tb.micros;
}

/**
 * Simulates a Supabase PostgREST client enforcing db-max-rows = 1000,
 * exact counts, .eq/.is/.gte/.lt/.or keyset filters, multi-column .order, .limit, .range,
 * and optional transient failure injection.
 */
function createMockPostgrestClient(dbState, options = {}) {
  const maxRows = options.maxRows ?? 1000;
  const queryLog = [];

  class MockQueryBuilder {
    constructor(table) {
      this.table = table;
      this.selectOptions = {};
      this.filters = [];
      this.orders = [];
      this.limitCount = null;
      this.rangeBounds = null;
    }

    select(_columns, selectOpts = {}) {
      this.selectOptions = selectOpts;
      return this;
    }

    eq(col, val) {
      this.filters.push((row) => row[col] === val);
      return this;
    }

    is(col, val) {
      this.filters.push((row) => (row[col] ?? null) === val);
      return this;
    }

    gte(col, val) {
      this.filters.push((row) => compareTimestamp(row[col], val) >= 0);
      return this;
    }

    lt(col, val) {
      this.filters.push((row) => compareTimestamp(row[col], val) < 0);
      return this;
    }

    or(expr) {
      // Parse: occurred_at.lt."<ts>",and(occurred_at.eq."<ts>",id.lt."<id>")
      const match = expr.match(
        /^occurred_at\.lt\."([^"]+)",and\(occurred_at\.eq\."([^"]+)",id\.lt\."([^"]+)"\)$/,
      );
      if (!match) {
        throw new Error(`Unexpected PostgREST .or() filter syntax: ${expr}`);
      }
      const [, tsLt, tsEq, idLt] = match;
      this.filters.push((row) => {
        const cmpLt = compareTimestamp(row.occurred_at, tsLt);
        if (cmpLt < 0) return true;
        const cmpEq = compareTimestamp(row.occurred_at, tsEq);
        return cmpEq === 0 && String(row.id) < String(idLt);
      });
      return this;
    }

    order(col, { ascending = true } = {}) {
      this.orders.push({ col, ascending });
      return this;
    }

    limit(n) {
      this.limitCount = n;
      return this;
    }

    range(from, to) {
      this.rangeBounds = { from, to };
      return this;
    }

    then(resolve, reject) {
      return Promise.resolve(this.execute()).then(resolve, reject);
    }

    execute() {
      const callIndex = queryLog.length;
      queryLog.push({
        table: this.table,
        limitCount: this.limitCount,
        rangeBounds: this.rangeBounds,
        orders: [...this.orders],
        countOption: this.selectOptions?.count ?? null,
      });

      if (options.failOnCall && options.failOnCall(this.table, callIndex)) {
        return { data: null, error: { message: "Simulated network timeout" }, count: null };
      }

      const sourceRows = [...(dbState[this.table] ?? [])];
      let rows = sourceRows.filter((row) => this.filters.every((fn) => fn(row)));

      if (this.orders.length > 0) {
        rows.sort((a, b) => {
          for (const { col, ascending } of this.orders) {
            let cmp = 0;
            if (col === "occurred_at") {
              cmp = -compareTimestampDesc(a[col], b[col]);
            } else {
              cmp = String(a[col] ?? "").localeCompare(String(b[col] ?? ""));
            }
            if (cmp !== 0) return ascending ? cmp : -cmp;
          }
          return 0;
        });
      }

      const exactCount = this.selectOptions?.count === "exact" ? rows.length : null;

      if (this.rangeBounds) {
        const { from, to } = this.rangeBounds;
        const cappedEnd = Math.min(to + 1, from + maxRows);
        rows = rows.slice(from, cappedEnd);
      } else if (this.limitCount !== null) {
        rows = rows.slice(0, Math.min(this.limitCount, maxRows));
      } else {
        rows = rows.slice(0, maxRows);
      }

      return { data: rows, error: null, count: exactCount };
    }
  }

  return {
    queryLog,
    from(table) {
      return new MockQueryBuilder(table);
    },
  };
}

function makeSeededMovementRows(count, workspaceId = "ws-1") {
  const baseMs = Date.parse("2026-12-01T12:00:00.000Z");
  const rows = [];
  for (let i = 0; i < count; i++) {
    const iso = new Date(baseMs - i * 3600_000).toISOString();
    rows.push({
      id: `mov-${String(i).padStart(5, "0")}`,
      workspace_id: workspaceId,
      product_id: i % 2 === 0 ? "prod-1" : "prod-2",
      type: i % 3 === 0 ? "outgoing" : i % 5 === 0 ? "adjustment" : "incoming",
      quantity: i % 5 === 0 ? -2 : 5,
      previous_stock: 50,
      updated_stock: i % 5 === 0 ? 48 : 55,
      occurred_at: iso,
      notes: `Movement ${i}`,
    });
  }
  return rows;
}

before(async () => {
  viteServer = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
  });
  inventoryApi = await viteServer.ssrLoadModule("/src/lib/inventoryApi.ts");
  inventoryExport = await viteServer.ssrLoadModule("/src/lib/inventoryExport.ts");
  analytics = await viteServer.ssrLoadModule("/src/lib/analytics.ts");
  workspaceMutations = await viteServer.ssrLoadModule("/src/lib/workspaceMutations.ts");
  movementsPageModule = await viteServer.ssrLoadModule("/src/features/movements/MovementsPage.tsx");
  reportsPageModule = await viteServer.ssrLoadModule("/src/features/reports/ReportsPage.tsx");
  workspaceBackup = await viteServer.ssrLoadModule("/src/lib/workspaceBackup.ts");
  settingsPageModule = await viteServer.ssrLoadModule("/src/features/settings/SettingsPage.tsx");
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

test("1. Migrations keep composite keyset index and contain no unsafe CONCURRENTLY drops", () => {
  const optSql = readRepoFile("supabase/migrations/20261207000001_optimize_stock_movement_pagination.sql");
  assert.match(optSql, /create index stock_movements_workspace_occurred_id_idx/i);
  assert.match(optSql, /\(workspace_id,\s*occurred_at\s+desc,\s*id\s+desc\)/i);

  const migrationFiles = fs
    .readdirSync(path.join(ROOT, "supabase/migrations"))
    .filter((file) => file.endsWith(".sql"));
  for (const file of migrationFiles) {
    const sql = readRepoFile(path.join("supabase/migrations", file));
    assert.doesNotMatch(
      sql,
      /\bconcurrently\b/i,
      `Migration ${file} must not rely on CONCURRENTLY inside transaction-managed migration runners`,
    );
  }
});

test("2. Cursor quoting preserves microsecond timestamps, handles offsets, and guards empty cursors", async () => {
  const rawUtc = "2026-11-20T14:30:05.123456+00:00";
  assert.equal(inventoryApi.normalizeCursorTimestamp(rawUtc), "2026-11-20T14:30:05.123456Z");
  assert.equal(
    inventoryApi.buildMovementCursorFilter({ occurredAt: rawUtc, id: "mov-999" }),
    'occurred_at.lt."2026-11-20T14:30:05.123456Z",and(occurred_at.eq."2026-11-20T14:30:05.123456Z",id.lt."mov-999")',
  );

  // Non-UTC offsets remain intact and quoted for PostgREST
  const rawOffset = "2026-11-20T16:30:05.987654+02:00";
  assert.equal(inventoryApi.normalizeCursorTimestamp(rawOffset), "2026-11-20T16:30:05.987654+02:00");
  assert.equal(
    inventoryApi.buildMovementCursorFilter({ occurredAt: rawOffset, id: "mov-offset" }),
    'occurred_at.lt."2026-11-20T16:30:05.987654+02:00",and(occurred_at.eq."2026-11-20T16:30:05.987654+02:00",id.lt."mov-offset")',
  );

  // Empty cursor fields do not invoke .or()
  const db = { categories: [], products: [], stock_movements: makeSeededMovementRows(3, "ws-1") };
  const client = createMockPostgrestClient(db);
  const res = await inventoryApi.fetchWorkspaceMovementsPage(
    "ws-1",
    { pageSize: 10, cursor: { occurredAt: "  ", id: "" } },
    client,
  );
  assert.equal(res.ok, true);
  assert.equal(res.data.movements.length, 3);
});

test("3. Keyset pagination handles >1,000 rows, identical microsecond timestamps, and concurrent new inserts without drift", async () => {
  const rows = [
    // 4 records sharing exact microsecond timestamp with non-trivial UUID ordering
    {
      id: "00000000-0000-0000-0000-00000000000d",
      workspace_id: "ws-1",
      product_id: "prod-1",
      type: "incoming",
      quantity: 1,
      previous_stock: 0,
      updated_stock: 1,
      occurred_at: "2026-12-05T10:00:00.654321+00:00",
      notes: "tie d",
    },
    {
      id: "00000000-0000-0000-0000-00000000000c",
      workspace_id: "ws-1",
      product_id: "prod-1",
      type: "incoming",
      quantity: 1,
      previous_stock: 1,
      updated_stock: 2,
      occurred_at: "2026-12-05T10:00:00.654321+00:00",
      notes: "tie c",
    },
    {
      id: "00000000-0000-0000-0000-00000000000b",
      workspace_id: "ws-1",
      product_id: "prod-1",
      type: "incoming",
      quantity: 1,
      previous_stock: 2,
      updated_stock: 3,
      occurred_at: "2026-12-05T10:00:00.654321+00:00",
      notes: "tie b",
    },
    {
      id: "00000000-0000-0000-0000-00000000000a",
      workspace_id: "ws-1",
      product_id: "prod-1",
      type: "incoming",
      quantity: 1,
      previous_stock: 3,
      updated_stock: 4,
      occurred_at: "2026-12-05T10:00:00.654321+00:00",
      notes: "tie a",
    },
    ...makeSeededMovementRows(1196, "ws-1"),
  ];

  const db = { categories: [], products: [], stock_movements: rows };
  const client = createMockPostgrestClient(db);

  // Page through in slices of 3 so the tie-broken microsecond group splits across page 1 & page 2
  const collected = [];
  let cursor = null;
  let pageCount = 0;

  // Fetch first page
  const page1 = await inventoryApi.fetchWorkspaceMovementsPage(
    "ws-1",
    { pageSize: 3, cursor },
    client,
  );
  assert.equal(page1.ok, true);
  assert.equal(page1.data.movements.length, 3);
  assert.equal(page1.data.hasMore, true);
  collected.push(...page1.data.movements);
  cursor = page1.data.nextCursor;
  pageCount++;

  // Simulate 5 brand-new movements inserted mid-pagination
  for (let n = 0; n < 5; n++) {
    db.stock_movements.unshift({
      id: `new-mov-${n}`,
      workspace_id: "ws-1",
      product_id: "prod-1",
      type: "incoming",
      quantity: 10,
      previous_stock: 100,
      updated_stock: 110,
      occurred_at: `2026-12-06T12:00:0${n}.000000Z`,
      notes: "Inserted during pagination",
    });
  }

  // Continue paging remaining historical records with pageSize = 50
  while (cursor) {
    const next = await inventoryApi.fetchWorkspaceMovementsPage(
      "ws-1",
      { pageSize: 50, cursor },
      client,
    );
    assert.equal(next.ok, true);
    collected.push(...next.data.movements);
    cursor = next.data.hasMore ? next.data.nextCursor : null;
    pageCount++;
  }

  assert.ok(pageCount > 20);
  // Every single one of the original 1,200 historical records was fetched with 0 duplicates and 0 skipped
  assert.equal(collected.length, 1200);
  assert.equal(new Set(collected.map((m) => m.id)).size, 1200);
  // Verify the 4th microsecond tie-group record ('...000a') landed cleanly first on page 2
  assert.equal(collected[3].id, "00000000-0000-0000-0000-00000000000a");
});

test("4. fetchWorkspaceInventory computes exact totalMovementCount and accurate hasMoreMovements at 1,000 boundary", async () => {
  // Exactly 1,000 rows -> hasMoreMovements MUST be false
  const db1000 = {
    categories: [{ id: "cat-1", workspace_id: "ws-1", name: "Core", description: "" }],
    products: [
      {
        id: "prod-1",
        workspace_id: "ws-1",
        category_id: "cat-1",
        name: "Widget",
        sku: "W-1",
        description: "",
        unit_cost: 5,
        selling_price: 10,
        quantity: 20,
        reorder_level: 5,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
        archived_at: null,
      },
    ],
    stock_movements: makeSeededMovementRows(1000, "ws-1"),
  };
  const res1000 = await inventoryApi.fetchWorkspaceInventory("ws-1", createMockPostgrestClient(db1000));
  assert.equal(res1000.ok, true);
  assert.equal(res1000.data.movements.length, 1000);
  assert.equal(res1000.data.totalMovementCount, 1000);
  assert.equal(res1000.data.hasMoreMovements, false);

  // 1,001 rows -> hasMoreMovements MUST be true and totalMovementCount === 1001
  const db1001 = { ...db1000, stock_movements: makeSeededMovementRows(1001, "ws-1") };
  const res1001 = await inventoryApi.fetchWorkspaceInventory("ws-1", createMockPostgrestClient(db1001));
  assert.equal(res1001.ok, true);
  assert.equal(res1001.data.movements.length, 1000);
  assert.equal(res1001.data.totalMovementCount, 1001);
  assert.equal(res1001.data.hasMoreMovements, true);

  // 1,500 rows -> hasMoreMovements MUST be true and totalMovementCount === 1500
  const db1500 = { ...db1000, stock_movements: makeSeededMovementRows(1500, "ws-1") };
  const res1500 = await inventoryApi.fetchWorkspaceInventory("ws-1", createMockPostgrestClient(db1500));
  assert.equal(res1500.ok, true);
  assert.equal(res1500.data.movements.length, 1000);
  assert.equal(res1500.data.totalMovementCount, 1500);
  assert.equal(res1500.data.hasMoreMovements, true);
});

test("5. fetchAllWorkspaceMovements uses safe <=500 batch size under PostgREST max_rows=1000 and aborts on batch failure", async () => {
  const db = {
    categories: [],
    products: [],
    stock_movements: makeSeededMovementRows(1250, "ws-1"),
  };
  const okClient = createMockPostgrestClient(db, { maxRows: 1000 });
  const okRes = await inventoryApi.fetchAllWorkspaceMovements("ws-1", {}, okClient);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.data.length, 1250);
  assert.equal(new Set(okRes.data.map((m) => m.id)).size, 1250);
  // Every page request stayed strictly <= 501 (500 + 1 lookahead)
  assert.ok(okClient.queryLog.every((q) => q.limitCount <= 501));

  // Inject failure on 2nd batch call -> must return error instead of partial 500 records
  const failingClient = createMockPostgrestClient(db, {
    failOnCall: (_table, callIndex) => callIndex === 1,
  });
  const failRes = await inventoryApi.fetchAllWorkspaceMovements("ws-1", {}, failingClient);
  assert.equal(failRes.ok, false);
  assert.match(failRes.error, /Simulated network timeout/);
});

test("6. resolveQueryDateBounds leaves 'all' unbounded and computes half-open calendar-day bounds", () => {
  const allBounds = analytics.resolveQueryDateBounds({ preset: "all" }, {
    now: new Date("2026-12-08T15:00:00Z"),
    timeZone: "America/New_York",
  });
  assert.equal(allBounds.startIso, undefined);
  assert.equal(allBounds.endExclusiveIso, undefined);
  assert.equal(allBounds.isIncompleteCustomRange, false);

  const customBounds = analytics.resolveQueryDateBounds(
    { preset: "custom", startDate: "2026-12-01", endDate: "2026-12-08" },
    { timeZone: "America/New_York" },
  );
  // Start of Dec 1 in NY (UTC-5) = 05:00Z; exclusive end of Dec 8 = start of Dec 9 in NY = 05:00Z
  assert.equal(customBounds.startIso, "2026-12-01T05:00:00.000Z");
  assert.equal(customBounds.endExclusiveIso, "2026-12-09T05:00:00.000Z");
  assert.equal(customBounds.isIncompleteCustomRange, false);

  const incomplete = analytics.resolveQueryDateBounds({ preset: "custom", startDate: "2026-12-01" });
  assert.equal(incomplete.isIncompleteCustomRange, true);
  assert.equal(incomplete.startIso, undefined);
  assert.equal(incomplete.endExclusiveIso, undefined);
});

test("7. Server-side date & type filters apply accurately across consecutive cursor pages", async () => {
  const db = {
    categories: [],
    products: [],
    stock_movements: [
      ...makeSeededMovementRows(120, "ws-1"),
      // Older historical incoming movement inside custom window
      {
        id: "mov-start-midnight",
        workspace_id: "ws-1",
        product_id: "prod-1",
        type: "incoming",
        quantity: 11,
        previous_stock: 0,
        updated_stock: 11,
        occurred_at: "2026-10-15T00:00:00.000000Z",
        notes: "Exact start midnight UTC",
      },
      {
        id: "mov-late-evening",
        workspace_id: "ws-1",
        product_id: "prod-1",
        type: "incoming",
        quantity: 99,
        previous_stock: 10,
        updated_stock: 109,
        occurred_at: "2026-10-15T23:59:59.999999Z",
        notes: "Late evening UTC",
      },
      {
        id: "mov-next-day",
        workspace_id: "ws-1",
        product_id: "prod-1",
        type: "incoming",
        quantity: 77,
        previous_stock: 10,
        updated_stock: 87,
        occurred_at: "2026-10-16T00:00:00.000000Z",
        notes: "Next day UTC",
      },
    ],
  };

  const bounds = analytics.resolveQueryDateBounds(
    { preset: "custom", startDate: "2026-10-15", endDate: "2026-10-15" },
    { timeZone: "UTC" },
  );
  const client = createMockPostgrestClient(db);
  const res = await inventoryApi.fetchWorkspaceMovementsPage(
    "ws-1",
    {
      pageSize: 50,
      type: "incoming",
      productId: "prod-1",
      startDate: bounds.startIso,
      endDateExclusive: bounds.endExclusiveIso,
    },
    client,
  );
  assert.equal(res.ok, true);
  assert.deepEqual(
    res.data.movements.map((m) => m.id),
    ["mov-late-evening", "mov-start-midnight"],
  );
});

test("8. buildWorkspaceMovementsCsvExport fetches unbounded full history in Cloud Mode and aborts on failure", async () => {
  const recentWindow = [
    {
      id: "mov-recent",
      workspaceId: "ws-1",
      productId: "prod-1",
      type: "incoming",
      quantity: 5,
      previousStock: 0,
      updatedStock: 5,
      date: "2026-12-08T10:00:00Z",
      notes: "Recent",
    },
  ];
  const fullHistory = Array.from({ length: 1200 }, (_, i) => ({
    id: `mov-all-${i}`,
    workspaceId: "ws-1",
    productId: "prod-1",
    type: "incoming",
    quantity: 2,
    previousStock: i * 2,
    updatedStock: (i + 1) * 2,
    date: "2025-01-15T10:00:00Z",
    notes: `Historical ${i}`,
  }));

  const store = {
    settings: { businessName: "North Dock", currency: "USD", userName: "Owner" },
    categories: [{ id: "cat-1", workspaceId: "ws-1", name: "Core" }],
    products: [
      {
        id: "prod-1",
        workspaceId: "ws-1",
        name: "Widget",
        sku: "W-1",
        categoryId: "cat-1",
        unitCost: 5,
        sellingPrice: 10,
        quantity: 2400,
        reorderLevel: 5,
      },
    ],
    movements: recentWindow,
  };

  let capturedOptions = null;
  const exportOk = await inventoryExport.buildWorkspaceMovementsCsvExport({
    data: store,
    range: { preset: "all" },
    workspaceId: "ws-1",
    isCloudMode: true,
    fetchAllMovements: async (opts) => {
      capturedOptions = opts;
      return { ok: true, data: fullHistory };
    },
  });

  assert.equal(capturedOptions.startDate, undefined);
  assert.equal(capturedOptions.endDateExclusive, undefined);
  assert.equal(exportOk.ok, true);
  assert.equal(exportOk.data.content.split("\n").length, 1201);

  // When fetch fails, export MUST abort rather than exporting only recentWindow
  const exportFail = await inventoryExport.buildWorkspaceMovementsCsvExport({
    data: store,
    range: { preset: "all" },
    workspaceId: "ws-1",
    isCloudMode: true,
    fetchAllMovements: async () => ({ ok: false, error: "Batch 3 failed" }),
  });
  assert.equal(exportFail.ok, false);
  assert.match(exportFail.error, /Batch 3 failed/);

  // Local Demo export does not invoke fetchAllMovements
  let calledFetchInDemo = false;
  const demoExport = await inventoryExport.buildWorkspaceMovementsCsvExport({
    data: store,
    range: { preset: "all" },
    isCloudMode: false,
    fetchAllMovements: async () => {
      calledFetchInDemo = true;
      return { ok: true, data: [] };
    },
  });
  assert.equal(calledFetchInDemo, false);
  assert.equal(demoExport.ok, true);
  assert.equal(demoExport.data.content.split("\n").length, 2);
});

test("9. CSV formula injection neutralization protects dangerous strings without altering numeric adjustment deltas", () => {
  const store = {
    settings: { businessName: "@EvilCorp", currency: "USD" },
    categories: [{ id: "cat-1", name: "+DangerCat" }],
    products: [
      {
        id: "prod-1",
        name: "=cmd|' /C calc'!A0",
        sku: "-SKU-01",
        categoryId: "cat-1",
        unitCost: 10,
        sellingPrice: 20,
        quantity: 5,
        reorderLevel: 2,
        updatedAt: "2026-12-01T00:00:00Z",
      },
    ],
    movements: [
      {
        id: "m-1",
        productId: "prod-1",
        type: "adjustment",
        quantity: -2,
        previousStock: 7,
        updatedStock: 5,
        date: "2026-12-01T12:00:00Z",
        notes: "\t=HYPERLINK(\"http://bad.example\")",
      },
      {
        id: "m-2",
        productId: "prod-1",
        type: "incoming",
        quantity: 4,
        previousStock: 1,
        updatedStock: 5,
        date: "2026-12-01T12:00:00Z",
        notes: "  +SUM(A1:A2)",
      },
    ],
  };

  const movCsv = inventoryExport.buildMovementsCsvExport(store, { range: { preset: "all" } });
  const lines = movCsv.content.split("\n");
  assert.equal(lines.length, 3);
  // Product name, SKU, category, notes, business name neutralized; numeric -2 preserved
  assert.match(lines[1], /"'=cmd\|' \/C calc'!A0"/);
  assert.match(lines[1], /"'-SKU-01"/);
  assert.match(lines[1], /"'\+DangerCat"/);
  assert.match(lines[1], /,"-2",/);
  assert.match(lines[1], /"'\t=HYPERLINK/);
  assert.match(lines[1], /"'@EvilCorp"/);
  assert.match(lines[2], /"'  \+SUM\(A1:A2\)"/);
});

test("10. MovementsPage and ReportsPage render cleanly and enforce architectural contracts", () => {
  const demoMovements = [];
  for (let i = 0; i < 40; i++) {
    demoMovements.push({
      id: `demo-${i}`,
      productId: "prod-1",
      type: i % 2 === 0 ? "incoming" : "outgoing",
      quantity: 3,
      previousStock: 10,
      updatedStock: i % 2 === 0 ? 13 : 7,
      date: i < 20 ? "2026-12-08T10:00:00Z" : "2024-01-15T10:00:00Z",
      notes: `Demo row ${i}`,
    });
  }
  const demoStore = {
    settings: { businessName: "Demo Shop", currency: "USD", userName: "Demo User" },
    categories: [{ id: "cat-1", name: "General" }],
    products: [
      {
        id: "prod-1",
        name: "Widget",
        sku: "WID-01",
        categoryId: "cat-1",
        unitCost: 10,
        sellingPrice: 20,
        quantity: 100,
        reorderLevel: 10,
      },
    ],
    movements: demoMovements,
  };

  // MovementsPage renders Local Demo without Supabase
  const movementsHtml = renderToStaticMarkup(
    React.createElement(movementsPageModule.MovementsPage, {
      data: demoStore,
      isCloudMode: false,
    }),
  );
  assert.match(movementsHtml, /40 movements/);
  assert.match(movementsHtml, /Showing 1–15 of 40/);

  // Cloud MovementsPage initial render displays loading state & exact totalMovementCount when provided
  const cloudMovementsHtml = renderToStaticMarkup(
    React.createElement(movementsPageModule.MovementsPage, {
      data: { ...demoStore, movements: [] },
      workspaceId: "ws-1",
      isCloudMode: true,
      totalMovementCount: 15230,
      fetchMovementsPage: async () => ({
        ok: true,
        data: { movements: [], nextCursor: null, hasMore: false },
      }),
    }),
  );
  assert.match(cloudMovementsHtml, /Loading movements/);

  // ReportsPage renders Local Demo charts & tables
  const reportsHtml = renderToStaticMarkup(
    React.createElement(reportsPageModule.ReportsPage, {
      data: demoStore,
      notify: () => {},
      isCloudMode: false,
    }),
  );
  assert.match(reportsHtml, /Movement analytics/);
  assert.match(reportsHtml, /Most frequently moved products/);

  // Verify architectural wiring & stale-request/error-abort contracts in source files:
  const movementsSrc = readRepoFile("src/features/movements/MovementsPage.tsx");
  assert.doesNotMatch(movementsSrc, /fetchAllMovements/);
  assert.match(movementsSrc, /fetchWorkspaceMovementsPage|fetchMovementsPage/);
  assert.match(movementsSrc, /loadingMoreRef/);
  assert.match(movementsSrc, /requestSeqRef\.current !== reqSeq/);
  assert.doesNotMatch(movementsSrc, /type === "all" && productId === "all" && range === "all" && .*Load more/);

  const reportsSrc = readRepoFile("src/features/reports/ReportsPage.tsx");
  assert.match(reportsSrc, /movements=\{effectiveMovements\}/);
  assert.doesNotMatch(reportsSrc, /<MovementActivityChart[\s\S]*movements=\{data\.movements\}/);
  assert.match(reportsSrc, /workspaceId=\{workspaceId\}/);
  assert.match(reportsSrc, /resolveQueryDateBounds/);
  assert.match(reportsSrc, /reportFetchSeqRef\.current !== reqSeq/);

  const exportMenuSrc = readRepoFile("src/components/ui/ExportMenu.tsx");
  assert.match(exportMenuSrc, /buildWorkspaceMovementsCsvExport/);
  assert.match(exportMenuSrc, /if \(!result\.ok\) \{\s*notify\(result\.error, "error"\);\s*return;/);

  const cloudHookSrc = readRepoFile("src/hooks/useCloudInventory.ts");
  assert.match(cloudHookSrc, /fetchSeqRef\.current === reqSeq &&\s*activeWorkspaceIdRef\.current === targetWorkspaceId/);
});

test("11. Local Demo mutations remain independent of Supabase", () => {
  const store = {
    settings: { businessName: "Demo Shop", currency: "USD", userName: "Demo User" },
    categories: [{ id: "cat-1", name: "General" }],
    products: [],
    movements: [],
  };

  const updated = workspaceMutations.createProduct(store, {
    name: "Widget",
    sku: "WID-01",
    categoryId: "cat-1",
    unitCost: 10,
    sellingPrice: 20,
    quantity: 100,
    reorderLevel: 10,
  });

  assert.equal(updated.products.length, 1);
  assert.equal(updated.products[0].quantity, 100);
  assert.equal(updated.movements.length, 1);
  assert.equal(updated.movements[0].type, "incoming");
  assert.equal(updated.movements[0].quantity, 100);
});

test("12. JSON workspace backup fetches complete multi-batch history in Cloud Mode, enforces isolation, aborts on failure, and preserves Local Demo", async () => {
  const ws1Rows = makeSeededMovementRows(1250, "ws-1");
  const ws2Rows = makeSeededMovementRows(40, "ws-2").map((row) => ({
    ...row,
    id: `ws2-${row.id}`,
  }));
  const db = {
    categories: [],
    products: [],
    stock_movements: [...ws1Rows, ...ws2Rows],
  };

  const store = {
    settings: {
      businessName: "North Dock",
      businessInfo: "Main Warehouse",
      currency: "GBP",
      userName: "Owner",
      userEmail: "owner@example.com",
      lowStockAlerts: true,
      weeklyDigest: false,
    },
    categories: [{ id: "cat-1", workspaceId: "ws-1", name: "Core", description: "Core items" }],
    products: [
      {
        id: "prod-1",
        workspaceId: "ws-1",
        categoryId: "cat-1",
        name: "Widget",
        sku: "W-1",
        description: "Primary widget",
        unitCost: 5,
        sellingPrice: 10,
        quantity: 20,
        reorderLevel: 5,
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
      },
    ],
    // Recent initial window only contains 10 movements
    movements: ws1Rows.slice(0, 10).map((r) => ({
      id: r.id,
      workspaceId: r.workspace_id,
      productId: r.product_id,
      type: r.type,
      quantity: r.quantity,
      previousStock: r.previous_stock,
      updatedStock: r.updated_stock,
      date: r.occurred_at,
      notes: r.notes,
    })),
  };

  // 1) Multi-batch Cloud JSON backup (>1,000 movements) with strict workspace isolation
  const okClient = createMockPostgrestClient(db, { maxRows: 1000 });
  let capturedWorkspaceId = null;
  const cloudBackupRes = await workspaceBackup.buildCompleteWorkspaceBackup({
    data: store,
    workspaceId: "ws-1",
    isCloudMode: true,
    fetchAllMovements: async (id) => {
      capturedWorkspaceId = id;
      return inventoryApi.fetchAllWorkspaceMovements(id, {}, okClient);
    },
    now: new Date("2026-12-08T13:30:00Z"),
  });

  assert.equal(capturedWorkspaceId, "ws-1");
  assert.equal(cloudBackupRes.ok, true);
  assert.ok(okClient.queryLog.length >= 3); // 1250 records across 500-row batches
  const parsedBackup = JSON.parse(cloudBackupRes.data.content);
  assert.equal(parsedBackup.app, "stockroom");
  assert.equal(parsedBackup.version, 1);
  assert.equal(parsedBackup.exportedAt, "2026-12-08T13:30:00.000Z");
  assert.equal(parsedBackup.data.categories.length, 1);
  assert.equal(parsedBackup.data.products.length, 1);
  assert.equal(parsedBackup.data.settings.businessName, "North Dock");
  assert.equal(parsedBackup.data.movements.length, 1250);
  assert.ok(parsedBackup.data.movements.every((m) => m.workspaceId === "ws-1"));

  // 2) Failed batch aborts completely — no partial backup data returned
  const failClient = createMockPostgrestClient(db, {
    failOnCall: (_table, callIndex) => callIndex === 1,
  });
  const failedBackupRes = await workspaceBackup.buildCompleteWorkspaceBackup({
    data: store,
    workspaceId: "ws-1",
    isCloudMode: true,
    fetchAllMovements: (id) => inventoryApi.fetchAllWorkspaceMovements(id, {}, failClient),
  });
  assert.equal(failedBackupRes.ok, false);
  assert.match(failedBackupRes.error, /Simulated network timeout/);
  assert.equal("data" in failedBackupRes, false);

  // 3) Local Demo JSON backup does not invoke Cloud fetch and exports local store.movements unchanged
  let cloudFetchInvoked = false;
  const demoBackupRes = await workspaceBackup.buildCompleteWorkspaceBackup({
    data: store,
    isCloudMode: false,
    fetchAllMovements: async () => {
      cloudFetchInvoked = true;
      return { ok: true, data: [] };
    },
    now: new Date("2026-12-08T13:30:00Z"),
  });
  assert.equal(cloudFetchInvoked, false);
  assert.equal(demoBackupRes.ok, true);
  const parsedDemo = JSON.parse(demoBackupRes.data.content);
  assert.equal(parsedDemo.data.movements.length, 10);

  // 4) SettingsPage displays totalMovementCount in Cloud Mode and enforces backup locking/abort contract
  const settingsHtml = renderToStaticMarkup(
    React.createElement(settingsPageModule.SettingsPage, {
      data: store,
      workspaceId: "ws-1",
      totalMovementCount: 1250,
      isCloudMode: true,
      canViewWorkspaceSettings: true,
      canEditWorkspaceSettings: true,
      onSave: async () => true,
      onImportData: () => {},
      onResetWorkspace: () => {},
      notify: () => {},
    }),
  );
  assert.match(settingsHtml, /1,250<\/strong>\s*stock movements/);

  const settingsSrc = readRepoFile("src/features/settings/SettingsPage.tsx");
  assert.match(settingsSrc, /fetchAllWorkspaceMovements/);
  assert.match(settingsSrc, /buildCompleteWorkspaceBackup/);
  assert.match(settingsSrc, /exportingBackupRef\.current/);
  assert.match(settingsSrc, /if \(!result\.ok\) \{\s*setBackupError\(result\.error\);\s*notify\(result\.error, "error"\);\s*return;/);
});

