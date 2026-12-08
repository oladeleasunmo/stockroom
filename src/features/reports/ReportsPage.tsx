import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { ExportMenu } from "@/components/ui/ExportMenu";
import { Metric } from "@/components/ui/Metric";
import { MovementActivityChart } from "@/components/ui/MovementActivityChart";
import { Status } from "@/components/ui/Status";
import {
  calculateCategoryAnalytics,
  calculateMovementSummary,
  calculateStockOverview,
  calculateTopMovedProducts,
  filterMovementsByDateRange,
  getActiveProducts,
  resolveDateRangeWindow,
  resolveQueryDateBounds,
  toDateKey,
  type DateRangeFilter,
  type DateRangePreset,
  type MovementGranularity,
} from "@/lib/analytics";
import { dateTime, getCategoryName, getProductDisplay, money } from "@/lib/format";
import { downloadTextFile } from "@/lib/download";
import {
  buildCategoriesCsvExport,
  buildProductsCsvExport,
  buildWorkspaceMovementsCsvExport,
  type FetchAllMovementsForExportFn,
  type ProductHealthFilter,
} from "@/lib/inventoryExport";
import { approachingReorderCeiling } from "@/lib/stock";
import type { Product, StoreData, StockMovement } from "@/types/inventory";
import type { NotifyFn } from "@/types/ui";

const CHART_PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
];

interface ReportsPageProps {
  data: StoreData;
  notify: NotifyFn;
  workspaceId?: string;
  isCloudMode?: boolean;
  fetchAllMovements?: FetchAllMovementsForExportFn;
}

const PRESET_OPTIONS: Array<{ value: DateRangePreset; label: string }> = [
  { value: "today", label: "Today" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "all", label: "All time" },
  { value: "custom", label: "Custom" },
];

type HealthTab = "attention" | "out-of-stock" | "low-stock" | "approaching";

function formatSigned(value: number): string {
  if (value > 0) return `+${value.toLocaleString()}`;
  if (value < 0) return `−${Math.abs(value).toLocaleString()}`;
  return "0";
}

export function ReportsPage({
  data,
  notify,
  workspaceId,
  isCloudMode,
  fetchAllMovements,
}: ReportsPageProps) {
  const [range, setRange] = useState<DateRangeFilter>({ preset: "30" });
  const [granularity, setGranularity] = useState<MovementGranularity>("daily");
  const [healthTab, setHealthTab] = useState<HealthTab>("attention");
  const [reportMovements, setReportMovements] = useState<StockMovement[]>(() =>
    isCloudMode ? [] : data.movements,
  );
  const [loadingReportMovements, setLoadingReportMovements] = useState(Boolean(isCloudMode));
  const [reportError, setReportError] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);
  const [exportingMovements, setExportingMovements] = useState(false);
  const exportingMovementsRef = useRef(false);
  const reportFetchSeqRef = useRef(0);

  const activeProducts = useMemo(
    () => getActiveProducts(data.products, workspaceId),
    [data.products, workspaceId],
  );

  const overview = useMemo(
    () => calculateStockOverview(activeProducts, workspaceId),
    [activeProducts, workspaceId],
  );

  const queryBounds = useMemo(() => resolveQueryDateBounds(range), [range]);

  const effectiveMovements = isCloudMode ? reportMovements : data.movements;

  const rangeWindow = useMemo(
    () => resolveDateRangeWindow(range, effectiveMovements, { workspaceId }),
    [range, effectiveMovements, workspaceId],
  );

  useEffect(() => {
    const reqSeq = ++reportFetchSeqRef.current;

    if (!isCloudMode) {
      setReportMovements(data.movements);
      setLoadingReportMovements(false);
      setReportError(null);
      return;
    }

    if (!workspaceId || !fetchAllMovements) {
      setReportMovements([]);
      setLoadingReportMovements(false);
      setReportError("Workspace connection is unavailable.");
      return;
    }

    if (queryBounds.isIncompleteCustomRange) {
      setReportMovements([]);
      setLoadingReportMovements(false);
      setReportError(null);
      return;
    }

    let active = true;
    setLoadingReportMovements(true);
    setReportError(null);

    void (async () => {
      const res = await fetchAllMovements({
        startDate: queryBounds.startIso,
        endDateExclusive: queryBounds.endExclusiveIso,
      });
      if (!active || reportFetchSeqRef.current !== reqSeq) return;

      if (res.ok && res.data) {
        setReportMovements(res.data);
        setReportError(null);
      } else {
        setReportMovements([]);
        setReportError(res.error ?? "Unable to load historical movements for this reporting period.");
      }
      setLoadingReportMovements(false);
    })();

    return () => {
      active = false;
    };
  }, [
    isCloudMode,
    workspaceId,
    fetchAllMovements,
    queryBounds.startIso,
    queryBounds.endExclusiveIso,
    queryBounds.isIncompleteCustomRange,
    data.movements,
    retrySeq,
  ]);

  const filteredMovements = useMemo(
    () => filterMovementsByDateRange(effectiveMovements, range, { workspaceId }),
    [effectiveMovements, range, workspaceId],
  );

  const movementSummary = useMemo(
    () => calculateMovementSummary(filteredMovements, workspaceId),
    [filteredMovements, workspaceId],
  );

  const adjustmentHistory = useMemo(
    () =>
      filteredMovements
        .filter((m) => m.type === "adjustment")
        .sort((a, b) => +new Date(b.date) - +new Date(a.date)),
    [filteredMovements],
  );

  const topMovedProducts = useMemo(
    () => calculateTopMovedProducts(filteredMovements, data.products, 8, workspaceId),
    [filteredMovements, data.products, workspaceId],
  );

  const categoryAnalytics = useMemo(
    () => calculateCategoryAnalytics(data.categories, activeProducts, workspaceId),
    [data.categories, activeProducts, workspaceId],
  );

  const healthItems: Array<{ product: Product; badgeLabel?: string }> = useMemo(() => {
    if (healthTab === "out-of-stock") {
      return overview.outOfStock.map((product) => ({ product }));
    }
    if (healthTab === "low-stock") {
      return overview.lowStock.map((product) => ({ product }));
    }
    if (healthTab === "approaching") {
      return overview.approachingReorder.map((product) => ({
        product,
        badgeLabel: `Ceiling ${approachingReorderCeiling(product.reorderLevel)}`,
      }));
    }
    return [
      ...overview.outOfStock.map((product) => ({ product })),
      ...overview.lowStock.map((product) => ({ product })),
      ...overview.approachingReorder.map((product) => ({
        product,
        badgeLabel: "Approaching reorder",
      })),
    ];
  }, [healthTab, overview]);

  const exportHealthFilter: ProductHealthFilter =
    healthTab === "attention" ? "all" : (healthTab as ProductHealthFilter);

  const handleSelectPreset = (preset: DateRangePreset) => {
    if (preset === "custom") {
      const todayKey = toDateKey(new Date()) ?? new Date().toISOString().slice(0, 10);
      setRange({
        preset: "custom",
        startDate: range.startDate ?? rangeWindow.startKey ?? todayKey,
        endDate: range.endDate ?? rangeWindow.endKey ?? todayKey,
      });
      return;
    }
    setRange({ preset });
  };

  const quickCsvExport = (kind: "movements" | "products" | "categories") => {
    if (kind === "movements") {
      if (exportingMovementsRef.current) return;
      exportingMovementsRef.current = true;
      setExportingMovements(true);
      void (async () => {
        try {
          const result = await buildWorkspaceMovementsCsvExport({
            data,
            range,
            workspaceId,
            isCloudMode,
            fetchAllMovements,
          });
          if (!result.ok) {
            notify(result.error, "error");
            return;
          }
          downloadTextFile(result.data.content, result.data.filename, result.data.mimeType);
          notify("Stock movements CSV exported.");
        } finally {
          exportingMovementsRef.current = false;
          setExportingMovements(false);
        }
      })();
      return;
    }
    if (kind === "products") {
      const file = buildProductsCsvExport(data, { healthFilter: exportHealthFilter, workspaceId });
      downloadTextFile(file.content, file.filename, file.mimeType);
      notify("Product inventory CSV exported.");
      return;
    }
    const file = buildCategoriesCsvExport(data, { workspaceId });
    downloadTextFile(file.content, file.filename, file.mimeType);
    notify("Category summary CSV exported.");
  };

  return (
    <>
      <PageHeader
        page="reports"
        action={
          <ExportMenu
            data={isCloudMode ? { ...data, movements: reportMovements } : data}
            notify={notify}
            range={range}
            healthFilter={exportHealthFilter}
            workspaceId={workspaceId}
            isCloudMode={isCloudMode}
            fetchAllMovements={fetchAllMovements}
          />
        }
      />

      <section className="reports-filter-bar panel" aria-label="Reporting period controls">
        <div className="reports-filter-row">
          <div className="reports-period-pills" role="group" aria-label="Reporting period">
            {PRESET_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={range.preset === option.value ? "active" : ""}
                onClick={() => handleSelectPreset(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          {range.preset === "custom" && (
            <div className="custom-date-inputs">
              <label>
                <span>From</span>
                <input
                  type="date"
                  aria-label="Custom start date"
                  value={range.startDate ?? ""}
                  onChange={(e) =>
                    setRange({
                      preset: "custom",
                      startDate: e.target.value,
                      endDate: range.endDate ?? "",
                    })
                  }
                />
              </label>
              <label>
                <span>To</span>
                <input
                  type="date"
                  aria-label="Custom end date"
                  value={range.endDate ?? ""}
                  onChange={(e) =>
                    setRange({
                      preset: "custom",
                      startDate: range.startDate ?? "",
                      endDate: e.target.value,
                    })
                  }
                />
              </label>
            </div>
          )}
        </div>
        <div className="reports-filter-meta">
          <span>
            Period: <strong>{rangeWindow.periodLabel}</strong>
          </span>
          <span className="reports-snapshot-note">
            Date filters apply to movement analytics and movement exports; inventory valuation,
            categories, and stock health show current active stock.
          </span>
        </div>
      </section>

      <section className="metrics reports-summary-metrics" aria-label="Inventory summary">
        <Metric
          label="Total products"
          value={overview.totalProducts.toLocaleString()}
          note={`${overview.availableCount.toLocaleString()} available now`}
          variant="blue"
        />
        <Metric
          label="Units on hand"
          value={overview.totalUnits.toLocaleString()}
          note="Across active products"
        />
        <Metric
          label="Inventory valuation"
          value={money(overview.inventoryValue, data.settings.currency)}
          note="At unit cost"
          variant="indigo"
        />
        <Metric
          label="Low stock"
          value={overview.lowStock.length.toLocaleString()}
          note={`${overview.approachingReorder.length.toLocaleString()} approaching reorder`}
          tone="amber"
        />
        <Metric
          label="Out of stock"
          value={overview.outOfStock.length.toLocaleString()}
          note="Zero units available"
          tone="red"
        />
      </section>

      <div className="reports-stack">
        {isCloudMode && reportError ? (
          <section className="panel" role="alert">
            <div className="panel-head">
              <div>
                <h2>Unable to load historical movement analytics</h2>
                <p>{reportError}</p>
              </div>
              <Button
                type="button"
                variant="secondary"
                icon="refresh"
                onClick={() => setRetrySeq((seq) => seq + 1)}
              >
                Retry
              </Button>
            </div>
          </section>
        ) : isCloudMode && loadingReportMovements ? (
          <section className="panel" role="status" aria-live="polite">
            <div className="panel-head">
              <div>
                <h2>Movement analytics</h2>
                <p>Loading complete historical movements for {rangeWindow.periodLabel}…</p>
              </div>
            </div>
          </section>
        ) : (
          <>
            <MovementActivityChart
              movements={effectiveMovements}
              granularity={granularity}
              onGranularityChange={setGranularity}
              range={range}
              title="Movement analytics"
              subtitle="Incoming receipts, outgoing dispatches, net stock change, and adjustments for the active period"
            />

            <div className="reports-two-col">
              <section className="panel">
                <div className="panel-head">
                  <div>
                    <h2>Most frequently moved products</h2>
                    <p>Ranked by incoming + outgoing volume in {rangeWindow.periodLabel}</p>
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    disabled={exportingMovements}
                    onClick={() => quickCsvExport("movements")}
                  >
                    {exportingMovements ? "Exporting CSV…" : "Export movements CSV"}
                  </button>
                </div>
                {topMovedProducts.length ? (
                  <div className="table-wrap reports-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Product</th>
                          <th className="num-col">In</th>
                          <th className="num-col">Out</th>
                          <th className="num-col">Volume</th>
                          <th className="num-col">Net</th>
                          <th className="num-col">Events</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topMovedProducts.map((row) => (
                          <tr key={row.productId}>
                            <td>
                              <div className="report-item-title">
                                <strong>{row.productName}</strong>
                                <small>
                                  {row.sku}
                                  {!row.isActiveProduct ? " · Archived/removed" : ""}
                                </small>
                              </div>
                            </td>
                            <td className="num-col tabular-nums tone-in">
                              +{row.incoming.toLocaleString()}
                            </td>
                            <td className="num-col tabular-nums tone-out">
                              −{row.outgoing.toLocaleString()}
                            </td>
                            <td className="num-col tabular-nums">
                              <strong>{row.totalVolume.toLocaleString()}</strong>
                            </td>
                            <td
                              className={`num-col tabular-nums ${
                                row.netChange > 0
                                  ? "tone-positive"
                                  : row.netChange < 0
                                    ? "tone-negative"
                                    : ""
                              }`}
                            >
                              {formatSigned(row.netChange)}
                            </td>
                            <td className="num-col tabular-nums">
                              {row.movementCount.toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty
                    compact
                    title="No product movements in period"
                    text="Try expanding the reporting period or recording stock receipts and dispatches."
                  />
                )}
              </section>

              <section className="panel">
                <div className="panel-head">
                  <div>
                    <h2>Adjustment history</h2>
                    <p>
                      {movementSummary.adjustmentCount > 0
                        ? `${movementSummary.adjustmentCount} adjustments · ${formatSigned(movementSummary.adjustmentNet)} net units (tracked separately from receipts/dispatches)`
                        : "Manual stock corrections tracked separately from incoming and outgoing"}
                    </p>
                  </div>
                </div>
                {adjustmentHistory.length ? (
                  <div className="adjustment-list">
                    {adjustmentHistory.slice(0, 10).map((movement) => {
                      const { name, sku } = getProductDisplay(data.products, movement.productId);
                      return (
                        <div className="adjustment-row" key={movement.id}>
                          <div>
                            <strong>{name}</strong>
                            <small>
                              {sku} · {movement.notes || "—"}
                            </small>
                          </div>
                          <div className="adjustment-delta tabular-nums">
                            <strong
                              className={
                                movement.quantity > 0
                                  ? "tone-positive"
                                  : movement.quantity < 0
                                    ? "tone-negative"
                                    : ""
                              }
                            >
                              {formatSigned(movement.quantity)} units
                            </strong>
                            <small>
                              {movement.previousStock.toLocaleString()} →{" "}
                              {movement.updatedStock.toLocaleString()} · {dateTime(movement.date)}
                            </small>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <Empty
                    compact
                    title="No adjustments in period"
                    text="Stock-count reconciliations and manual adjustments appear here separately from incoming and outgoing movements."
                  />
                )}
              </section>
            </div>
          </>
        )}

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Category analytics</h2>
              <p>Current active product count, units on hand, and cost valuation by category</p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => quickCsvExport("categories")}
            >
              Export categories CSV
            </button>
          </div>
          {categoryAnalytics.items.length ? (
            <div className="table-wrap reports-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Category</th>
                    <th className="num-col">Products</th>
                    <th className="num-col">Units</th>
                    <th className="num-col">Valuation</th>
                    <th>Value share</th>
                    <th className="num-col">Low / Out</th>
                  </tr>
                </thead>
                <tbody>
                  {categoryAnalytics.items.map((category, index) => {
                    const color = CHART_PALETTE[index % CHART_PALETTE.length];
                    return (
                      <tr key={category.id}>
                        <td>
                          <div className="category-cell-label">
                            <i style={{ background: color }} />
                            <div>
                              <strong>{category.name}</strong>
                              {category.description && <small>{category.description}</small>}
                            </div>
                          </div>
                        </td>
                        <td className="num-col tabular-nums">
                          {category.productCount.toLocaleString()}
                        </td>
                        <td className="num-col tabular-nums">{category.units.toLocaleString()}</td>
                        <td className="num-col tabular-nums">
                          <strong>{money(category.value, data.settings.currency)}</strong>
                        </td>
                        <td className="share-col">
                          <div className="share-bar-row">
                            <div className="progress">
                              <i
                                style={{
                                  width: `${Math.min(100, Math.max(0, category.shareOfValuePct))}%`,
                                  background: color,
                                }}
                              />
                            </div>
                            <span className="tabular-nums">
                              {category.shareOfValuePct.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                        <td className="num-col tabular-nums">
                          {category.lowStockCount + category.outOfStockCount > 0 ? (
                            <span className="tone-negative">
                              {category.lowStockCount.toLocaleString()} low ·{" "}
                              {category.outOfStockCount.toLocaleString()} out
                            </span>
                          ) : (
                            <span className="muted-text">Healthy</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td>
                      <strong>Total active catalogue</strong>
                    </td>
                    <td className="num-col tabular-nums">
                      <strong>{overview.totalProducts.toLocaleString()}</strong>
                    </td>
                    <td className="num-col tabular-nums">
                      <strong>{categoryAnalytics.totalUnits.toLocaleString()}</strong>
                    </td>
                    <td className="num-col tabular-nums">
                      <strong>{money(categoryAnalytics.totalValue, data.settings.currency)}</strong>
                    </td>
                    <td className="tabular-nums">100.0%</td>
                    <td className="num-col tabular-nums">
                      {overview.lowStock.length.toLocaleString()} low ·{" "}
                      {overview.outOfStock.length.toLocaleString()} out
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <Empty
              compact
              title="No category analytics available"
              text="Create categories and add active products to view category unit and value breakdowns."
            />
          )}
        </section>

        <section className="panel">
          <div className="panel-head reports-health-head">
            <div>
              <h2>Stock health</h2>
              <p>Products out of stock, at/below reorder level, or approaching threshold</p>
            </div>
            <div className="reports-health-controls">
              <div className="reports-period-pills" role="tablist" aria-label="Stock health view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={healthTab === "attention"}
                  className={healthTab === "attention" ? "active" : ""}
                  onClick={() => setHealthTab("attention")}
                >
                  All attention (
                  {overview.outOfStock.length +
                    overview.lowStock.length +
                    overview.approachingReorder.length}
                  )
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={healthTab === "out-of-stock"}
                  className={healthTab === "out-of-stock" ? "active" : ""}
                  onClick={() => setHealthTab("out-of-stock")}
                >
                  Out of stock ({overview.outOfStock.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={healthTab === "low-stock"}
                  className={healthTab === "low-stock" ? "active" : ""}
                  onClick={() => setHealthTab("low-stock")}
                >
                  Low stock ({overview.lowStock.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={healthTab === "approaching"}
                  className={healthTab === "approaching" ? "active" : ""}
                  onClick={() => setHealthTab("approaching")}
                >
                  Approaching reorder ({overview.approachingReorder.length})
                </button>
              </div>
              <button
                type="button"
                className="text-button"
                onClick={() => quickCsvExport("products")}
              >
                Export products CSV
              </button>
            </div>
          </div>
          {healthItems.length ? (
            <div className="table-wrap reports-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th>Status</th>
                    <th className="num-col">On hand</th>
                    <th className="num-col">Reorder level</th>
                    <th className="num-col">Valuation</th>
                  </tr>
                </thead>
                <tbody>
                  {healthItems.map(({ product, badgeLabel }) => (
                    <tr key={product.id}>
                      <td>
                        <div className="report-item-title">
                          <strong>{product.name}</strong>
                          <small>{product.sku}</small>
                        </div>
                      </td>
                      <td>{getCategoryName(data.categories, product.categoryId)}</td>
                      <td>
                        {badgeLabel ? (
                          <span className="health-note-label">{badgeLabel}</span>
                        ) : (
                          <Status product={product} />
                        )}
                      </td>
                      <td className="num-col tabular-nums">
                        <strong>{product.quantity.toLocaleString()}</strong>
                      </td>
                      <td className="num-col tabular-nums">
                        {product.reorderLevel.toLocaleString()}
                      </td>
                      <td className="num-col tabular-nums">
                        {money(product.unitCost * product.quantity, data.settings.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              compact
              title={
                activeProducts.length
                  ? "No products in this health category"
                  : "No active products to report"
              }
              text={
                activeProducts.length
                  ? "No active products currently match this stock health filter."
                  : "Add active products on the Products page to monitor stock health."
              }
            />
          )}
        </section>
      </div>
    </>
  );
}
