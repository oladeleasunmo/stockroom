import type { MovementType, Product, Settings } from "./inventory";

export type Page =
  | "overview"
  | "products"
  | "inventory"
  | "categories"
  | "movements"
  | "reports"
  | "settings";

export type ToastTone = "success" | "error";

export type Toast = {
  id: number;
  message: string;
  tone: ToastTone;
};

export type NotifyFn = (message: string, tone?: ToastTone) => void;

export type ExportFormat = "csv" | "txt" | "json";

export type ProductDraft = Omit<Product, "id" | "createdAt" | "updatedAt">;

export interface WorkspaceActions {
  createProduct: (draft: ProductDraft) => Promise<boolean>;
  updateProduct: (productId: string, draft: ProductDraft) => Promise<boolean>;
  deleteProduct: (productId: string) => Promise<boolean>;
  createCategory: (input: { name: string; description: string }) => Promise<boolean>;
  updateCategory: (
    categoryId: string,
    input: { name: string; description: string },
  ) => Promise<boolean>;
  deleteCategory: (categoryId: string) => Promise<boolean>;
  recordStockAdjustment: (input: {
    productId: string;
    type: MovementType;
    quantity: number;
    notes: string;
    target?: number;
  }) => Promise<{ ok: true; updatedStock: number } | { ok: false; error: string }>;
  saveSettings: (settings: Settings) => Promise<boolean>;
}
