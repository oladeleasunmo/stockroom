import type { StoreData } from "../types/inventory";
import type { ExportFormat } from "../types/ui";
import {
  calculateCategoryAnalytics,
  filterMovementsByDateRange,
  getActiveProducts,
  getScopedCategories,
  toDateKey,
  type DateRangeFilter,
} from "./analytics";
import { dateTime, getCategoryName, money } from "./format";
import { isApproachingReorder, stockStatus } from "./stock";

export type BuiltExportFile = {
  content: string;
  mimeType: string;
  filename: string;
};

export type ExportDatasetKind = "movements" | "products" | "categories";

export type ProductHealthFilter =
  | "all"
  | "attention"
  | "out-of-stock"
  | "low-stock"
  | "approaching";

export type ExportScopeOptions = {
  now?: Date;
  timeZone?: string;
  workspaceId?: string;
  range?: DateRangeFilter | string;
  healthFilter?: ProductHealthFilter;
};

function escapeCsvCell(cell: unknown): string {
  return `"${String(cell ?? "").replaceAll('"', '""')}"`;
}

function toCsv(rows: unknown[][]): string {
  return rows.map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}

function workspaceSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "workspace";
}

export function buildProductsCsvExport(
  data: StoreData,
  options: ExportScopeOptions = {},
): BuiltExportFile {
  const activeProducts = getActiveProducts(data.products, options.workspaceId);
  const categories = getScopedCategories(data.categories, options.workspaceId);
  const healthFilter = options.healthFilter ?? "all";

  const filteredProducts = activeProducts.filter((product) => {
    if (healthFilter === "out-of-stock") return product.quantity === 0;
    if (healthFilter === "low-stock") {
      return product.quantity > 0 && product.quantity <= product.reorderLevel;
    }
    if (healthFilter === "approaching") return isApproachingReorder(product);
    if (healthFilter === "attention") {
      return (
        product.quantity === 0 ||
        (product.quantity > 0 && product.quantity <= product.reorderLevel) ||
        isApproachingReorder(product)
      );
    }
    return true;
  });

  const csvRows: unknown[][] = [
    [
      "Product",
      "SKU",
      "Category",
      "Currency",
      "Unit cost",
      "Selling price",
      "Available",
      "Reorder level",
      "Inventory value",
      "Stock status",
      "Reorder health",
      "Updated at",
      "Workspace",
    ],
    ...filteredProducts.map((product) => {
      const value = Number((product.unitCost * product.quantity).toFixed(2));
      const health =
        product.quantity === 0
          ? "Out of stock"
          : product.quantity <= product.reorderLevel
            ? "Low stock"
            : isApproachingReorder(product)
              ? "Approaching reorder"
              : "Healthy";
      return [
        product.name,
        product.sku,
        getCategoryName(categories, product.categoryId),
        data.settings.currency,
        product.unitCost.toFixed(2),
        product.sellingPrice.toFixed(2),
        product.quantity,
        product.reorderLevel,
        value.toFixed(2),
        stockStatus(product),
        health,
        product.updatedAt,
        data.settings.businessName,
      ];
    }),
  ];

  return {
    content: toCsv(csvRows),
    mimeType: "text/csv;charset=utf-8",
    filename: `stockroom-${workspaceSlug(data.settings.businessName)}-products.csv`,
  };
}

export function buildMovementsCsvExport(
  data: StoreData,
  options: ExportScopeOptions = {},
): BuiltExportFile {
  const categories = getScopedCategories(data.categories, options.workspaceId);
  const scopedProducts = options.workspaceId
    ? data.products.filter((p) => !p.workspaceId || p.workspaceId === options.workspaceId)
    : data.products;
  const productsById = new Map(scopedProducts.map((p) => [p.id, p]));

  const filteredMovements = filterMovementsByDateRange(
    data.movements,
    options.range ?? { preset: "all" },
    {
      now: options.now,
      timeZone: options.timeZone,
      workspaceId: options.workspaceId,
    },
  );

  const csvRows: unknown[][] = [
    [
      "Occurred at",
      "Calendar date",
      "Product",
      "SKU",
      "Category",
      "Type",
      "Incoming units",
      "Outgoing units",
      "Adjustment delta",
      "Previous stock",
      "Updated stock",
      "Notes",
      "Workspace",
    ],
    ...filteredMovements.map((movement) => {
      const product = productsById.get(movement.productId);
      const dateKey = toDateKey(movement.date, options.timeZone) ?? "";
      const incomingUnits = movement.type === "incoming" ? Math.abs(movement.quantity) : 0;
      const outgoingUnits = movement.type === "outgoing" ? Math.abs(movement.quantity) : 0;
      const adjustmentDelta = movement.type === "adjustment" ? movement.quantity : 0;
      return [
        movement.date,
        dateKey,
        product?.name ?? "Unknown product",
        product?.sku ?? "Missing SKU",
        product ? getCategoryName(categories, product.categoryId) : "Uncategorized",
        movement.type,
        incomingUnits,
        outgoingUnits,
        adjustmentDelta,
        movement.previousStock,
        movement.updatedStock,
        movement.notes,
        data.settings.businessName,
      ];
    }),
  ];

  return {
    content: toCsv(csvRows),
    mimeType: "text/csv;charset=utf-8",
    filename: `stockroom-${workspaceSlug(data.settings.businessName)}-movements.csv`,
  };
}

export function buildCategoriesCsvExport(
  data: StoreData,
  options: ExportScopeOptions = {},
): BuiltExportFile {
  const analytics = calculateCategoryAnalytics(data.categories, data.products, options.workspaceId);

  const csvRows: unknown[][] = [
    [
      "Category",
      "Description",
      "Product count",
      "Units on hand",
      "Currency",
      "Inventory value",
      "Value share (%)",
      "Low stock products",
      "Out of stock products",
      "Workspace",
    ],
    ...analytics.items.map((category) => [
      category.name,
      category.description,
      category.productCount,
      category.units,
      data.settings.currency,
      category.value.toFixed(2),
      category.shareOfValuePct.toFixed(1),
      category.lowStockCount,
      category.outOfStockCount,
      data.settings.businessName,
    ]),
  ];

  return {
    content: toCsv(csvRows),
    mimeType: "text/csv;charset=utf-8",
    filename: `stockroom-${workspaceSlug(data.settings.businessName)}-categories.csv`,
  };
}

export function buildInventoryExport(
  data: StoreData,
  format: ExportFormat,
  now = new Date(),
  options: ExportScopeOptions = {},
): BuiltExportFile {
  const activeProducts = getActiveProducts(data.products, options.workspaceId);
  const categories = getScopedCategories(data.categories, options.workspaceId);

  if (format === "csv") {
    return buildProductsCsvExport(data, { ...options, now });
  }

  const rows = activeProducts.map((p) => ({
    id: p.id,
    product: p.name,
    sku: p.sku,
    category: getCategoryName(categories, p.categoryId, ""),
    unitCost: p.unitCost,
    sellingPrice: p.sellingPrice,
    available: p.quantity,
    reorderLevel: p.reorderLevel,
    stockValue: Number((p.unitCost * p.quantity).toFixed(2)),
    status: stockStatus(p),
    updatedAt: p.updatedAt,
  }));

  if (format === "json") {
    const totalUnits = activeProducts.reduce((sum, p) => sum + p.quantity, 0);
    const totalValue = Number(
      activeProducts.reduce((sum, p) => sum + p.unitCost * p.quantity, 0).toFixed(2),
    );
    return {
      content: JSON.stringify(
        {
          exportedAt: now.toISOString(),
          workspace: data.settings.businessName,
          currency: data.settings.currency,
          totalProducts: rows.length,
          totalUnits,
          totalValue,
          items: rows,
        },
        null,
        2,
      ),
      mimeType: "application/json;charset=utf-8",
      filename: "stockroom-inventory-report.json",
    };
  }

  const headers = ["Product", "SKU", "Category", "Unit cost", "Available", "Stock value", "Status"];
  const tableRows = rows.map((r) => [
    r.product,
    r.sku,
    r.category,
    money(r.unitCost, data.settings.currency),
    String(r.available),
    money(r.stockValue, data.settings.currency),
    r.status,
  ]);
  const widths = headers.map((h, col) =>
    Math.max(h.length, ...tableRows.map((row) => row[col].length)),
  );
  const formatRow = (cols: string[]) =>
    cols.map((col, idx) => col.padEnd(widths[idx])).join("  |  ");
  const divider = "-".repeat(formatRow(headers).length);
  const totalUnits = activeProducts.reduce((sum, p) => sum + p.quantity, 0);
  const totalValue = activeProducts.reduce((sum, p) => sum + p.unitCost * p.quantity, 0);
  return {
    content: [
      "STOCKROOM — INVENTORY REPORT",
      `Workspace: ${data.settings.businessName}`,
      `Exported: ${dateTime(now.toISOString())}`,
      `Summary: ${rows.length} products · ${totalUnits} units · ${money(totalValue, data.settings.currency)} total value`,
      "",
      divider,
      formatRow(headers),
      divider,
      ...tableRows.map(formatRow),
      divider,
    ].join("\n"),
    mimeType: "text/plain;charset=utf-8",
    filename: "stockroom-inventory-report.txt",
  };
}
