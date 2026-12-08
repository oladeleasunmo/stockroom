import { initialData } from "../data/initialData";
import type {
  BackupParseResult,
  ImportMergeStats,
  ImportMode,
  ImportPreviewSummary,
  WorkspaceBackup,
} from "../types/backup";
import type { Category, Product, Settings, StockMovement, StoreData } from "../types/inventory";

export type {
  BackupParseResult,
  ImportMergeStats,
  ImportMode,
  ImportPreviewSummary,
  WorkspaceBackup,
} from "../types/backup";

export const BACKUP_APP_ID = "stockroom";
export const BACKUP_VERSION = 1;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  return !Number.isNaN(new Date(value).getTime());
}

export function isValidCategory(value: unknown): value is Category {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.trim().length > 0 &&
    typeof value.name === "string" &&
    value.name.trim().length > 0 &&
    typeof value.description === "string"
  );
}

export function isValidProduct(value: unknown): value is Product {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.trim().length > 0 &&
    typeof value.name === "string" &&
    value.name.trim().length > 0 &&
    typeof value.sku === "string" &&
    value.sku.trim().length > 0 &&
    typeof value.categoryId === "string" &&
    typeof value.description === "string" &&
    typeof value.unitCost === "number" &&
    Number.isFinite(value.unitCost) &&
    value.unitCost >= 0 &&
    typeof value.sellingPrice === "number" &&
    Number.isFinite(value.sellingPrice) &&
    value.sellingPrice >= 0 &&
    typeof value.quantity === "number" &&
    Number.isFinite(value.quantity) &&
    value.quantity >= 0 &&
    typeof value.reorderLevel === "number" &&
    Number.isFinite(value.reorderLevel) &&
    value.reorderLevel >= 0 &&
    isValidDateString(value.createdAt) &&
    isValidDateString(value.updatedAt)
  );
}

export function isValidMovement(value: unknown): value is StockMovement {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.trim().length > 0 &&
    typeof value.productId === "string" &&
    value.productId.trim().length > 0 &&
    (value.type === "incoming" || value.type === "outgoing" || value.type === "adjustment") &&
    typeof value.quantity === "number" &&
    Number.isFinite(value.quantity) &&
    typeof value.previousStock === "number" &&
    Number.isFinite(value.previousStock) &&
    value.previousStock >= 0 &&
    typeof value.updatedStock === "number" &&
    Number.isFinite(value.updatedStock) &&
    value.updatedStock >= 0 &&
    isValidDateString(value.date) &&
    typeof value.notes === "string"
  );
}

function isStrictSettings(value: unknown): value is Settings {
  return (
    isRecord(value) &&
    typeof value.businessName === "string" &&
    value.businessName.trim().length > 0 &&
    typeof value.businessInfo === "string" &&
    typeof value.currency === "string" &&
    value.currency.trim().length > 0 &&
    typeof value.userName === "string" &&
    value.userName.trim().length > 0 &&
    typeof value.userEmail === "string" &&
    typeof value.lowStockAlerts === "boolean" &&
    typeof value.weeklyDigest === "boolean"
  );
}

export function sanitizeSettings(raw: unknown): Settings {
  if (!isRecord(raw)) return { ...initialData.settings };
  return {
    businessName:
      typeof raw.businessName === "string" ? raw.businessName : initialData.settings.businessName,
    businessInfo:
      typeof raw.businessInfo === "string" ? raw.businessInfo : initialData.settings.businessInfo,
    currency: typeof raw.currency === "string" ? raw.currency : initialData.settings.currency,
    userName: typeof raw.userName === "string" ? raw.userName : initialData.settings.userName,
    userEmail: typeof raw.userEmail === "string" ? raw.userEmail : initialData.settings.userEmail,
    lowStockAlerts:
      typeof raw.lowStockAlerts === "boolean"
        ? raw.lowStockAlerts
        : initialData.settings.lowStockAlerts,
    weeklyDigest:
      typeof raw.weeklyDigest === "boolean" ? raw.weeklyDigest : initialData.settings.weeklyDigest,
  };
}

export function sanitizeStoreData(raw: unknown): { data: StoreData; fromValidStorage: boolean } {
  if (!isRecord(raw)) {
    return {
      data: {
        categories: [],
        products: [],
        movements: [],
        settings: { ...initialData.settings },
      },
      fromValidStorage: false,
    };
  }
  const hasAnyDomainKey =
    "categories" in raw || "products" in raw || "movements" in raw || "settings" in raw;
  if (!hasAnyDomainKey) {
    return {
      data: {
        categories: [],
        products: [],
        movements: [],
        settings: { ...initialData.settings },
      },
      fromValidStorage: false,
    };
  }
  const categories = Array.isArray(raw.categories) ? raw.categories.filter(isValidCategory) : [];
  const products = Array.isArray(raw.products) ? raw.products.filter(isValidProduct) : [];
  const movements = Array.isArray(raw.movements) ? raw.movements.filter(isValidMovement) : [];
  const settings = sanitizeSettings(raw.settings);
  return {
    data: { categories, products, movements, settings },
    fromValidStorage: true,
  };
}

export function getBackupFilename(now = new Date()): string {
  return `stockroom-backup-${now.toISOString().slice(0, 10)}.json`;
}

export function createWorkspaceBackup(data: StoreData, now = new Date()): WorkspaceBackup {
  return {
    app: BACKUP_APP_ID,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    data: {
      categories: data.categories.map((c) => ({ ...c })),
      products: data.products.map((p) => ({ ...p })),
      movements: data.movements.map((m) => ({ ...m })),
      settings: { ...data.settings },
    },
  };
}

export function serializeWorkspaceBackup(data: StoreData, now = new Date()): string {
  return JSON.stringify(createWorkspaceBackup(data, now), null, 2);
}

export type FetchAllMovementsForBackupFn = (
  workspaceId: string,
) => Promise<{ ok: boolean; data?: StockMovement[]; error?: string }>;

export async function buildCompleteWorkspaceBackup({
  data,
  workspaceId,
  isCloudMode = false,
  fetchAllMovements,
  now = new Date(),
}: {
  data: StoreData;
  workspaceId?: string;
  isCloudMode?: boolean;
  fetchAllMovements?: FetchAllMovementsForBackupFn;
  now?: Date;
}): Promise<
  | { ok: true; data: { content: string; filename: string; backup: WorkspaceBackup } }
  | { ok: false; error: string }
> {
  let targetData = data;

  if (isCloudMode) {
    const trimmedWorkspaceId = workspaceId?.trim() ?? "";
    if (!trimmedWorkspaceId || !fetchAllMovements) {
      return {
        ok: false,
        error: "Unable to export workspace backup because the active workspace is not ready.",
      };
    }

    const res = await fetchAllMovements(trimmedWorkspaceId);
    if (!res.ok || !res.data) {
      return {
        ok: false,
        error: res.error ?? "Unable to load complete movement history for workspace backup.",
      };
    }

    targetData = {
      ...data,
      movements: res.data,
    };
  }

  const backup = createWorkspaceBackup(targetData, now);
  return {
    ok: true,
    data: {
      backup,
      content: JSON.stringify(backup, null, 2),
      filename: getBackupFilename(now),
    },
  };
}

export function assertStoreIntegrity(store: StoreData): void {
  const categoryIds = new Set<string>();
  for (const category of store.categories) {
    if (categoryIds.has(category.id)) {
      throw new Error(`Duplicate category ID detected (${category.id}).`);
    }
    categoryIds.add(category.id);
  }

  const productIds = new Set<string>();
  for (const product of store.products) {
    if (productIds.has(product.id)) {
      throw new Error(`Duplicate product ID detected (${product.id}).`);
    }
    if (product.categoryId !== "" && !categoryIds.has(product.categoryId)) {
      throw new Error(
        `Product "${product.name}" references missing category (${product.categoryId}).`,
      );
    }
    productIds.add(product.id);
  }

  const movementIds = new Set<string>();
  for (const movement of store.movements) {
    if (movementIds.has(movement.id)) {
      throw new Error(`Duplicate movement ID detected (${movement.id}).`);
    }
    if (!productIds.has(movement.productId)) {
      throw new Error(
        `Movement (${movement.id}) references missing product (${movement.productId}).`,
      );
    }
    movementIds.add(movement.id);
  }
}

export function parseAndValidateBackup(rawText: string): BackupParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      error: "The selected file is not valid JSON. Choose a Stockroom backup file.",
    };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: "Invalid backup format: expected a JSON object." };
  }

  if (parsed.app !== BACKUP_APP_ID) {
    return {
      ok: false,
      error:
        "Unrecognized backup file. Select a workspace backup exported from Stockroom Settings.",
    };
  }

  if (typeof parsed.version !== "number" || !Number.isInteger(parsed.version)) {
    return { ok: false, error: "Backup file is missing a valid version number." };
  }

  if (parsed.version !== BACKUP_VERSION) {
    return {
      ok: false,
      error: `Unsupported backup version (v${parsed.version}). Only v${BACKUP_VERSION} backups are supported.`,
    };
  }

  let exportedAt = "";
  if (parsed.exportedAt !== undefined) {
    if (!isValidDateString(parsed.exportedAt)) {
      return { ok: false, error: "Backup file has an invalid export timestamp." };
    }
    exportedAt = parsed.exportedAt;
  }

  if (!isRecord(parsed.data)) {
    return { ok: false, error: "Backup file is missing the workspace data payload." };
  }

  const {
    categories: rawCategories,
    products: rawProducts,
    movements: rawMovements,
    settings: rawSettings,
  } = parsed.data;

  if (
    !Array.isArray(rawCategories) ||
    !Array.isArray(rawProducts) ||
    !Array.isArray(rawMovements)
  ) {
    return {
      ok: false,
      error: "Backup file must include categories, products, and movements arrays.",
    };
  }

  if (!isStrictSettings(rawSettings)) {
    return {
      ok: false,
      error: "Backup file has missing or invalid workspace settings.",
    };
  }

  const categories: Category[] = [];
  for (let i = 0; i < rawCategories.length; i += 1) {
    const item = rawCategories[i];
    if (!isValidCategory(item)) {
      return {
        ok: false,
        error: `Invalid category record at index ${i}. Required fields: id, name, description.`,
      };
    }
    categories.push({ id: item.id, name: item.name.trim(), description: item.description });
  }

  const products: Product[] = [];
  for (let i = 0; i < rawProducts.length; i += 1) {
    const item = rawProducts[i];
    if (!isValidProduct(item)) {
      return {
        ok: false,
        error: `Invalid product record at index ${i}. Check required fields, pricing, and stock numbers.`,
      };
    }
    products.push({
      id: item.id,
      name: item.name.trim(),
      sku: item.sku.trim(),
      categoryId: item.categoryId,
      description: item.description,
      unitCost: item.unitCost,
      sellingPrice: item.sellingPrice,
      quantity: item.quantity,
      reorderLevel: item.reorderLevel,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    });
  }

  const movements: StockMovement[] = [];
  for (let i = 0; i < rawMovements.length; i += 1) {
    const item = rawMovements[i];
    if (!isValidMovement(item)) {
      return {
        ok: false,
        error: `Invalid stock movement record at index ${i}.`,
      };
    }
    movements.push({
      id: item.id,
      productId: item.productId,
      type: item.type,
      quantity: item.quantity,
      previousStock: item.previousStock,
      updatedStock: item.updatedStock,
      date: item.date,
      notes: item.notes,
    });
  }

  const validatedData: StoreData = {
    categories,
    products,
    movements,
    settings: {
      businessName: rawSettings.businessName.trim(),
      businessInfo: rawSettings.businessInfo,
      currency: rawSettings.currency,
      userName: rawSettings.userName.trim(),
      userEmail: rawSettings.userEmail,
      lowStockAlerts: rawSettings.lowStockAlerts,
      weeklyDigest: rawSettings.weeklyDigest,
    },
  };

  try {
    assertStoreIntegrity(validatedData);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Backup failed relationship integrity checks.",
    };
  }

  return {
    ok: true,
    backup: {
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt,
      data: validatedData,
    },
  };
}

function computeMergeResult(
  current: StoreData,
  backup: WorkspaceBackup,
): { merged: StoreData; stats: ImportMergeStats } {
  const mergedCategories: Category[] = current.categories.map((c) => ({ ...c }));
  const categoryIds = new Set(mergedCategories.map((c) => c.id));
  const categoryIdByName = new Map(
    mergedCategories.map((c) => [c.name.trim().toLowerCase(), c.id] as const),
  );
  const categoryRemap = new Map<string, string>();

  let newCategories = 0;
  let existingCategories = 0;

  for (const incomingCat of backup.data.categories) {
    if (categoryIds.has(incomingCat.id)) {
      categoryRemap.set(incomingCat.id, incomingCat.id);
      existingCategories += 1;
      continue;
    }
    const sameNameId = categoryIdByName.get(incomingCat.name.trim().toLowerCase());
    if (sameNameId) {
      categoryRemap.set(incomingCat.id, sameNameId);
      existingCategories += 1;
      continue;
    }
    const copy = { ...incomingCat };
    mergedCategories.push(copy);
    categoryIds.add(copy.id);
    categoryIdByName.set(copy.name.trim().toLowerCase(), copy.id);
    categoryRemap.set(incomingCat.id, copy.id);
    newCategories += 1;
  }

  const mergedProducts: Product[] = current.products.map((p) => ({ ...p }));
  const productIds = new Set(mergedProducts.map((p) => p.id));
  const productIdBySku = new Map(
    mergedProducts.map((p) => [p.sku.trim().toLowerCase(), p.id] as const),
  );
  const productRemap = new Map<string, string>();

  let newProducts = 0;
  let existingProducts = 0;

  for (const incomingProd of backup.data.products) {
    if (productIds.has(incomingProd.id)) {
      productRemap.set(incomingProd.id, incomingProd.id);
      existingProducts += 1;
      continue;
    }
    const sameSkuId = productIdBySku.get(incomingProd.sku.trim().toLowerCase());
    if (sameSkuId) {
      productRemap.set(incomingProd.id, sameSkuId);
      existingProducts += 1;
      continue;
    }
    const resolvedCategoryId =
      incomingProd.categoryId === "" ? "" : (categoryRemap.get(incomingProd.categoryId) ?? "");
    if (incomingProd.categoryId !== "" && !resolvedCategoryId) {
      throw new Error(
        `Cannot merge product "${incomingProd.name}": missing mapped category (${incomingProd.categoryId}).`,
      );
    }
    const copy: Product = {
      ...incomingProd,
      categoryId: resolvedCategoryId,
    };
    mergedProducts.push(copy);
    productIds.add(copy.id);
    productIdBySku.set(copy.sku.trim().toLowerCase(), copy.id);
    productRemap.set(incomingProd.id, copy.id);
    newProducts += 1;
  }

  const mergedMovements: StockMovement[] = current.movements.map((m) => ({ ...m }));
  const movementIds = new Set(mergedMovements.map((m) => m.id));

  let newMovements = 0;
  let skippedMovements = 0;

  for (const incomingMov of backup.data.movements) {
    if (movementIds.has(incomingMov.id)) {
      skippedMovements += 1;
      continue;
    }
    const targetProductId = productRemap.get(incomingMov.productId);
    if (!targetProductId) {
      throw new Error(
        `Cannot merge movement (${incomingMov.id}): target product (${incomingMov.productId}) not found.`,
      );
    }
    const copy: StockMovement = {
      ...incomingMov,
      productId: targetProductId,
    };
    mergedMovements.push(copy);
    movementIds.add(copy.id);
    newMovements += 1;
  }

  mergedMovements.sort((a, b) => +new Date(b.date) - +new Date(a.date));

  const merged: StoreData = {
    categories: mergedCategories,
    products: mergedProducts,
    movements: mergedMovements,
    settings: { ...current.settings },
  };

  assertStoreIntegrity(merged);

  return {
    merged,
    stats: {
      newCategories,
      existingCategories,
      newProducts,
      existingProducts,
      newMovements,
      skippedMovements,
    },
  };
}

export function buildImportPreview(
  current: StoreData,
  backup: WorkspaceBackup,
): ImportPreviewSummary {
  const { stats } = computeMergeResult(current, backup);
  return {
    products: backup.data.products.length,
    categories: backup.data.categories.length,
    movements: backup.data.movements.length,
    businessName: backup.data.settings.businessName,
    exportedAt: backup.exportedAt || null,
    mergeStats: stats,
  };
}

export function applyWorkspaceImport(
  current: StoreData,
  backup: WorkspaceBackup,
  mode: ImportMode,
): StoreData {
  if (mode === "replace") {
    const replaced: StoreData = {
      categories: backup.data.categories.map((c) => ({ ...c })),
      products: backup.data.products.map((p) => ({ ...p })),
      movements: [...backup.data.movements]
        .map((m) => ({ ...m }))
        .sort((a, b) => +new Date(b.date) - +new Date(a.date)),
      settings: { ...backup.data.settings },
    };
    assertStoreIntegrity(replaced);
    return replaced;
  }

  return computeMergeResult(current, backup).merged;
}
