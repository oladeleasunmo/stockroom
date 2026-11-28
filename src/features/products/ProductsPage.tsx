import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { Status } from "@/components/ui/Status";
import { ProductForm } from "@/features/products/ProductForm";
import { date, getCategoryName, money, monogram } from "@/lib/format";
import { statusClass, stockStatus } from "@/lib/stock";
import { createProduct, deleteProduct, updateProduct } from "@/lib/workspaceMutations";
import type { Category, Product, StoreData } from "@/types/inventory";
import type { NotifyFn, ProductDraft } from "@/types/ui";

interface ProductDetailProps {
  product: Product;
  category?: Category;
  currency: string;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}

function ProductDetail({
  product,
  category,
  currency,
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
          <dd>{product.quantity} units</dd>
        </div>
        <div>
          <dt>Unit cost</dt>
          <dd>{money(product.unitCost, currency)}</dd>
        </div>
        <div>
          <dt>Selling price</dt>
          <dd>{money(product.sellingPrice, currency)}</dd>
        </div>
        <div>
          <dt>Reorder level</dt>
          <dd>{product.reorderLevel} units</dd>
        </div>
        <div>
          <dt>Updated</dt>
          <dd>{date(product.updatedAt)}</dd>
        </div>
      </dl>
      <div className="detail-description">
        <span>Description</span>
        <p>{product.description}</p>
      </div>
      <footer className="modal-actions">
        <Button variant="danger" icon="trash" onClick={onDelete}>
          Delete
        </Button>
        <span />
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
        <Button icon="edit" onClick={onEdit}>
          Edit product
        </Button>
      </footer>
    </Modal>
  );
}

interface ProductsPageProps {
  data: StoreData;
  setData: Dispatch<SetStateAction<StoreData>>;
  notify: NotifyFn;
}

export function ProductsPage({ data, setData, notify }: ProductsPageProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("updated");
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<
    | { type: "detail"; productId: string }
    | { type: "create" }
    | { type: "edit"; productId: string }
    | { type: "delete"; productId: string }
    | null
  >(null);

  const perPage = 8;

  const filtered = useMemo(
    () =>
      data.products
        .filter(
          (product) =>
            (!query ||
              `${product.name} ${product.sku}`.toLowerCase().includes(query.toLowerCase())) &&
            (category === "all" || product.categoryId === category) &&
            (status === "all" || statusClass(stockStatus(product)) === status),
        )
        .sort((a, b) =>
          sort === "name"
            ? a.name.localeCompare(b.name)
            : sort === "quantity"
              ? a.quantity - b.quantity
              : +new Date(b.updatedAt) - +new Date(a.updatedAt),
        ),
    [data.products, query, category, status, sort],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  const currentPage = Math.min(page, totalPages);

  useEffect(() => setPage(1), [query, category, status]);
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const visible = filtered.slice((currentPage - 1) * perPage, currentPage * perPage);
  const activeProduct =
    dialog && dialog.type !== "create"
      ? (data.products.find((p) => p.id === dialog.productId) ?? null)
      : null;

  const save = (draft: ProductDraft) => {
    const isNew = dialog?.type === "create";
    const editingId = dialog?.type === "edit" ? dialog.productId : null;
    setData((current) =>
      isNew
        ? createProduct(current, draft)
        : editingId
          ? updateProduct(current, editingId, draft)
          : current,
    );
    setDialog(null);
    notify(isNew ? "Product added to the catalogue." : "Product changes saved.");
  };

  const remove = () => {
    if (dialog?.type !== "delete") return;
    const targetId = dialog.productId;
    setData((current) => deleteProduct(current, targetId));
    setDialog(null);
    notify("Product deleted from the workspace.");
  };

  return (
    <>
      <PageHeader
        page="products"
        action={
          <Button icon="plus" onClick={() => setDialog({ type: "create" })}>
            Add product
          </Button>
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
                    <th>Unit cost</th>
                    <th>Selling price</th>
                    <th>Available</th>
                    <th>Status</th>
                    <th>Last updated</th>
                    <th />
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
                      <td>{money(product.unitCost, data.settings.currency)}</td>
                      <td>{money(product.sellingPrice, data.settings.currency)}</td>
                      <td>
                        <strong>{product.quantity}</strong>
                      </td>
                      <td>
                        <Status product={product} />
                      </td>
                      <td>{date(product.updatedAt)}</td>
                      <td>
                        <div className="row-actions">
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
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDialog({ type: "delete", productId: product.id });
                            }}
                            onKeyDown={(e) => e.stopPropagation()}
                            aria-label={`Delete ${product.name}`}
                          >
                            <Icon name="trash" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <span>
                Showing {(currentPage - 1) * perPage + 1}–
                {Math.min(currentPage * perPage, filtered.length)} of {filtered.length}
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
            title={data.products.length ? "No products found" : "No products yet"}
            text={
              data.products.length
                ? "Try adjusting your search or filters."
                : "Add your first product to start building your catalogue."
            }
          />
        )}
      </section>
      {(dialog?.type === "create" || (dialog?.type === "edit" && activeProduct)) && (
        <ProductForm
          key={dialog.type === "edit" && activeProduct ? activeProduct.id : "new"}
          product={dialog.type === "edit" && activeProduct ? activeProduct : undefined}
          categories={data.categories}
          products={data.products}
          onSave={save}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === "detail" && activeProduct && (
        <ProductDetail
          product={activeProduct}
          category={data.categories.find((c) => c.id === activeProduct.categoryId)}
          currency={data.settings.currency}
          onEdit={() => setDialog({ type: "edit", productId: activeProduct.id })}
          onDelete={() => setDialog({ type: "delete", productId: activeProduct.id })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === "delete" && activeProduct && (
        <Modal
          title="Delete product?"
          subtitle="This removes the product and its movement history from this workspace."
          onClose={() => setDialog(null)}
        >
          <div className="confirm-copy">
            <strong>{activeProduct.name}</strong>
            <p>This action cannot be undone.</p>
          </div>
          <footer className="modal-actions">
            <span />
            <Button variant="secondary" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={remove}>
              Delete product
            </Button>
          </footer>
        </Modal>
      )}
    </>
  );
}
