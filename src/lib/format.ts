import type { Category, Product } from "../types/inventory";

export function money(value: number, currency = "GBP"): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(value);
}

export function optionalMoney(value: number | null | undefined, currency = "GBP"): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return money(value, currency);
}

export function count(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return Math.round(value).toLocaleString();
}

export function date(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Invalid date";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

export function dateTime(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Invalid date";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

export function shortDayMonth(parsed: Date): string {
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short" }).format(parsed);
}

export function monogram(label: string): string {
  return label.trim().slice(0, 2).toUpperCase() || "PR";
}

export function initials(label: string, fallback: string): string {
  return (
    label
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || fallback
  );
}

export function getCategoryName(
  categories: Category[],
  categoryId: string,
  fallback = "Uncategorized",
): string {
  return categories.find((c) => c.id === categoryId)?.name ?? fallback;
}

export function getProductDisplay(
  products: Product[],
  productId: string,
): { name: string; sku: string } {
  const product = products.find((p) => p.id === productId);
  return {
    name: product?.name ?? "Unknown product",
    sku: product?.sku ?? "Missing SKU",
  };
}
