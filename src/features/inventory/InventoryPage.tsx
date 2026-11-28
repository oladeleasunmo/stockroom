import { useState, type Dispatch, type SetStateAction } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { ExportMenu } from "@/components/ui/ExportMenu";
import { Icon } from "@/components/ui/Icon";
import { Status } from "@/components/ui/Status";
import { StockModal } from "@/features/inventory/StockModal";
import { ProductForm } from "@/features/products/ProductForm";
import { calculateStockOverview } from "@/lib/analytics";
import { getCategoryName, monogram } from "@/lib/format";
import { statusClass, stockStatus } from "@/lib/stock";
import { createProduct, recordStockAdjustment } from "@/lib/workspaceMutations";
import type { MovementType, StoreData } from "@/types/inventory";
import type { NotifyFn, ProductDraft } from "@/types/ui";

interface InventoryPageProps {
  data: StoreData;
  setData: Dispatch<SetStateAction<StoreData>>;
  notify: NotifyFn;
}

export function InventoryPage({ data, setData, notify }: InventoryPageProps) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const selected = selectedId ? (data.products.find((p) => p.id === selectedId) ?? null) : null;

  const filtered = data.products.filter(
    (product) =>
      (!query || `${product.name} ${product.sku}`.toLowerCase().includes(query.toLowerCase())) &&
      (filter === "all" || statusClass(stockStatus(product)) === filter),
  );

  const saveNewProduct = (draft: ProductDraft) => {
    setData((current) => createProduct(current, draft));
    setCreating(false);
    notify("Product added to the catalogue.");
  };

  const adjust = (type: MovementType, amount: number, notes: string, target?: number) => {
    if (!selected) return;
    const result = recordStockAdjustment(data, {
      productId: selected.id,
      type,
      quantity: amount,
      notes,
      target,
    });
    if (!result.ok) {
      notify(result.error, "error");
      return;
    }
    setData(result.data);
    setSelectedId(null);
    notify(`Stock updated to ${result.updatedStock} units and movement recorded.`);
  };

  const { totalUnits, lowStock, outOfStock } = calculateStockOverview(data.products);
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
          <strong>{totalUnits}</strong>
          <small>units on hand</small>
        </button>
        <button
          type="button"
          className={filter === "low-stock" ? "active" : ""}
          onClick={() => setFilter("low-stock")}
        >
          <span>Low stock</span>
          <strong>{low}</strong>
          <small>products to review</small>
        </button>
        <button
          type="button"
          className={filter === "out-of-stock" ? "active" : ""}
          onClick={() => setFilter("out-of-stock")}
        >
          <span>Out of stock</span>
          <strong>{out}</strong>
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
          <span className="toolbar-note">Select a product to record a stock change</span>
        </div>
        {filtered.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th>Available</th>
                  <th>Reorder level</th>
                  <th>Stock position</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((product) => (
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
                    <td className="quantity-cell">{product.quantity}</td>
                    <td>{product.reorderLevel}</td>
                    <td>
                      <div className="stock-bar">
                        <i
                          style={{
                            width: `${Math.min(100, Math.max(0, (product.quantity / Math.max(product.reorderLevel * 2, 1)) * 100))}%`,
                          }}
                        />
                      </div>
                    </td>
                    <td>
                      <Status product={product} />
                    </td>
                    <td>
                      <Button variant="secondary" onClick={() => setSelectedId(product.id)}>
                        Update stock
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={data.products.length ? "No matching inventory items" : "No inventory items yet"}
            text={
              data.products.length
                ? "Try adjusting your search or selecting a different stock filter."
                : "Add your first product to monitor stock levels and record quantity changes."
            }
            action={
              !data.products.length ? (
                <Button icon="plus" onClick={() => setCreating(true)}>
                  Add product
                </Button>
              ) : undefined
            }
          />
        )}
      </section>
      {selected && (
        <StockModal product={selected} onClose={() => setSelectedId(null)} onSave={adjust} />
      )}
      {creating && (
        <ProductForm
          key="inventory-new"
          categories={data.categories}
          products={data.products}
          onSave={saveNewProduct}
          onClose={() => setCreating(false)}
        />
      )}
    </>
  );
}
