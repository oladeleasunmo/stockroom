import type { Category, Product, StockMovement } from "../types/inventory";
import { shortDayMonth } from "./format";
import { isLowStock, isOutOfStock } from "./stock";

export const CATEGORY_COLORS = [
  "#1b59f8",
  "#39cf98",
  "#f3a73a",
  "#7459d9",
  "#ee6676",
  "#58a6a6",
] as const;

export type MovementActivityBucket = {
  dayKey: string;
  label: string;
  incoming: number;
  outgoing: number;
};

export function calculateInventoryValuation(products: Product[]): number {
  return products.reduce((sum, product) => sum + product.unitCost * product.quantity, 0);
}

export function calculateTotalUnits(products: Product[]): number {
  return products.reduce((sum, product) => sum + product.quantity, 0);
}

export function calculateStockOverview(products: Product[]) {
  const lowStock = products.filter(isLowStock);
  const outOfStock = products.filter(isOutOfStock);
  const availableCount = products.filter((product) => !isOutOfStock(product)).length;
  return {
    totalProducts: products.length,
    availableCount,
    lowStock,
    outOfStock,
    attentionItems: [...outOfStock, ...lowStock],
    totalUnits: calculateTotalUnits(products),
    inventoryValue: calculateInventoryValuation(products),
  };
}

export function calculateCategoryValueDistribution(categories: Category[], products: Product[]) {
  const items = categories
    .map((category) => ({
      ...category,
      value: products
        .filter((p) => p.categoryId === category.id)
        .reduce((sum, p) => sum + p.unitCost * p.quantity, 0),
    }))
    .sort((a, b) => b.value - a.value);
  const maxValue = items.reduce((max, category) => Math.max(max, category.value), 0);
  return { items, maxValue };
}

export function calculateCategoryUnitDistribution(categories: Category[], products: Product[]) {
  const items = categories.map((category) => ({
    ...category,
    units: products
      .filter((p) => p.categoryId === category.id)
      .reduce((sum, p) => sum + p.quantity, 0),
  }));
  const maxUnits = items.reduce((max, category) => Math.max(max, category.units), 0);
  return { items, maxUnits };
}

export function filterMovementsByRange(
  movements: StockMovement[],
  range: string,
  nowMs = Date.now(),
): StockMovement[] {
  if (range === "all") return movements;
  const days = Number(range);
  if (!Number.isFinite(days) || days <= 0) return movements;
  const cutoff = nowMs - days * 86400000;
  return movements.filter((movement) => +new Date(movement.date) > cutoff);
}

export function buildMovementActivityBuckets(movements: StockMovement[], maxDays = 7) {
  const byDay = new Map<string, MovementActivityBucket>();
  const sorted = [...movements].sort((a, b) => +new Date(a.date) - +new Date(b.date));

  for (const movement of sorted) {
    const parsed = new Date(movement.date);
    if (Number.isNaN(parsed.getTime())) continue;
    const dayKey = parsed.toISOString().slice(0, 10);
    const existing = byDay.get(dayKey) ?? {
      dayKey,
      label: shortDayMonth(parsed),
      incoming: 0,
      outgoing: 0,
    };
    if (movement.type === "incoming") existing.incoming += Math.abs(movement.quantity);
    else if (movement.type === "outgoing") existing.outgoing += Math.abs(movement.quantity);
    byDay.set(dayKey, existing);
  }

  const buckets = Array.from(byDay.values()).slice(-maxDays);
  const recentIncoming = buckets.reduce((sum, bucket) => sum + bucket.incoming, 0);
  const recentOutgoing = buckets.reduce((sum, bucket) => sum + bucket.outgoing, 0);
  const recentVolume = recentIncoming + recentOutgoing;
  const maxBucketUnits = buckets.reduce(
    (max, bucket) => Math.max(max, bucket.incoming, bucket.outgoing),
    0,
  );

  return {
    buckets,
    recentIncoming,
    recentOutgoing,
    recentVolume,
    maxBucketUnits,
  };
}

export function calculateMovementSummary(movements: StockMovement[]) {
  const incomingMovements = movements.filter((m) => m.type === "incoming");
  const outgoingMovements = movements.filter((m) => m.type === "outgoing");
  const adjustmentMovements = movements.filter((m) => m.type === "adjustment");

  const incoming = incomingMovements.reduce((sum, m) => sum + Math.abs(m.quantity), 0);
  const outgoing = outgoingMovements.reduce((sum, m) => sum + Math.abs(m.quantity), 0);
  const totalMoved = incoming + outgoing;
  const incomingPct = totalMoved > 0 ? (incoming / totalMoved) * 100 : 0;

  return {
    incoming,
    outgoing,
    incomingCount: incomingMovements.length,
    outgoingCount: outgoingMovements.length,
    adjustmentCount: adjustmentMovements.length,
    totalMoved,
    incomingPct,
  };
}
