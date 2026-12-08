import type { Category, Product, StockMovement } from "../types/inventory";
import { isApproachingReorder, isLowStock, isOutOfStock } from "./stock";

export const CATEGORY_COLORS = [
  "#1b59f8",
  "#39cf98",
  "#f3a73a",
  "#7459d9",
  "#ee6676",
  "#58a6a6",
] as const;

export type DateRangePreset = "today" | "7" | "30" | "90" | "all" | "custom";

export type DateRangeFilter = {
  preset: DateRangePreset;
  startDate?: string;
  endDate?: string;
};

export type MovementGranularity = "daily" | "weekly" | "monthly";

export type AnalyticsOptions = {
  now?: Date;
  timeZone?: string;
  workspaceId?: string;
};

export type MovementActivityBucket = {
  key: string;
  dayKey: string;
  startKey: string;
  endKey: string;
  label: string;
  rangeLabel: string;
  incoming: number;
  outgoing: number;
  totalVolume: number;
  netChange: number;
  incomingCount: number;
  outgoingCount: number;
  adjustmentCount: number;
  adjustmentNet: number;
  adjustmentGross: number;
  movementCount: number;
};

export type DateRangeWindow = {
  preset: DateRangePreset;
  startKey: string | null;
  endKey: string | null;
  periodLabel: string;
  isIncompleteCustomRange: boolean;
};

export type CategoryAnalyticsRow = {
  id: string;
  name: string;
  description: string;
  productCount: number;
  units: number;
  value: number;
  lowStockCount: number;
  outOfStockCount: number;
  shareOfUnitsPct: number;
  shareOfValuePct: number;
  isUncategorized: boolean;
};

export type TopMovedProductRow = {
  productId: string;
  productName: string;
  sku: string;
  incoming: number;
  outgoing: number;
  totalVolume: number;
  netChange: number;
  adjustmentCount: number;
  adjustmentNet: number;
  movementCount: number;
  isActiveProduct: boolean;
};

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_KEY_PATTERN.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const check = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
}

const dateFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getDatePartsFormatter(timeZone: string): Intl.DateTimeFormat {
  let cached = dateFormatterCache.get(timeZone);
  if (!cached) {
    cached = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dateFormatterCache.set(timeZone, cached);
  }
  return cached;
}

export function toDateKey(value: string | Date, timeZone?: string): string | null {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;

  if (timeZone) {
    const parts = getDatePartsFormatter(timeZone).formatToParts(parsed);
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    if (!year || !month || !day) return null;
    return `${year}-${month}-${day}`;
  }

  const year = String(parsed.getFullYear()).padStart(4, "0");
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateKeyNoonUtc(dateKey: string): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const dt = parseDateKeyNoonUtc(dateKey);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const y = String(dt.getUTCFullYear()).padStart(4, "0");
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getWeekStartKey(dateKey: string): string {
  const dt = parseDateKeyNoonUtc(dateKey);
  const utcDay = dt.getUTCDay(); // 0 = Sunday, 1 = Monday, ...
  const daysSinceMonday = (utcDay + 6) % 7;
  return addDaysToDateKey(dateKey, -daysSinceMonday);
}

export function getMonthKey(dateKey: string): string {
  return dateKey.slice(0, 7);
}

function nextMonthKey(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}`;
}

const shortLabelFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "2-digit",
  month: "short",
});

const fullLabelFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

const shortMonthYearFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  month: "short",
  year: "2-digit",
});

const fullMonthYearFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});

export function formatDateKeyShort(dateKey: string): string {
  return shortLabelFmt.format(parseDateKeyNoonUtc(dateKey));
}

export function formatDateKeyFull(dateKey: string): string {
  return fullLabelFmt.format(parseDateKeyNoonUtc(dateKey));
}

function formatDateRangeLabel(startKey: string, endKey: string): string {
  if (startKey === endKey) return formatDateKeyFull(startKey);
  return `${formatDateKeyShort(startKey)} – ${formatDateKeyFull(endKey)}`;
}

export function getActiveProducts(products: Product[], workspaceId?: string): Product[] {
  return products.filter((product) => {
    if (product.archivedAt) return false;
    if (workspaceId && product.workspaceId && product.workspaceId !== workspaceId) {
      return false;
    }
    return true;
  });
}

export function getScopedCategories(categories: Category[], workspaceId?: string): Category[] {
  if (!workspaceId) return categories;
  return categories.filter(
    (category) => !category.workspaceId || category.workspaceId === workspaceId,
  );
}

export function getScopedMovements(
  movements: StockMovement[],
  workspaceId?: string,
): StockMovement[] {
  const seenIds = new Set<string>();
  const scoped: StockMovement[] = [];
  for (const movement of movements) {
    if (workspaceId && movement.workspaceId && movement.workspaceId !== workspaceId) {
      continue;
    }
    if (seenIds.has(movement.id)) {
      continue;
    }
    seenIds.add(movement.id);
    scoped.push(movement);
  }
  return scoped;
}

function normalizeFilter(filter: DateRangeFilter | string): DateRangeFilter {
  if (typeof filter === "string") {
    if (
      filter === "today" ||
      filter === "7" ||
      filter === "30" ||
      filter === "90" ||
      filter === "all" ||
      filter === "custom"
    ) {
      return { preset: filter };
    }
    return { preset: "all" };
  }
  return filter;
}

export function resolveDateRangeWindow(
  filterInput: DateRangeFilter | string,
  movements: StockMovement[],
  options?: AnalyticsOptions,
): DateRangeWindow {
  const filter = normalizeFilter(filterInput);
  const now = options?.now ?? new Date();
  const timeZone = options?.timeZone;
  const todayKey = toDateKey(now, timeZone) ?? "1970-01-01";

  if (filter.preset === "today") {
    return {
      preset: "today",
      startKey: todayKey,
      endKey: todayKey,
      periodLabel: `Today · ${formatDateKeyFull(todayKey)}`,
      isIncompleteCustomRange: false,
    };
  }

  if (filter.preset === "7" || filter.preset === "30" || filter.preset === "90") {
    const days = Number(filter.preset);
    const startKey = addDaysToDateKey(todayKey, -(days - 1));
    return {
      preset: filter.preset,
      startKey,
      endKey: todayKey,
      periodLabel: formatDateRangeLabel(startKey, todayKey),
      isIncompleteCustomRange: false,
    };
  }

  if (filter.preset === "custom") {
    const rawStart = filter.startDate;
    const rawEnd = filter.endDate;
    if (!isValidDateKey(rawStart) || !isValidDateKey(rawEnd)) {
      return {
        preset: "custom",
        startKey: null,
        endKey: null,
        periodLabel: "Select start and end dates",
        isIncompleteCustomRange: true,
      };
    }
    const startKey = rawStart <= rawEnd ? rawStart : rawEnd;
    const endKey = rawStart <= rawEnd ? rawEnd : rawStart;
    return {
      preset: "custom",
      startKey,
      endKey,
      periodLabel: formatDateRangeLabel(startKey, endKey),
      isIncompleteCustomRange: false,
    };
  }

  const scoped = getScopedMovements(movements, options?.workspaceId);
  let minKey: string | null = null;
  let maxKey: string | null = null;
  for (const movement of scoped) {
    const key = toDateKey(movement.date, timeZone);
    if (!key) continue;
    if (!minKey || key < minKey) minKey = key;
    if (!maxKey || key > maxKey) maxKey = key;
  }

  if (!minKey || !maxKey) {
    return {
      preset: "all",
      startKey: null,
      endKey: null,
      periodLabel: "All time",
      isIncompleteCustomRange: false,
    };
  }

  const effectiveEnd = maxKey > todayKey ? maxKey : todayKey;
  return {
    preset: "all",
    startKey: minKey,
    endKey: effectiveEnd,
    periodLabel: `All time · ${formatDateRangeLabel(minKey, effectiveEnd)}`,
    isIncompleteCustomRange: false,
  };
}

const dateTimePartsCache = new Map<string, Intl.DateTimeFormat>();

function getDateTimePartsFormatter(timeZone: string): Intl.DateTimeFormat {
  let cached = dateTimePartsCache.get(timeZone);
  if (!cached) {
    cached = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    dateTimePartsCache.set(timeZone, cached);
  }
  return cached;
}

function wallClockMsInTimeZone(utcMs: number, timeZone: string): number {
  const parts = getDateTimePartsFormatter(timeZone).formatToParts(new Date(utcMs));
  const year = Number(parts.find((p) => p.type === "year")?.value ?? 1970);
  const month = Number(parts.find((p) => p.type === "month")?.value ?? 1);
  const day = Number(parts.find((p) => p.type === "day")?.value ?? 1);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const second = Number(parts.find((p) => p.type === "second")?.value ?? 0);
  return Date.UTC(year, month - 1, day, hour, minute, second, 0);
}

export function dateKeyStartToUtcIso(dateKey: string, timeZone?: string): string {
  if (!isValidDateKey(dateKey)) {
    return dateKey;
  }
  const [year, month, day] = dateKey.split("-").map(Number);
  if (!timeZone) {
    return new Date(year, month - 1, day, 0, 0, 0, 0).toISOString();
  }

  const targetUtcGuess = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const offset1 = wallClockMsInTimeZone(targetUtcGuess, timeZone) - targetUtcGuess;
  const candidate1 = targetUtcGuess - offset1;
  const offset2 = wallClockMsInTimeZone(candidate1, timeZone) - candidate1;
  const candidate2 = targetUtcGuess - offset2;
  return new Date(candidate2).toISOString();
}

export type QueryDateBounds = {
  preset: DateRangePreset;
  startKey: string | null;
  endKey: string | null;
  startIso?: string;
  endExclusiveIso?: string;
  isIncompleteCustomRange: boolean;
};

export function resolveQueryDateBounds(
  filterInput: DateRangeFilter | string,
  options?: AnalyticsOptions,
): QueryDateBounds {
  const filter = normalizeFilter(filterInput);
  if (filter.preset === "all") {
    return {
      preset: "all",
      startKey: null,
      endKey: null,
      startIso: undefined,
      endExclusiveIso: undefined,
      isIncompleteCustomRange: false,
    };
  }

  const window = resolveDateRangeWindow(filter, [], options);
  if (window.isIncompleteCustomRange || !window.startKey || !window.endKey) {
    return {
      preset: filter.preset,
      startKey: null,
      endKey: null,
      startIso: undefined,
      endExclusiveIso: undefined,
      isIncompleteCustomRange: window.isIncompleteCustomRange,
    };
  }

  const nextDayKey = addDaysToDateKey(window.endKey, 1);
  return {
    preset: filter.preset,
    startKey: window.startKey,
    endKey: window.endKey,
    startIso: dateKeyStartToUtcIso(window.startKey, options?.timeZone),
    endExclusiveIso: dateKeyStartToUtcIso(nextDayKey, options?.timeZone),
    isIncompleteCustomRange: false,
  };
}

export function filterMovementsByDateRange(
  movements: StockMovement[],
  filterInput: DateRangeFilter | string,
  options?: AnalyticsOptions,
): StockMovement[] {
  const scoped = getScopedMovements(movements, options?.workspaceId);
  const window = resolveDateRangeWindow(filterInput, scoped, options);
  if (!window.startKey || !window.endKey) {
    return [];
  }

  return scoped.filter((movement) => {
    const key = toDateKey(movement.date, options?.timeZone);
    if (!key) return false;
    return key >= window.startKey! && key <= window.endKey!;
  });
}

export function filterMovementsByRange(
  movements: StockMovement[],
  range: string,
  nowMs = Date.now(),
  timeZone?: string,
): StockMovement[] {
  return filterMovementsByDateRange(movements, range, {
    now: new Date(nowMs),
    timeZone,
  });
}

export function calculateInventoryValuation(products: Product[], workspaceId?: string): number {
  return getActiveProducts(products, workspaceId).reduce(
    (sum, product) => sum + product.unitCost * product.quantity,
    0,
  );
}

export function calculateTotalUnits(products: Product[], workspaceId?: string): number {
  return getActiveProducts(products, workspaceId).reduce(
    (sum, product) => sum + product.quantity,
    0,
  );
}

export function calculateStockOverview(products: Product[], workspaceId?: string) {
  const activeProducts = getActiveProducts(products, workspaceId);
  const lowStock = activeProducts.filter(isLowStock);
  const outOfStock = activeProducts.filter(isOutOfStock);
  const approachingReorder = activeProducts.filter(isApproachingReorder);
  const availableCount = activeProducts.filter((product) => !isOutOfStock(product)).length;
  return {
    totalProducts: activeProducts.length,
    availableCount,
    lowStock,
    outOfStock,
    approachingReorder,
    attentionItems: [...outOfStock, ...lowStock],
    totalUnits: calculateTotalUnits(activeProducts),
    inventoryValue: calculateInventoryValuation(activeProducts),
  };
}

export function calculateCategoryAnalytics(
  categories: Category[],
  products: Product[],
  workspaceId?: string,
) {
  const scopedCategories = getScopedCategories(categories, workspaceId);
  const activeProducts = getActiveProducts(products, workspaceId);
  const totalUnits = calculateTotalUnits(activeProducts);
  const totalValue = calculateInventoryValuation(activeProducts);
  const categoryIds = new Set(scopedCategories.map((c) => c.id));

  const mapRow = (
    id: string,
    name: string,
    description: string,
    matchingProducts: Product[],
    isUncategorized: boolean,
  ): CategoryAnalyticsRow => {
    const units = matchingProducts.reduce((sum, p) => sum + p.quantity, 0);
    const value = matchingProducts.reduce((sum, p) => sum + p.unitCost * p.quantity, 0);
    const lowStockCount = matchingProducts.filter(isLowStock).length;
    const outOfStockCount = matchingProducts.filter(isOutOfStock).length;
    return {
      id,
      name,
      description,
      productCount: matchingProducts.length,
      units,
      value,
      lowStockCount,
      outOfStockCount,
      shareOfUnitsPct: totalUnits > 0 ? (units / totalUnits) * 100 : 0,
      shareOfValuePct: totalValue > 0 ? (value / totalValue) * 100 : 0,
      isUncategorized,
    };
  };

  const rows: CategoryAnalyticsRow[] = scopedCategories.map((category) =>
    mapRow(
      category.id,
      category.name,
      category.description,
      activeProducts.filter((p) => p.categoryId === category.id),
      false,
    ),
  );

  const uncategorizedProducts = activeProducts.filter(
    (p) => !p.categoryId || !categoryIds.has(p.categoryId),
  );
  if (uncategorizedProducts.length > 0) {
    rows.push(
      mapRow(
        "__uncategorized__",
        "Uncategorized",
        "Active products without an assigned category",
        uncategorizedProducts,
        true,
      ),
    );
  }

  rows.sort((a, b) => b.value - a.value || b.units - a.units || a.name.localeCompare(b.name));

  return {
    items: rows,
    totalUnits,
    totalValue,
    maxValue: rows.reduce((max, row) => Math.max(max, row.value), 0),
    maxUnits: rows.reduce((max, row) => Math.max(max, row.units), 0),
  };
}

export function calculateCategoryValueDistribution(
  categories: Category[],
  products: Product[],
  workspaceId?: string,
) {
  const analytics = calculateCategoryAnalytics(categories, products, workspaceId);
  return {
    items: analytics.items,
    maxValue: analytics.maxValue,
  };
}

export function calculateCategoryUnitDistribution(
  categories: Category[],
  products: Product[],
  workspaceId?: string,
) {
  const analytics = calculateCategoryAnalytics(categories, products, workspaceId);
  const items = [...analytics.items].sort(
    (a, b) => b.units - a.units || b.value - a.value || a.name.localeCompare(b.name),
  );
  return {
    items,
    maxUnits: analytics.maxUnits,
  };
}

export function calculateMovementSummary(movements: StockMovement[], workspaceId?: string) {
  const scoped = getScopedMovements(movements, workspaceId);
  const incomingMovements = scoped.filter((m) => m.type === "incoming");
  const outgoingMovements = scoped.filter((m) => m.type === "outgoing");
  const adjustmentMovements = scoped.filter((m) => m.type === "adjustment");

  const incoming = incomingMovements.reduce((sum, m) => sum + Math.abs(m.quantity), 0);
  const outgoing = outgoingMovements.reduce((sum, m) => sum + Math.abs(m.quantity), 0);
  const adjustmentNet = adjustmentMovements.reduce((sum, m) => sum + m.quantity, 0);
  const adjustmentGross = adjustmentMovements.reduce((sum, m) => sum + Math.abs(m.quantity), 0);
  const totalMoved = incoming + outgoing;
  const netChange = incoming - outgoing;
  const incomingPct = totalMoved > 0 ? (incoming / totalMoved) * 100 : 0;

  return {
    incoming,
    outgoing,
    netChange,
    incomingCount: incomingMovements.length,
    outgoingCount: outgoingMovements.length,
    adjustmentCount: adjustmentMovements.length,
    adjustmentNet,
    adjustmentGross,
    totalMoved,
    totalVolume: totalMoved,
    incomingPct,
  };
}

export function buildMovementSeries(
  movements: StockMovement[],
  {
    granularity = "daily",
    range = { preset: "7" },
    now,
    timeZone,
    workspaceId,
  }: {
    granularity?: MovementGranularity;
    range?: DateRangeFilter | string;
    now?: Date;
    timeZone?: string;
    workspaceId?: string;
  } = {},
) {
  const scoped = getScopedMovements(movements, workspaceId);
  const window = resolveDateRangeWindow(range, scoped, { now, timeZone, workspaceId });
  const filteredMovements = filterMovementsByDateRange(scoped, range, {
    now,
    timeZone,
    workspaceId,
  });
  const summary = calculateMovementSummary(filteredMovements);

  if (!window.startKey || !window.endKey || filteredMovements.length === 0) {
    return {
      granularity,
      window,
      buckets: [] as MovementActivityBucket[],
      ...summary,
      maxBucketUnits: 0,
      activeBucketCount: 0,
      hasLimitedHistory: false,
      isDailyClipped: false,
    };
  }

  let seriesStartKey = window.startKey;
  let isDailyClipped = false;
  if (granularity === "daily" && window.preset === "all") {
    const earliestAllowed = addDaysToDateKey(window.endKey, -179);
    if (seriesStartKey < earliestAllowed) {
      seriesStartKey = earliestAllowed;
      isDailyClipped = true;
    }
  }

  const bucketsByKey = new Map<string, MovementActivityBucket>();
  const orderedKeys: string[] = [];

  if (granularity === "daily") {
    let cursor = seriesStartKey;
    while (cursor <= window.endKey) {
      orderedKeys.push(cursor);
      bucketsByKey.set(cursor, {
        key: cursor,
        dayKey: cursor,
        startKey: cursor,
        endKey: cursor,
        label: formatDateKeyShort(cursor),
        rangeLabel: formatDateKeyFull(cursor),
        incoming: 0,
        outgoing: 0,
        totalVolume: 0,
        netChange: 0,
        incomingCount: 0,
        outgoingCount: 0,
        adjustmentCount: 0,
        adjustmentNet: 0,
        adjustmentGross: 0,
        movementCount: 0,
      });
      cursor = addDaysToDateKey(cursor, 1);
    }
  } else if (granularity === "weekly") {
    let cursorWeek = getWeekStartKey(seriesStartKey);
    const endWeek = getWeekStartKey(window.endKey);
    while (cursorWeek <= endWeek) {
      const weekEnd = addDaysToDateKey(cursorWeek, 6);
      orderedKeys.push(cursorWeek);
      bucketsByKey.set(cursorWeek, {
        key: cursorWeek,
        dayKey: cursorWeek,
        startKey: cursorWeek,
        endKey: weekEnd,
        label: formatDateKeyShort(cursorWeek),
        rangeLabel: formatDateRangeLabel(cursorWeek, weekEnd),
        incoming: 0,
        outgoing: 0,
        totalVolume: 0,
        netChange: 0,
        incomingCount: 0,
        outgoingCount: 0,
        adjustmentCount: 0,
        adjustmentNet: 0,
        adjustmentGross: 0,
        movementCount: 0,
      });
      cursorWeek = addDaysToDateKey(cursorWeek, 7);
    }
  } else {
    let cursorMonth = getMonthKey(seriesStartKey);
    const endMonth = getMonthKey(window.endKey);
    while (cursorMonth <= endMonth) {
      const [y, m] = cursorMonth.split("-").map(Number);
      const monthStart = `${cursorMonth}-01`;
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const monthEnd = `${cursorMonth}-${String(lastDay).padStart(2, "0")}`;
      const monthDate = parseDateKeyNoonUtc(monthStart);
      orderedKeys.push(cursorMonth);
      bucketsByKey.set(cursorMonth, {
        key: cursorMonth,
        dayKey: monthStart,
        startKey: monthStart,
        endKey: monthEnd,
        label: shortMonthYearFmt.format(monthDate),
        rangeLabel: fullMonthYearFmt.format(monthDate),
        incoming: 0,
        outgoing: 0,
        totalVolume: 0,
        netChange: 0,
        incomingCount: 0,
        outgoingCount: 0,
        adjustmentCount: 0,
        adjustmentNet: 0,
        adjustmentGross: 0,
        movementCount: 0,
      });
      cursorMonth = nextMonthKey(cursorMonth);
    }
  }

  for (const movement of filteredMovements) {
    const dateKey = toDateKey(movement.date, timeZone);
    if (!dateKey || dateKey < seriesStartKey || dateKey > window.endKey) continue;

    const bucketKey =
      granularity === "daily"
        ? dateKey
        : granularity === "weekly"
          ? getWeekStartKey(dateKey)
          : getMonthKey(dateKey);

    const bucket = bucketsByKey.get(bucketKey);
    if (!bucket) continue;

    if (movement.type === "incoming") {
      const qty = Math.abs(movement.quantity);
      bucket.incoming += qty;
      bucket.incomingCount += 1;
    } else if (movement.type === "outgoing") {
      const qty = Math.abs(movement.quantity);
      bucket.outgoing += qty;
      bucket.outgoingCount += 1;
    } else if (movement.type === "adjustment") {
      bucket.adjustmentCount += 1;
      bucket.adjustmentNet += movement.quantity;
      bucket.adjustmentGross += Math.abs(movement.quantity);
    }
    bucket.totalVolume = bucket.incoming + bucket.outgoing;
    bucket.netChange = bucket.incoming - bucket.outgoing;
    bucket.movementCount += 1;
  }

  const buckets = orderedKeys.map((key) => bucketsByKey.get(key)!);
  const maxBucketUnits = buckets.reduce(
    (max, bucket) => Math.max(max, bucket.incoming, bucket.outgoing),
    0,
  );
  const activeBucketCount = buckets.filter((bucket) => bucket.movementCount > 0).length;

  return {
    granularity,
    window,
    buckets,
    ...summary,
    maxBucketUnits,
    activeBucketCount,
    hasLimitedHistory: buckets.length > 1 && activeBucketCount < 2,
    isDailyClipped,
  };
}

export function buildMovementActivityBuckets(movements: StockMovement[], maxDays = 7) {
  const series = buildMovementSeries(movements, {
    granularity: "daily",
    range: { preset: String(maxDays) as DateRangePreset },
  });
  return {
    buckets: series.buckets,
    recentIncoming: series.incoming,
    recentOutgoing: series.outgoing,
    recentVolume: series.totalVolume,
    netChange: series.netChange,
    maxBucketUnits: series.maxBucketUnits,
  };
}

export function calculateTopMovedProducts(
  movements: StockMovement[],
  products: Product[],
  limit = 8,
  workspaceId?: string,
): TopMovedProductRow[] {
  const scopedMovements = getScopedMovements(movements, workspaceId);
  const activeProducts = getActiveProducts(products, workspaceId);
  const allProductsById = new Map(products.map((p) => [p.id, p]));
  const activeIds = new Set(activeProducts.map((p) => p.id));

  const byProduct = new Map<string, TopMovedProductRow>();

  for (const movement of scopedMovements) {
    const product = allProductsById.get(movement.productId);
    const existing = byProduct.get(movement.productId) ?? {
      productId: movement.productId,
      productName: product?.name ?? "Unknown product",
      sku: product?.sku ?? "Missing SKU",
      incoming: 0,
      outgoing: 0,
      totalVolume: 0,
      netChange: 0,
      adjustmentCount: 0,
      adjustmentNet: 0,
      movementCount: 0,
      isActiveProduct: activeIds.has(movement.productId),
    };

    if (movement.type === "incoming") {
      existing.incoming += Math.abs(movement.quantity);
    } else if (movement.type === "outgoing") {
      existing.outgoing += Math.abs(movement.quantity);
    } else if (movement.type === "adjustment") {
      existing.adjustmentCount += 1;
      existing.adjustmentNet += movement.quantity;
    }

    existing.totalVolume = existing.incoming + existing.outgoing;
    existing.netChange = existing.incoming - existing.outgoing;
    existing.movementCount += 1;
    byProduct.set(movement.productId, existing);
  }

  return Array.from(byProduct.values())
    .sort(
      (a, b) =>
        b.totalVolume - a.totalVolume ||
        b.movementCount - a.movementCount ||
        a.productName.localeCompare(b.productName),
    )
    .slice(0, limit);
}
