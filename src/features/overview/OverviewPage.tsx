import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { Icon } from "@/components/ui/Icon";
import { Metric } from "@/components/ui/Metric";
import {
  DonutBreakdownChart,
  MovementSplineChart,
  VerticalCapsuleBarChart,
} from "@/components/ui/SnowCharts";
import { ProductForm } from "@/features/products/ProductForm";
import {
  calculateCategoryUnitDistribution,
  calculateCategoryValueDistribution,
  calculateMovementSummary,
  calculateStockOverview,
  calculateTopMovedProducts,
  filterMovementsByDateRange,
  getActiveProducts,
  resolveDateRangeWindow,
  type DateRangeFilter,
  type DateRangePreset,
  type MovementGranularity,
} from "@/lib/analytics";
import { count, dateTime, getProductDisplay, money, monogram, optionalMoney } from "@/lib/format";
import type { StoreData } from "@/types/inventory";
import type { NotifyFn, Page, ProductDraft, WorkspaceActions } from "@/types/ui";

interface OverviewPageProps {
  data: StoreData;
  onCreateProduct: WorkspaceActions["createProduct"];
  notify: NotifyFn;
  setPage: (page: Page) => void;
  canManageCategories?: boolean;
  canCreateProducts?: boolean;
  canAdjustStock?: boolean;
  canViewDashboardCategories?: boolean;
  requireCategory?: boolean;
  allowUncategorized?: boolean;
  isViewer?: boolean;
}

const RANGE_OPTIONS: Array<{ value: DateRangePreset; label: string }> = [
  { value: "today", label: "Today" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "all", label: "All time" },
];

const CHART_PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
];

export function OverviewPage({
  data,
  onCreateProduct,
  notify,
  setPage,
  canManageCategories = true,
  canCreateProducts = true,
  canAdjustStock = true,
  canViewDashboardCategories = true,
  requireCategory = false,
  allowUncategorized = true,
  isViewer = false,
}: OverviewPageProps) {
  const showCategoryWidgets = !isViewer && canViewDashboardCategories;
  const { products, categories, movements, settings } = data;
  const [creating, setCreating] = useState(false);
  const [granularity, setGranularity] = useState<MovementGranularity>("daily");
  const [range, setRange] = useState<DateRangeFilter>({ preset: "7" });
  const [hoveredCatId, setHoveredCatId] = useState<string | null>(null);

  const activeProducts = useMemo(() => getActiveProducts(products), [products]);
  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const {
    totalProducts,
    totalUnits,
    inventoryValue: value,
    lowStock: low,
    outOfStock: out,
    approachingReorder: approaching,
    availableCount: inStockCount,
    attentionItems,
  } = useMemo(() => calculateStockOverview(activeProducts), [activeProducts]);

  const healthyCount = Math.max(0, totalProducts - out.length - low.length - approaching.length);

  const rangeWindow = useMemo(() => resolveDateRangeWindow(range, movements), [range, movements]);

  const filteredMovements = useMemo(
    () => filterMovementsByDateRange(movements, range),
    [movements, range],
  );

  const movementSummary = useMemo(
    () => calculateMovementSummary(filteredMovements),
    [filteredMovements],
  );

  const { items: categoryValues, maxValue: maxCategoryValue } = useMemo(
    () => calculateCategoryValueDistribution(categories, activeProducts),
    [categories, activeProducts],
  );

  const { items: categoryUnits } = useMemo(
    () => calculateCategoryUnitDistribution(categories, activeProducts),
    [categories, activeProducts],
  );

  const topMoved = useMemo(
    () => calculateTopMovedProducts(filteredMovements, products, 5),
    [filteredMovements, products],
  );

  const hasMovedRows = topMoved.length > 0;

  const tableRows: Array<{
    id: string;
    name: string;
    sku: string;
    unitCost: number | null;
    activityValue: number;
    onHand: number | null;
    valuation: number | null;
  }> = useMemo(() => {
    if (hasMovedRows) {
      return topMoved.map((row) => {
        const product = productsById.get(row.productId);
        const unitCost = product ? product.unitCost : null;
        const onHand = product ? product.quantity : null;
        return {
          id: row.productId,
          name: row.productName,
          sku: row.sku,
          unitCost,
          activityValue: row.totalVolume,
          onHand,
          valuation: unitCost !== null && onHand !== null ? unitCost * onHand : null,
        };
      });
    }
    return [...activeProducts]
      .sort((a, b) => b.unitCost * b.quantity - a.unitCost * a.quantity || b.quantity - a.quantity)
      .slice(0, 5)
      .map((product) => ({
        id: product.id,
        name: product.name,
        sku: product.sku,
        unitCost: product.unitCost,
        activityValue: product.reorderLevel,
        onHand: product.quantity,
        valuation: product.unitCost * product.quantity,
      }));
  }, [hasMovedRows, topMoved, productsById, activeProducts]);

  const hoveredCategory = useMemo(
    () => (hoveredCatId ? (categoryValues.find((c) => c.id === hoveredCatId) ?? null) : null),
    [hoveredCatId, categoryValues],
  );

  const saveNewProduct = async (draft: ProductDraft) => {
    const ok = await onCreateProduct(draft);
    if (ok) {
      setCreating(false);
      notify("Product added to the catalogue.");
    }
    return ok;
  };

  return (
    <>
      <div className="snow-page-head">
        <h1>Overview</h1>
        <div className="snow-page-controls">
          <select
            className="snow-range-select"
            aria-label="Reporting period"
            value={range.preset}
            onChange={(e) => setRange({ preset: e.target.value as DateRangePreset })}
          >
            {RANGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          {canCreateProducts && (
            <Button icon="plus" onClick={() => setCreating(true)}>
              Add product
            </Button>
          )}
        </div>
      </div>

      <section className="metrics" aria-label="Key inventory metrics">
        <Metric
          label="Total Products"
          value={totalProducts.toLocaleString()}
          note={`${inStockCount.toLocaleString()} in stock`}
          variant="blue"
          trend={totalProducts > 0 ? "up" : undefined}
        />
        <Metric
          label="Inventory Value"
          value={money(value, settings.currency)}
          note="At unit cost"
          variant="indigo"
        />
        <Metric
          label="Units on Hand"
          value={totalUnits.toLocaleString()}
          note={`${movementSummary.netChange >= 0 ? "+" : "−"}${Math.abs(movementSummary.netChange).toLocaleString()} net`}
          variant="blue"
          trend={
            movementSummary.netChange > 0
              ? "up"
              : movementSummary.netChange < 0
                ? "down"
                : undefined
          }
        />
        <Metric
          label="Needs Attention"
          value={(low.length + out.length).toLocaleString()}
          note={`${out.length.toLocaleString()} out · ${low.length.toLocaleString()} low`}
          variant="indigo"
          tone={out.length > 0 ? "red" : low.length > 0 ? "amber" : undefined}
        />
      </section>

      <div className={`snow-row-primary${!showCategoryWidgets ? " is-single" : ""}`}>
        <MovementSplineChart
          movements={movements}
          granularity={granularity}
          onGranularityChange={setGranularity}
          range={range}
          emptyAction={
            canAdjustStock ? (
              <Button type="button" variant="secondary" onClick={() => setPage("inventory")}>
                Record stock movement
              </Button>
            ) : undefined
          }
        />

        {!isViewer && canViewDashboardCategories && (
          <section
            className="snow-card snow-website-card"
            aria-label="Value by Category"
            onMouseLeave={() => setHoveredCatId(null)}
          >
          <div className="snow-card-head">
            <h2>Value by Category</h2>
            {hoveredCategory ? (
              <span className="snow-card-readout tabular-nums">
                <strong>{money(hoveredCategory.value, settings.currency)}</strong>{" "}
                <small>({hoveredCategory.shareOfValuePct.toFixed(1)}%)</small>
              </span>
            ) : (
              <span className="snow-card-readout tabular-nums">
                <strong>{categoryValues.length}</strong>{" "}
                {categoryValues.length === 1 ? "category" : "categories"}
              </span>
            )}
          </div>
          {totalProducts > 0 && categoryValues.length > 0 ? (
            <div className="snow-segment-list">
              {categoryValues.slice(0, 5).map((category, index) => {
                const color = CHART_PALETTE[index % CHART_PALETTE.length];
                const share = Math.min(100, Math.max(0, category.shareOfValuePct));
                const isHovered = hoveredCatId === category.id;
                const rowContent = (
                  <>
                    <div className="snow-segment-top">
                      <span className="snow-segment-name">
                        <i style={{ background: color }} />
                        {category.name}
                      </span>
                      <span className="snow-segment-amount tabular-nums">
                        {money(category.value, settings.currency)}
                      </span>
                    </div>
                    <div className="snow-segment-bottom">
                      <div className="progress">
                        <i style={{ width: `${Math.max(4, share)}%`, background: color }} />
                      </div>
                      <span className="snow-segment-share tabular-nums">{share.toFixed(1)}%</span>
                    </div>
                  </>
                );
                return canManageCategories ? (
                  <button
                    type="button"
                    key={category.id}
                    className={`snow-segment-row${isHovered ? " active" : ""}`}
                    title={`${category.name}: ${money(category.value, settings.currency)} (${category.units.toLocaleString()} units, ${share.toFixed(1)}% valuation share)`}
                    onMouseEnter={() => setHoveredCatId(category.id)}
                    onFocus={() => setHoveredCatId(category.id)}
                    onClick={() => setPage("categories")}
                  >
                    {rowContent}
                  </button>
                ) : (
                  <div
                    key={category.id}
                    className={`snow-segment-row is-static${isHovered ? " active" : ""}`}
                    title={`${category.name}: ${money(category.value, settings.currency)} (${category.units.toLocaleString()} units, ${share.toFixed(1)}% valuation share)`}
                    onMouseEnter={() => setHoveredCatId(category.id)}
                  >
                    {rowContent}
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty
              compact
              title={totalProducts === 0 ? "No products yet" : "No categories"}
              text={
                canManageCategories || canCreateProducts
                  ? "Add products and categories to inspect valuation."
                  : "Valuation breakdown will appear once products and categories are available."
              }
            />
          )}
        </section>
        )}
      </div>

      <div className={`snow-row-secondary${!showCategoryWidgets ? " is-single" : ""}`}>
        {!isViewer && canViewDashboardCategories && (
          <VerticalCapsuleBarChart
            title="Units by Category"
            items={categoryUnits.map((category) => ({
              id: category.id,
              label: category.name,
              value: category.units,
            }))}
            emptyTitle={totalProducts === 0 ? "No stock units yet" : "No categories"}
            emptyText={
              canCreateProducts
                ? "Add products to compare unit quantities by category."
                : "Unit quantities by category will appear once products are available."
            }
            formatValue={(v) => `${v.toLocaleString()} units`}
            onItemClick={canManageCategories ? () => setPage("categories") : undefined}
          />
        )}

        <DonutBreakdownChart
          title="Stock Health"
          segments={[
            { id: "healthy", label: "In Stock", value: healthyCount, color: "var(--snow-bar-3)" },
            {
              id: "approaching",
              label: "Approaching",
              value: approaching.length,
              color: "var(--snow-bar-4)",
            },
            { id: "low", label: "Low Stock", value: low.length, color: "var(--snow-bar-1)" },
            { id: "out", label: "Out of Stock", value: out.length, color: "var(--snow-bar-5)" },
          ]}
          emptyTitle="No stock health data"
          emptyText={
            canCreateProducts
              ? "Add products to inspect availability and reorder coverage."
              : "Stock availability and reorder coverage will appear once products are available."
          }
        />
      </div>

      <section className="snow-card snow-table-card" aria-label="Product performance summary">
        <div className="snow-card-head">
          <div className="snow-card-title-group">
            <h2>{hasMovedRows ? "Top Moved Products" : "Active Inventory Snapshot"}</h2>
            <span className="snow-card-subtitle">
              {hasMovedRows ? rangeWindow.periodLabel : "Current active stock"}
            </span>
          </div>
          <button
            type="button"
            className="text-button"
            onClick={() => setPage(hasMovedRows ? "reports" : "products")}
          >
            View all <Icon name="chevron" />
          </button>
        </div>
        {tableRows.length > 0 ? (
          <div className="table-wrap snow-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th className="num-col">Unit Cost</th>
                  <th className="num-col">{hasMovedRows ? "Moved" : "Reorder"}</th>
                  <th className="num-col">On Hand</th>
                  <th className="num-col">Valuation</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div className="snow-table-product">
                        <strong>{row.name}</strong>
                        <span className="mono">{row.sku}</span>
                      </div>
                    </td>
                    <td className="num-col tabular-nums">
                      {optionalMoney(row.unitCost, settings.currency)}
                    </td>
                    <td className="num-col tabular-nums">{row.activityValue.toLocaleString()}</td>
                    <td className="num-col tabular-nums">{count(row.onHand)}</td>
                    <td className="num-col tabular-nums">
                      {optionalMoney(row.valuation, settings.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            compact
            title="No active products"
            text={
              canCreateProducts
                ? "Add products to see valuation and stock movement rankings."
                : "Active products and valuation rankings will appear here once available."
            }
            action={
              canCreateProducts ? (
                <Button icon="plus" onClick={() => setCreating(true)}>
                  Add product
                </Button>
              ) : undefined
            }
          />
        )}
      </section>

      <div className="overview-fallback-panels">
        <section className="panel attention">
          <div className="panel-head">
            <div>
              <h2>Needs attention</h2>
              <p>Products at or below reorder level</p>
            </div>
            <button type="button" className="text-button" onClick={() => setPage("inventory")}>
              View inventory <Icon name="chevron" />
            </button>
          </div>
          {attentionItems.length ? (
            <div className="attention-list">
              {attentionItems.slice(0, 5).map((product) => (
                <button type="button" key={product.id} onClick={() => setPage("inventory")}>
                  <div className="product-monogram">{monogram(product.name)}</div>
                  <span>
                    <strong>{product.name}</strong>
                    <small>
                      {product.sku} · Reorder at {product.reorderLevel.toLocaleString()}
                    </small>
                  </span>
                  <span className="attention-qty tabular-nums">
                    <strong>{product.quantity.toLocaleString()}</strong>
                    <small>available</small>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <Empty
              compact
              title={totalProducts ? "Stock levels healthy" : "No products require attention"}
              text={
                totalProducts
                  ? "No products are currently at or below their reorder level."
                  : canCreateProducts
                    ? "Add products to monitor low and out-of-stock reorder thresholds."
                    : "No low or out-of-stock products currently require attention."
              }
            />
          )}
        </section>
        <section className="panel recent">
          <div className="panel-head">
            <div>
              <h2>Recent movements</h2>
              <p>Latest inventory activity</p>
            </div>
            <button type="button" className="text-button" onClick={() => setPage("movements")}>
              View all <Icon name="chevron" />
            </button>
          </div>
          {movements.length ? (
            <div className="movement-compact">
              {movements.slice(0, 5).map((movement) => {
                const { name: productName } = getProductDisplay(products, movement.productId);
                const sign =
                  movement.type === "outgoing"
                    ? "−"
                    : movement.type === "incoming"
                      ? "+"
                      : movement.quantity > 0
                        ? "+"
                        : movement.quantity < 0
                          ? "−"
                          : "";
                return (
                  <div key={movement.id}>
                    <div className={`movement-icon ${movement.type}`}>
                      <Icon
                        name={
                          movement.type === "incoming"
                            ? "arrowUp"
                            : movement.type === "outgoing"
                              ? "download"
                              : "movements"
                        }
                      />
                    </div>
                    <span>
                      <strong>{productName}</strong>
                      <small>{movement.notes || "—"}</small>
                    </span>
                    <span className="movement-meta tabular-nums">
                      <strong>
                        {sign}
                        {Math.abs(movement.quantity).toLocaleString()}
                      </strong>
                      <small>{dateTime(movement.date)}</small>
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty
              compact
              title="No recent movements"
              text="Stock receipts, dispatches, and adjustments will appear here."
            />
          )}
        </section>
      </div>

      {creating && canCreateProducts && (
        <ProductForm
          key="overview-new"
          categories={categories}
          products={products}
          requireCategory={requireCategory}
          allowUncategorized={allowUncategorized}
          onSave={saveNewProduct}
          onClose={() => setCreating(false)}
        />
      )}
    </>
  );
}
