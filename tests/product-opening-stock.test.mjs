import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { after, before } from "node:test";
import { createServer } from "vite";

const ROOT = process.cwd();
let viteServer;
let workspaceMutations;

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

before(async () => {
  viteServer = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
  });
  workspaceMutations = await viteServer.ssrLoadModule("/src/lib/workspaceMutations.ts");
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

test("1. Migration 20261206000002_create_product_with_opening_stock.sql implements secure create_product RPC", () => {
  const sql = readRepoFile("supabase/migrations/20261206000002_create_product_with_opening_stock.sql");
  assert.match(sql, /create or replace function public\.create_product/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = ''/i);
  assert.match(sql, /public\.has_workspace_access/);
  assert.match(sql, /public\.can_access_category/);
  assert.match(sql, /public\.get_permission/);
  assert.match(sql, /'viewer'/);
  assert.match(sql, /'incoming'/);
  assert.match(sql, /previous_stock = 0/);
  assert.match(sql, /updated_stock = v_initial_qty/);
  assert.match(sql, /'Opening stock upon product creation'/);
  assert.match(sql, /revoke all on function public\.create_product/i);
  assert.match(sql, /grant execute on function public\.create_product.*to authenticated/i);
  assert.match(sql, /notify pgrst,\s*'reload schema'/);
});

test("2. Local Demo createProduct creates opening stock movement when quantity > 0 and no movement when quantity is 0", () => {
  const initialStore = {
    settings: { businessName: "Test Store", currency: "GBP", userName: "Alex Morgan" },
    categories: [{ id: "cat-1", name: "Tools", description: "Hardware" }],
    products: [],
    movements: [],
  };

  // Zero initial quantity -> no movement
  const storeZero = workspaceMutations.createProduct(initialStore, {
    name: "Hammer",
    sku: "TOOL-01",
    categoryId: "cat-1",
    description: "Claw hammer",
    unitCost: 10,
    sellingPrice: 20,
    quantity: 0,
    reorderLevel: 2,
  });

  assert.equal(storeZero.products.length, 1);
  assert.equal(storeZero.products[0].quantity, 0);
  assert.equal(storeZero.movements.length, 0);

  // Positive initial quantity -> exactly one opening incoming movement
  const storePositive = workspaceMutations.createProduct(initialStore, {
    name: "Drill",
    sku: "TOOL-02",
    categoryId: "cat-1",
    description: "Cordless drill",
    unitCost: 50,
    sellingPrice: 99,
    quantity: 25,
    reorderLevel: 5,
  });

  assert.equal(storePositive.products.length, 1);
  assert.equal(storePositive.products[0].quantity, 25);
  assert.equal(storePositive.movements.length, 1);

  const mov = storePositive.movements[0];
  assert.equal(mov.type, "incoming");
  assert.equal(mov.quantity, 25);
  assert.equal(mov.previousStock, 0);
  assert.equal(mov.updatedStock, 25);
  assert.equal(mov.productId, storePositive.products[0].id);
  assert.equal(mov.notes, "Opening stock upon product creation");
  assert.ok(mov.date);
});
