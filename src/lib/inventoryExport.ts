import type { StoreData } from "../types/inventory";
import type { ExportFormat } from "../types/ui";
import { dateTime, getCategoryName, money } from "./format";
import { stockStatus } from "./stock";

export type BuiltExportFile = {
  content: string;
  mimeType: string;
  filename: string;
};

export function buildInventoryExport(
  data: StoreData,
  format: ExportFormat,
  now = new Date(),
): BuiltExportFile {
  const rows = data.products.map((p) => ({
    id: p.id,
    product: p.name,
    sku: p.sku,
    category: getCategoryName(data.categories, p.categoryId, ""),
    unitCost: p.unitCost,
    sellingPrice: p.sellingPrice,
    available: p.quantity,
    reorderLevel: p.reorderLevel,
    stockValue: Number((p.unitCost * p.quantity).toFixed(2)),
    status: stockStatus(p),
    updatedAt: p.updatedAt,
  }));

  if (format === "csv") {
    const csvRows = [
      ["Product", "SKU", "Category", "Unit cost", "Available", "Stock value", "Status"],
      ...rows.map((r) => [
        r.product,
        r.sku,
        r.category,
        r.unitCost,
        r.available,
        r.stockValue.toFixed(2),
        r.status,
      ]),
    ];
    return {
      content: csvRows
        .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","))
        .join("\n"),
      mimeType: "text/csv;charset=utf-8",
      filename: "stockroom-inventory-report.csv",
    };
  }

  if (format === "json") {
    const totalUnits = data.products.reduce((sum, p) => sum + p.quantity, 0);
    const totalValue = Number(
      data.products.reduce((sum, p) => sum + p.unitCost * p.quantity, 0).toFixed(2),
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
  const totalUnits = data.products.reduce((sum, p) => sum + p.quantity, 0);
  const totalValue = data.products.reduce((sum, p) => sum + p.unitCost * p.quantity, 0);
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
