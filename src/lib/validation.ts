import type { Category, MovementType, Product, Settings } from "../types/inventory";
import type { ProductDraft } from "../types/ui";

export interface ValidateProductDraftOptions {
  requireCategory?: boolean;
  allowUncategorized?: boolean;
}

export function validateProductDraft(
  draft: ProductDraft,
  products: Product[],
  categories: Category[],
  editingProductId?: string,
  options: ValidateProductDraftOptions = {},
): Record<string, string> {
  const { requireCategory = false, allowUncategorized = true } = options;
  const errors: Record<string, string> = {};
  const normalizedSku = draft.sku.trim().toLowerCase();

  if (!draft.name.trim()) {
    errors.name = "Enter a product name.";
  }

  if (!draft.sku.trim()) {
    errors.sku = "Enter a SKU.";
  } else if (
    products.some(
      (item) => item.sku.trim().toLowerCase() === normalizedSku && item.id !== editingProductId,
    )
  ) {
    errors.sku = "This SKU is already in use.";
  }

  const trimmedCategoryId = draft.categoryId.trim();
  const hasMatchingCategory = trimmedCategoryId
    ? categories.some((category) => category.id === trimmedCategoryId)
    : false;

  if (trimmedCategoryId && !hasMatchingCategory) {
    errors.categoryId = "Select a valid category.";
  } else if (categories.length > 0 && !trimmedCategoryId) {
    errors.categoryId = "Select a category.";
  } else if (categories.length === 0 && requireCategory && !allowUncategorized) {
    errors.categoryId = "No permitted categories are assigned to your account.";
  }

  if (draft.unitCost < 0 || draft.sellingPrice < 0) {
    errors.pricing = "Prices cannot be negative.";
  }

  if (draft.quantity < 0 || draft.reorderLevel < 0) {
    errors.stock = "Stock values cannot be negative.";
  }

  return errors;
}

export function validateCategoryInput(
  name: string,
  categories: Category[],
  editingCategoryId: string | null,
): string {
  const trimmed = name.trim();
  if (!trimmed) return "Enter a category name.";
  const normalized = trimmed.toLowerCase();
  if (
    categories.some(
      (category) =>
        category.name.trim().toLowerCase() === normalized && category.id !== editingCategoryId,
    )
  ) {
    return "A category with this name already exists.";
  }
  return "";
}

export function calculateResultingStock(
  type: MovementType,
  currentQuantity: number,
  quantity: number,
): number {
  if (type === "incoming") return currentQuantity + quantity;
  if (type === "outgoing") return currentQuantity - quantity;
  return quantity;
}

export function validateStockAdjustment(
  type: MovementType,
  quantity: number,
  currentQuantity: number,
  notes: string,
): { ok: true; resultingStock: number } | { ok: false; error: string } {
  if (!notes.trim()) {
    return { ok: false, error: "Add a short note for the movement history." };
  }
  if (!Number.isFinite(quantity) || quantity < 0 || (type !== "adjustment" && quantity < 1)) {
    return { ok: false, error: "Enter a valid quantity." };
  }
  const resultingStock = calculateResultingStock(type, currentQuantity, quantity);
  if (resultingStock < 0) {
    return {
      ok: false,
      error: `Only ${currentQuantity} units are available. Outgoing stock cannot be negative.`,
    };
  }
  return { ok: true, resultingStock };
}

export function validateSettings(settings: Settings): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!settings.businessName.trim()) {
    errors.businessName = "Enter a workspace name.";
  }
  if (!settings.userName.trim()) {
    errors.userName = "Enter your full name.";
  }
  if (settings.userEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.userEmail.trim())) {
    errors.userEmail = "Enter a valid email address.";
  }
  return errors;
}
