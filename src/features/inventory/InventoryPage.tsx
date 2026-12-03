import { useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { ExportMenu } from "@/components/ui/ExportMenu";
import { Icon } from "@/components/ui/Icon";
import { Status } from "@/components/ui/Status";
import { StockModal } from "@/features/inventory/StockModal";
import { ProductForm } from "@/features/products/ProductForm";
import { calculateStockOverview, getActiveProducts } from "@/lib/analytics";
import { getCategoryName, monogram } from "@/lib/format";
import { statusClass, stockStatus } from "@/lib/stock";
import type { MovementType, StoreData } from "@/types/inventory";
import type { NotifyFn, ProductDraft, WorkspaceActions } from "@/types/ui";

const DEFAULT_MOVEMENT_TYPES: MovementType[] = ["incoming", "outgoing", "adjustment"];

interface InventoryPageProps {
  data: StoreData;
  actions: Pick<WorkspaceActions, "createProduct" | "recordStockAdjustment">;
  notify: NotifyFn;
  canCreateProducts?: boolean;
  canAdjustStock?: boolean;
  allowedMovementTypes?: MovementType[];
  requireCategory?: boolean;
  allowUncategorized?: boolean;
}

export function InventoryPage({
  data,
  actions,
  notify,
  canCreateProducts = true,
  canAdjustStock = true,
  allowedMovementTypes = DEFAULT_MOVEMENT_TYPES,
  requireCategory = false,
  allowUncategorized = true,
}: InventoryPageProps) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const effectiveCanAdjustStock = canAdjustStock && allowedMovementTypes.length > 0;
  const activeProducts = useMemo(() => getActiveProducts(data.products), [data.products]);
  const selected = selectedId ? (activeProducts.find((p) => p.id === selectedId) ?? null) : null;

  const filtered = useMemo(
    () =>
      activeProducts.filter(
        (product) =>
          (!query ||
            `${product.name} ${product.sku}`.toLowerCase().includes(query.toLowerCase())) &&
          (filter === "all" || statusClass(stockStatus(product)) === filter),
      ),
    [activeProducts, query, filter],
  );

  const saveNewProduct = async (draft: ProductDraft) => {
    const ok = await actions.createProduct(draft);
    if (ok) {
      setCreating(false);
      notify("Product added to the catalogue.");
    }
    return ok;
  };

  const adjust = async (type: MovementType, amount: number, notes: string, target?: number) => {
    if (!selected) return;
    const result = await actions.recordStockAdjustment({
      productId: selected.id,
      type,
      quantity: amount,
      notes,
      target,
    });
    if (!result.ok) {
      return;
    }
    setSelectedId(null);
    notify(`Stock updated to ${result.updatedStock.toLocaleString()} units and movement recorded.`);
  };

  const { totalUnits, lowStock, outOfStock } = useMemo(
    () => calculateStockOverview(activeProducts),
    [activeProducts],
  );
  const low = lowStock.length;
  const out = outOfStock.length;

  return (
    <>
      <PageHeader page="inventory" action={<ExportMenu data={data} notify={notify} />} />
      <div className="inventory-summary">
        <button
          type="button"
          className={filter === "all" ? "active" : ""}
          onClick={() => setFilter("all")}
        >
          <span>All inventory</span>
          <strong className="tabular-nums">{totalUnits.toLocaleString()}</strong>
          <small>units on hand</small>
        </button>
        <button
          type="button"
          className={filter === "low-stock" ? "active" : ""}
          onClick={() => setFilter("low-stock")}
        >
          <span>Low stock</span>
          <strong className="tabular-nums">{low.toLocaleString()}</strong>
          <small>products to review</small>
        </button>
        <button
          type="button"
          className={filter === "out-of-stock" ? "active" : ""}
          onClick={() => setFilter("out-of-stock")}
        >
          <span>Out of stock</span>
          <strong className="tabular-nums">{out.toLocaleString()}</strong>
          <small>products unavailable</small>
        </button>
      </div>
      <section className="table-panel">
        <div className="toolbar">
          <div className="search">
            <Icon name="search" />
            <input
              aria-label="Search inventory"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search inventory"
            />
          </div>
          <span className="toolbar-note">
            {effectiveCanAdjustStock
              ? "Select a product to record a stock change"
              : "Read-only stock availability across permitted products"}
          </span>
        </div>
        {filtered.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th className="num-col">Available</th>
                  <th className="num-col">Reorder level</th>
                  <th>Stock position</th>
                  <th>Status</th>
                  {effectiveCanAdjustStock && <th />}
                </tr>
              </thead>
              <tbody>
                {filtered.map((product) => {
                  const pct = Math.round(
                    Math.min(
                      100,
                      Math.max(0, (product.quantity / Math.max(product.reorderLevel * 2, 1)) * 100),
                    ),
                  );
                  const stateClass = statusClass(stockStatus(product));
                  return (
                    <tr key={product.id}>
                      <td>
                        <div className="product-cell">
                          <div className="product-monogram">{monogram(product.name)}</div>
                          <span>
                            <strong>{product.name}</strong>
                            <small>{product.sku}</small>
                          </span>
                        </div>
                      </td>
                      <td>{getCategoryName(data.categories, product.categoryId)}</td>
                      <td className="num-col quantity-cell tabular-nums">
                        {product.quantity.toLocaleString()}
                      </td>
                      <td className="num-col mono tabular-nums">
                        {product.reorderLevel.toLocaleString()}
                      </td>
                      <td>
                        <div
                          className="stock-bar"
                          role="progressbar"
                          aria-label={`${product.name} stock level relative to reorder threshold`}
                          aria-valuenow={pct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <i className={stateClass} style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td>
                        <Status product={product} />
                      </td>
                      {effectiveCanAdjustStock && (
                        <td>
                          <Button variant="secondary" onClick={() => setSelectedId(product.id)}>
                            Update stock
                          </Button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={activeProducts.length ? "No matching inventory items" : "No inventory items yet"}
            text={
              activeProducts.length
                ? "Try adjusting your search or selecting a different stock filter."
                : canCreateProducts
                  ? "Add your first product to monitor stock levels and record quantity changes."
                  : "No inventory items are available in this workspace yet."
            }
            action={
              !activeProducts.length && canCreateProducts ? (
                <Button icon="plus" onClick={() => setCreating(true)}>
                  Add product
                </Button>
              ) : undefined
            }
          />
        )}
      </section>
      {selected && effectiveCanAdjustStock && (
        <StockModal
          product={selected}
          allowedTypes={allowedMovementTypes}
          onClose={() => setSelectedId(null)}
          onSave={adjust}
        />
      )}
      {creating && canCreateProducts && (
        <ProductForm
          key="inventory-new"
          categories={data.categories}
          products={data.products}
          requireCategory={requireCategory}
          allowUncategorized={allowUncategorized}
          onSave={saveNewProduct}
          onClose={() => setCreating(false)}
        />
      )}
    </>
  );
}
