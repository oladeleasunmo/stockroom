import type { Product } from "./inventory";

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
