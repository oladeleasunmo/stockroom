import type { StoreData } from "./inventory";

export type WorkspaceBackup = {
  app: "stockroom";
  version: 1;
  exportedAt: string;
  data: StoreData;
};

export type ImportMode = "replace" | "merge";

export type ImportMergeStats = {
  newCategories: number;
  existingCategories: number;
  newProducts: number;
  existingProducts: number;
  newMovements: number;
  skippedMovements: number;
};

export type ImportPreviewSummary = {
  products: number;
  categories: number;
  movements: number;
  businessName: string;
  exportedAt: string | null;
  mergeStats: ImportMergeStats;
};

export type BackupParseResult =
  | { ok: true; backup: WorkspaceBackup }
  | { ok: false; error: string };
