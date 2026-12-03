import type { Product } from "../types/inventory";

export const isOutOfStock = (product: Product): boolean => product.quantity === 0;

export const isLowStock = (product: Product): boolean =>
  product.quantity > 0 && product.quantity <= product.reorderLevel;

export const isInStock = (product: Product): boolean => product.quantity > product.reorderLevel;

export const approachingReorderCeiling = (reorderLevel: number): number =>
  reorderLevel > 0 ? reorderLevel + Math.max(2, Math.ceil(reorderLevel * 0.25)) : 0;

export const isApproachingReorder = (product: Product): boolean =>
  product.reorderLevel > 0 &&
  product.quantity > product.reorderLevel &&
  product.quantity <= approachingReorderCeiling(product.reorderLevel);

export type StockStatusLabel = "Out of stock" | "Low stock" | "In stock";

export const stockStatus = (product: Product): StockStatusLabel =>
  isOutOfStock(product) ? "Out of stock" : isLowStock(product) ? "Low stock" : "In stock";

export const statusClass = (status: string): string => status.toLowerCase().replaceAll(" ", "-");
