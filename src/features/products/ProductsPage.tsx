import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { Status } from "@/components/ui/Status";
import { ProductForm } from "@/features/products/ProductForm";
import { getActiveProducts } from "@/lib/analytics";
import { date, getCategoryName, money, monogram } from "@/lib/format";
import { statusClass, stockStatus } from "@/lib/stock";
import type { Category, Product, StoreData } from "@/types/inventory";
import type { NotifyFn, ProductDraft, WorkspaceActions } from "@/types/ui";

interface ProductDetailProps {
  product: Product;
  category?: Category;
  currency: string;
  isCloudMode?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}

function ProductDetail({
  product,
  category,
  currency,
  isCloudMode = false,
  canEdit = true,
  canDelete = true,
  onEdit,
  onDelete,
  onClose,
}: ProductDetailProps) {
  return (
    <Modal title="Product details" onClose={onClose}>
      <div className="detail-hero">
        <div className="product-monogram large">{monogram(product.name)}</div>
        <div>
          <h3>{product.name}</h3>
          <p>{product.sku}</p>
          <Status product={product} />
        </div>
      </div>
      <dl className="details">
        <div>
          <dt>Category</dt>
          <dd>{category?.name ?? "Uncategorized"}</dd>
        </div>
        <div>
          <dt>Available</dt>
          <dd className="tabular-nums">{product.quantity.toLocaleString()} units</dd>
        </div>
        <div>
          <dt>Unit cost</dt>
          <dd className="tabular-nums">{money(product.unitCost, currency)}</dd>
        </div>
        <div>
          <dt>Selling price</dt>
          <dd className="tabular-nums">{money(product.sellingPrice, currency)}</dd>
        </div>
        <div>
          <dt>Reorder level</dt>
          <dd className="tabular-nums">{product.reorderLevel.toLocaleString()} units</dd>
        </div>
        <div>
          <dt>Updated</dt>
          <dd>{date(product.updatedAt)}</dd>
        </div>
      </dl>
      <div className="detail-description">
        <span>Description</span>
        <p>{product.description || "No description provided."}</p>
      </div>
      <footer className="modal-actions">
        {canDelete && (
          <Button variant="danger" icon="trash" onClick={onDelete}>
            {isCloudMode ? "Archive" : "Delete"}
          </Button>
        )}
        <span />
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
        {canEdit && (
          <Button icon="edit" onClick={onEdit}>
            Edit product
          </Button>
        )}
      </footer>
    </Modal>
  );
}

interface ProductsPageProps {
  data: StoreData;
  actions: Pick<WorkspaceActions, "createProduct" | "updateProduct" | "deleteProduct">;
  isCloudMode?: boolean;
  notify: NotifyFn;
  canCreateProducts?: boolean;
  canEditProducts?: boolean;
  canArchiveProducts?: boolean;
  requireCategory?: boolean;
  allowUncategorized?: boolean;
}

export function ProductsPage({
  data,
  actions,
  isCloudMode = false,
  notify,
  canCreateProducts = true,
  canEditProducts = true,
  canArchiveProducts = true,
  requireCategory = false,
  allowUncategorized = true,
}: ProductsPageProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("updated");
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState(false);
  const [dialog, setDialog] = useState<
    | { type: "detail"; productId: string }
    | { type: "create" }
    | { type: "edit"; productId: string }
    | { type: "delete"; productId: string }
    | null
  >(null);

  const perPage = 8;

  const activeProducts = useMemo(() => getActiveProducts(data.products), [data.products]);
  const hasUncategorized = useMemo(
    () => activeProducts.some((p) => !p.categoryId),
    [activeProducts],
  );

  const filtered = useMemo(
    () =>
      activeProducts
        .filter(
          (product) =>
            (!query ||
              `${product.name} ${product.sku}`.toLowerCase().includes(query.toLowerCase())) &&
            (category === "all" ||
              (category === "__uncategorized__"
                ? !product.categoryId
                : product.categoryId === category)) &&
            (status === "all" || statusClass(stockStatus(product)) === status),
        )
        .sort((a, b) =>
          sort === "name"
            ? a.name.localeCompare(b.name)
            : sort === "quantity"
              ? a.quantity - b.quantity
              : +new Date(b.updatedAt) - +new Date(a.updatedAt),
        ),
    [activeProducts, query, category, status, sort],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  const currentPage = Math.min(page, totalPages);

  useEffect(() => setPage(1), [query, category, status, sort]);
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const showRowActions = canEditProducts || canArchiveProducts;
  const visible = filtered.slice((currentPage - 1) * perPage, currentPage * perPage);
  const activeProduct =
    dialog && dialog.type !== "create"
      ? (activeProducts.find((p) => p.id === dialog.productId) ?? null)
      : null;

  const save = async (draft: ProductDraft) => {
    const isNew = dialog?.type === "create";
    const editingId = dialog?.type === "edit" ? dialog.productId : null;
    const ok = isNew
      ? await actions.createProduct(draft)
      : editingId
        ? await actions.updateProduct(editingId, draft)
        : false;
    if (ok) {
      setDialog(null);
      notify(isNew ? "Product added to the catalogue." : "Product changes saved.");
    }
    return ok;
  };

  const remove = async () => {
    if (dialog?.type !== "delete" || deleting) return;
    const targetId = dialog.productId;
    setDeleting(true);
    try {
      const ok = await actions.deleteProduct(targetId);
      if (ok) {
        setDialog(null);
        notify(
          isCloudMode
            ? "Product archived in this workspace."
            : "Product deleted from the workspace.",
        );
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <PageHeader
        page="products"
        action={
          canCreateProducts ? (
            <Button icon="plus" onClick={() => setDialog({ type: "create" })}>
              Add product
            </Button>
          ) : undefined
        }
      />
      <section className="table-panel">
        <div className="toolbar">
          <div className="search">
            <Icon name="search" />
            <input
              aria-label="Search products"
              placeholder="Search products or SKU"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <select
            aria-label="Category filter"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="all">All categories</option>
            {data.categories.map((item) => (
              <option value={item.id} key={item.id}>
                {item.name}
              </option>
            ))}
            {hasUncategorized && <option value="__uncategorized__">Uncategorized</option>}
          </select>
          <select
            aria-label="Stock filter"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="all">All stock states</option>
            <option value="in-stock">In stock</option>
            <option value="low-stock">Low stock</option>
            <option value="out-of-stock">Out of stock</option>
          </select>
          <select aria-label="Sort products" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="updated">Recently updated</option>
            <option value="name">Product name</option>
            <option value="quantity">Quantity: low first</option>
          </select>
        </div>
        {visible.length ? (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th className="num-col">Unit cost</th>
                    <th className="num-col">Selling price</th>
                    <th className="num-col">Available</th>
                    <th>Status</th>
                    <th>Last updated</th>
                    {showRowActions && <th />}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((product) => (
                    <tr
                      key={product.id}
                      tabIndex={0}
                      aria-label={`View details for ${product.name}`}
                      onClick={() => setDialog({ type: "detail", productId: product.id })}
                      onKeyDown={(e) => {
                        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          setDialog({ type: "detail", productId: product.id });
                        }
                      }}
                    >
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
                      <td className="num-col tabular-nums">
                        {money(product.unitCost, data.settings.currency)}
                      </td>
                      <td className="num-col tabular-nums">
                        {money(product.sellingPrice, data.settings.currency)}
                      </td>
                      <td className="num-col mono tabular-nums">
                        <strong>{product.quantity.toLocaleString()}</strong>
                      </td>
                      <td>
                        <Status product={product} />
                      </td>
                      <td className="tabular-nums">{date(product.updatedAt)}</td>
                      {showRowActions && (
                        <td>
                          <div className="row-actions">
                            {canEditProducts && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDialog({ type: "edit", productId: product.id });
                                }}
                                onKeyDown={(e) => e.stopPropagation()}
                                aria-label={`Edit ${product.name}`}
                              >
                                <Icon name="edit" />
                              </button>
                            )}
                            {canArchiveProducts && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDialog({ type: "delete", productId: product.id });
                                }}
                                onKeyDown={(e) => e.stopPropagation()}
                                aria-label={`${isCloudMode ? "Archive" : "Delete"} ${product.name}`}
                              >
                                <Icon name="trash" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <span>
                Showing {((currentPage - 1) * perPage + 1).toLocaleString()}–
                {Math.min(currentPage * perPage, filtered.length).toLocaleString()} of{" "}
                {filtered.length.toLocaleString()}
              </span>
              <div>
                <Button
                  variant="secondary"
                  disabled={currentPage === 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <span>
                  {currentPage} / {totalPages}
                </span>
                <Button
                  variant="secondary"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        ) : (
          <Empty
            title={activeProducts.length ? "No products found" : "No products yet"}
            text={
              activeProducts.length
                ? "Try adjusting your search or filters."
                : canCreateProducts
                  ? "Add your first product to start building your catalogue."
                  : "No products are available in this workspace yet."
            }
          />
        )}
      </section>
      {((dialog?.type === "create" && canCreateProducts) ||
        (dialog?.type === "edit" && activeProduct && canEditProducts)) && (
        <ProductForm
          key={dialog.type === "edit" && activeProduct ? activeProduct.id : "new"}
          product={dialog.type === "edit" && activeProduct ? activeProduct : undefined}
          categories={data.categories}
          products={data.products}
          requireCategory={requireCategory}
          allowUncategorized={allowUncategorized}
          onSave={save}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === "detail" && activeProduct && (
        <ProductDetail
          product={activeProduct}
          category={data.categories.find((c) => c.id === activeProduct.categoryId)}
          currency={data.settings.currency}
          isCloudMode={isCloudMode}
          canEdit={canEditProducts}
          canDelete={canArchiveProducts}
          onEdit={() => setDialog({ type: "edit", productId: activeProduct.id })}
          onDelete={() => setDialog({ type: "delete", productId: activeProduct.id })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === "delete" && activeProduct && canArchiveProducts && (
        <Modal
          title={isCloudMode ? "Archive product?" : "Delete product?"}
          subtitle={
            isCloudMode
              ? "This removes the product from the active catalogue while preserving movement history."
              : "This removes the product and its movement history from this workspace."
          }
          onClose={() => {
            if (!deleting) setDialog(null);
          }}
        >
          <div className="confirm-copy">
            <strong>{activeProduct.name}</strong>
            <p>
              {isCloudMode
                ? "Archived products are hidden from active workspace inventory."
                : "This action cannot be undone."}
            </p>
          </div>
          <footer className="modal-actions">
            <span />
            <Button variant="secondary" disabled={deleting} onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button variant="danger" disabled={deleting} onClick={() => void remove()}>
              {deleting ? "Removing…" : isCloudMode ? "Archive product" : "Delete product"}
            </Button>
          </footer>
        </Modal>
      )}
    </>
  );
}
