import { useMemo } from "react";
import { Icon } from "@/components/ui/Icon";
import { calculateStockOverview } from "@/lib/analytics";
import { dateTime, getProductDisplay, monogram } from "@/lib/format";
import type { StoreData } from "@/types/inventory";
import type { Page } from "@/types/ui";

export function RightRail({
  data,
  isLocalDemo,
  loading = false,
  setPage,
  canManageCategories = true,
  canCreateProducts = true,
  canViewDashboardCategories = true,
  isViewer = false,
}: {
  data: StoreData;
  isLocalDemo: boolean;
  loading?: boolean;
  setPage: (page: Page) => void;
  canManageCategories?: boolean;
  canCreateProducts?: boolean;
  canViewDashboardCategories?: boolean;
  isViewer?: boolean;
}) {
  const overview = useMemo(() => calculateStockOverview(data.products), [data.products]);
  const recentMovements = useMemo(() => data.movements.slice(0, 5), [data.movements]);
  const categoryItems = useMemo(
    () =>
      data.categories.slice(0, 6).map((cat) => ({
        ...cat,
        count: data.products.filter((p) => !p.archivedAt && p.categoryId === cat.id).length,
      })),
    [data.categories, data.products],
  );

  const showLoading =
    loading &&
    data.products.length === 0 &&
    data.categories.length === 0 &&
    data.movements.length === 0;

  return (
    <aside className="right-rail" aria-label="Workspace activity and alerts">
      <section className="rail-section" aria-label="Stock alerts">
        <div className="rail-head">
          <h2>Stock Alerts</h2>
          {overview.attentionItems.length > 0 && (
            <button type="button" className="text-button" onClick={() => setPage("inventory")}>
              Review
            </button>
          )}
        </div>
        {showLoading ? (
          <div className="rail-skeleton-list" aria-hidden="true">
            <div className="cloud-skeleton-line" />
            <div className="cloud-skeleton-line short" />
          </div>
        ) : overview.attentionItems.length > 0 ? (
          <div className="rail-list">
            {overview.attentionItems.slice(0, 4).map((product) => {
              const isOut = product.quantity <= 0;
              return (
                <button
                  type="button"
                  key={product.id}
                  className="rail-item"
                  onClick={() => setPage("inventory")}
                >
                  <div className={`rail-notif-icon ${isOut ? "alert" : "warn"}`}>
                    <Icon name={isOut ? "bell" : "inventory"} />
                  </div>
                  <div className="rail-item-body">
                    <strong>
                      {product.name}{" "}
                      {isOut ? "is out of stock" : `at ${product.quantity.toLocaleString()} left`}
                    </strong>
                    <small>
                      <span className="mono">{product.sku}</span> · Reorder{" "}
                      {product.reorderLevel.toLocaleString()}
                    </small>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="rail-empty">
            {overview.totalProducts > 0
              ? "All active SKUs are above their reorder threshold."
              : canCreateProducts
                ? "Add products to track low and out-of-stock alerts."
                : "No low or out-of-stock alerts in this workspace."}
          </div>
        )}
      </section>

      <section className="rail-section" aria-label="Recent activity">
        <div className="rail-head">
          <h2>Activities</h2>
          {recentMovements.length > 0 && (
            <button type="button" className="text-button" onClick={() => setPage("movements")}>
              View all
            </button>
          )}
        </div>
        {showLoading ? (
          <div className="rail-skeleton-list" aria-hidden="true">
            <div className="cloud-skeleton-line" />
            <div className="cloud-skeleton-line short" />
          </div>
        ) : recentMovements.length > 0 ? (
          <div className="rail-timeline">
            {recentMovements.map((movement) => {
              const { name: productName } = getProductDisplay(data.products, movement.productId);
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
                <button
                  type="button"
                  key={movement.id}
                  className="rail-timeline-item"
                  onClick={() => setPage("movements")}
                >
                  <div className={`rail-timeline-avatar ${movement.type}`}>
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
                  <div className="rail-item-body">
                    <strong>
                      {sign}
                      {Math.abs(movement.quantity).toLocaleString()} {productName}
                    </strong>
                    <small>{dateTime(movement.date)}</small>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="rail-empty">
            Stock receipts, dispatches, and adjustments will appear here.
          </div>
        )}
      </section>

      {!isViewer && canViewDashboardCategories && (
        <section className="rail-section" aria-label="Catalogue categories">
          <div className="rail-head">
            <h2>Categories</h2>
            {canManageCategories && (
              <button type="button" className="text-button" onClick={() => setPage("categories")}>
                Manage
              </button>
            )}
          </div>
          {showLoading ? (
            <div className="rail-skeleton-list" aria-hidden="true">
              <div className="cloud-skeleton-line" />
              <div className="cloud-skeleton-line short" />
            </div>
          ) : categoryItems.length > 0 ? (
            <div className="rail-contacts">
              {categoryItems.map((cat) =>
                canManageCategories ? (
                  <button
                    type="button"
                    key={cat.id}
                    className="rail-contact-item"
                    onClick={() => setPage("categories")}
                  >
                    <span className="rail-contact-avatar" aria-hidden="true">
                      {monogram(cat.name)}
                    </span>
                    <span className="rail-contact-name">{cat.name}</span>
                    <span className="rail-contact-count tabular-nums">
                      {cat.count.toLocaleString()}
                    </span>
                  </button>
                ) : (
                  <div key={cat.id} className="rail-contact-item is-static">
                    <span className="rail-contact-avatar" aria-hidden="true">
                      {monogram(cat.name)}
                    </span>
                    <span className="rail-contact-name">{cat.name}</span>
                    <span className="rail-contact-count tabular-nums">
                      {cat.count.toLocaleString()}
                    </span>
                  </div>
                ),
              )}
            </div>
          ) : (
            <div className="rail-summary-box">
              <div className="rail-summary-row">
                <span>Mode</span>
                <strong>{isLocalDemo ? "Local demo" : "Cloud workspace"}</strong>
              </div>
              <div className="rail-summary-row">
                <span>Currency</span>
                <strong className="mono">{data.settings.currency}</strong>
              </div>
              <div className="rail-summary-row">
                <span>Active SKUs</span>
                <strong className="mono tabular-nums">
                  {overview.totalProducts.toLocaleString()}
                </strong>
              </div>
            </div>
          )}
        </section>
      )}
    </aside>
  );
}
