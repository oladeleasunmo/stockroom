import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { Icon } from "@/components/ui/Icon";
import { Metric } from "@/components/ui/Metric";
import { ProductForm } from "@/features/products/ProductForm";
import {
  CATEGORY_COLORS,
  buildMovementActivityBuckets,
  calculateCategoryValueDistribution,
  calculateStockOverview,
} from "@/lib/analytics";
import { dateTime, getProductDisplay, money, monogram } from "@/lib/format";
import { createProduct } from "@/lib/workspaceMutations";
import type { StoreData } from "@/types/inventory";
import type { NotifyFn, Page, ProductDraft } from "@/types/ui";

interface OverviewPageProps {
  data: StoreData;
  setData: Dispatch<SetStateAction<StoreData>>;
  notify: NotifyFn;
  setPage: (page: Page) => void;
}

export function OverviewPage({ data, setData, notify, setPage }: OverviewPageProps) {
  const { products, categories, movements, settings } = data;
  const [creating, setCreating] = useState(false);

  const {
    inventoryValue: value,
    lowStock: low,
    outOfStock: out,
    availableCount: inStockCount,
    attentionItems,
  } = useMemo(() => calculateStockOverview(products), [products]);

  const { items: categoryValues, maxValue: maxCategory } = useMemo(
    () => calculateCategoryValueDistribution(categories, products),
    [categories, products],
  );

  const saveNewProduct = (draft: ProductDraft) => {
    setData((current) => createProduct(current, draft));
    setCreating(false);
    notify("Product added to the local catalogue.");
  };

  const {
    buckets: activityBuckets,
    recentIncoming,
    recentOutgoing,
    recentVolume,
    maxBucketUnits,
  } = useMemo(() => buildMovementActivityBuckets(movements, 7), [movements]);

  return (
    <>
      <PageHeader
        page="overview"
        action={
          <Button icon="plus" onClick={() => setCreating(true)}>
            Add product
          </Button>
        }
      />
      <section className="metrics">
        <Metric
          label="Total products"
          value={String(products.length)}
          note={`${inStockCount} currently available`}
        />
        <Metric
          label="Inventory value"
          value={money(value, settings.currency)}
          note="At current unit cost"
          tone="blue"
        />
        <Metric
          label="Low stock"
          value={String(low.length)}
          note="Require replenishment"
          tone="amber"
        />
        <Metric
          label="Out of stock"
          value={String(out.length)}
          note="Unavailable for orders"
          tone="red"
        />
      </section>
      <div className="overview-grid">
        <section className="panel chart-panel">
          <div className="panel-head">
            <div>
              <h2>Stock movement activity</h2>
              <p>Recorded incoming and outgoing units by movement date</p>
            </div>
            <span className="subtle-tag">
              {activityBuckets.length
                ? `Last ${activityBuckets.length} active ${activityBuckets.length === 1 ? "day" : "days"}`
                : "No activity"}
            </span>
          </div>
          {activityBuckets.length > 0 && maxBucketUnits > 0 ? (
            <>
              <div className="value-label">
                <strong>{recentVolume} units moved</strong>
                <span>
                  {recentIncoming} incoming · {recentOutgoing} outgoing
                </span>
              </div>
              <div className="line-chart" aria-label="Stock movement activity">
                <div className="activity-bars">
                  {activityBuckets.map((bucket) => {
                    const inHeight = maxBucketUnits > 0 ? (bucket.incoming / maxBucketUnits) * 100 : 0;
                    const outHeight =
                      maxBucketUnits > 0 ? (bucket.outgoing / maxBucketUnits) * 100 : 0;
                    return (
                      <div className="activity-col" key={bucket.dayKey}>
                        <div className="activity-pair">
                          <span
                            className="activity-bar incoming"
                            style={{ height: `${inHeight}%` }}
                            title={`${bucket.label}: ${bucket.incoming} incoming`}
                          />
                          <span
                            className="activity-bar outgoing"
                            style={{ height: `${outHeight}%` }}
                            title={`${bucket.label}: ${bucket.outgoing} outgoing`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="axis">
                  {activityBuckets.map((bucket) => (
                    <span key={bucket.dayKey}>{bucket.label}</span>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <Empty
              compact
              title="No movement activity yet"
              text="Historical inventory data will appear as the workspace accumulates incoming receipts and outgoing dispatches."
            />
          )}
        </section>
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Value by category</h2>
              <p>Cost value distribution</p>
            </div>
          </div>
          {products.length > 0 && categoryValues.length > 0 ? (
            <div className="distribution">
              {categoryValues.map((category, index) => {
                const color = CATEGORY_COLORS[index % CATEGORY_COLORS.length];
                const barWidth = maxCategory > 0 ? Math.max(0, (category.value / maxCategory) * 100) : 0;
                return (
                  <div className="distribution-row" key={category.id}>
                    <div>
                      <span>
                        <i style={{ background: color }} />
                        {category.name}
                      </span>
                      <strong>{money(category.value, settings.currency)}</strong>
                    </div>
                    <div className="progress">
                      <i style={{ width: `${barWidth}%`, background: color }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty
              compact
              title={products.length === 0 ? "No products in inventory" : "No categories available"}
              text={
                products.length === 0
                  ? "Add products to see how inventory value is distributed across categories."
                  : "Create a category to view inventory valuation distribution."
              }
            />
          )}
        </section>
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
                      {product.sku} · Reorder at {product.reorderLevel}
                    </small>
                  </span>
                  <span className="attention-qty">
                    <strong>{product.quantity}</strong>
                    <small>available</small>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <Empty
              compact
              title={products.length ? "Stock levels healthy" : "No products require attention"}
              text={
                products.length
                  ? "No products are currently at or below their reorder level."
                  : "Add products to monitor low and out-of-stock reorder thresholds."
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
                      <small>{movement.notes}</small>
                    </span>
                    <span className="movement-meta">
                      <strong>
                        {movement.type === "outgoing" ? "−" : movement.type === "incoming" ? "+" : ""}
                        {Math.abs(movement.quantity)}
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
      {creating && (
        <ProductForm
          key="overview-new"
          categories={categories}
          products={products}
          onSave={saveNewProduct}
          onClose={() => setCreating(false)}
        />
      )}
    </>
  );
}
