import type {
  Category,
  MovementType,
  Product,
  Settings,
  StockMovement,
  StoreData,
} from "../types/inventory";
import type { ProductDraft } from "../types/ui";
import { validateStockAdjustment } from "./validation";

export function createId(prefix: string): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createProduct(
  data: StoreData,
  draft: ProductDraft,
  now = new Date().toISOString(),
): StoreData {
  const productId = createId("prod");
  const initialQty = Math.max(0, Math.floor(draft.quantity || 0));
  const nextProduct: Product = {
    ...draft,
    quantity: initialQty,
    name: draft.name.trim(),
    sku: draft.sku.trim().toUpperCase(),
    id: productId,
    createdAt: now,
    updatedAt: now,
  };

  const nextMovements = [...data.movements];
  if (initialQty > 0) {
    nextMovements.unshift({
      id: createId("mov"),
      productId,
      type: "incoming",
      quantity: initialQty,
      previousStock: 0,
      updatedStock: initialQty,
      date: now,
      notes: "Opening stock upon product creation",
    });
  }

  return {
    ...data,
    products: [nextProduct, ...data.products],
    movements: nextMovements,
  };
}

export function updateProduct(
  data: StoreData,
  productId: string,
  draft: ProductDraft,
  now = new Date().toISOString(),
): StoreData {
  return {
    ...data,
    products: data.products.map((product) =>
      product.id === productId
        ? {
            ...product,
            ...draft,
            name: draft.name.trim(),
            sku: draft.sku.trim().toUpperCase(),
            updatedAt: now,
          }
        : product,
    ),
  };
}

export function deleteProduct(data: StoreData, productId: string): StoreData {
  return {
    ...data,
    products: data.products.filter((product) => product.id !== productId),
    movements: data.movements.filter((movement) => movement.productId !== productId),
  };
}

export function createCategory(
  data: StoreData,
  input: { name: string; description: string },
): StoreData {
  const nextCategory: Category = {
    id: createId("cat"),
    name: input.name.trim(),
    description: input.description.trim(),
  };
  return {
    ...data,
    categories: [...data.categories, nextCategory],
  };
}

export function updateCategory(
  data: StoreData,
  categoryId: string,
  input: { name: string; description: string },
): StoreData {
  return {
    ...data,
    categories: data.categories.map((category) =>
      category.id === categoryId
        ? {
            ...category,
            name: input.name.trim(),
            description: input.description.trim(),
          }
        : category,
    ),
  };
}

export function deleteCategory(
  data: StoreData,
  categoryId: string,
): { ok: true; data: StoreData } | { ok: false; assignedCount: number } {
  const assignedCount = data.products.filter((product) => product.categoryId === categoryId).length;
  if (assignedCount > 0) {
    return { ok: false, assignedCount };
  }
  return {
    ok: true,
    data: {
      ...data,
      categories: data.categories.filter((category) => category.id !== categoryId),
    },
  };
}

export type StockAdjustmentInput = {
  productId: string;
  type: MovementType;
  quantity: number;
  notes: string;
  target?: number;
};

export type StockAdjustmentResult =
  | { ok: true; data: StoreData; movement: StockMovement; updatedStock: number }
  | { ok: false; error: string };

export function recordStockAdjustment(
  data: StoreData,
  input: StockAdjustmentInput,
  now = new Date().toISOString(),
): StockAdjustmentResult {
  const targetProduct = data.products.find((product) => product.id === input.productId);
  if (!targetProduct) {
    return { ok: false, error: "Product not found." };
  }

  const effectiveQuantity =
    input.type === "adjustment" && input.target !== undefined ? input.target : input.quantity;
  const validation = validateStockAdjustment(
    input.type,
    effectiveQuantity,
    targetProduct.quantity,
    input.notes,
  );
  if (!validation.ok) {
    return validation;
  }

  const previousStock = targetProduct.quantity;
  const updatedStock = validation.resultingStock;
  const movement: StockMovement = {
    id: createId("mov"),
    productId: targetProduct.id,
    type: input.type,
    quantity: input.type === "adjustment" ? updatedStock - previousStock : effectiveQuantity,
    previousStock,
    updatedStock,
    date: now,
    notes: input.notes.trim(),
  };

  return {
    ok: true,
    movement,
    updatedStock,
    data: {
      ...data,
      products: data.products.map((product) =>
        product.id === targetProduct.id
          ? { ...product, quantity: updatedStock, updatedAt: now }
          : product,
      ),
      movements: [movement, ...data.movements],
    },
  };
}

export function updateWorkspaceSettings(data: StoreData, settings: Settings): StoreData {
  return {
    ...data,
    settings: { ...settings },
  };
}
