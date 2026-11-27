import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  initialData,
  type Category,
  type MovementType,
  type Product,
  type Settings,
  type StockMovement,
  type StoreData,
} from "./data";
import { Icon } from "./icons";

type Page =
  | "overview"
  | "products"
  | "inventory"
  | "categories"
  | "movements"
  | "reports"
  | "settings";
type Toast = { id: number; message: string; tone: "success" | "error" };

const nav: Array<{ id: Page; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "products", label: "Products" },
  { id: "inventory", label: "Inventory" },
  { id: "categories", label: "Categories" },
  { id: "movements", label: "Stock Movements" },
  { id: "reports", label: "Reports" },
  { id: "settings", label: "Settings" },
];

const descriptions: Record<Page, string> = {
  overview: "A clear view of your inventory position.",
  products: "Manage your catalogue, pricing and product details.",
  inventory: "Monitor stock levels and record quantity changes.",
  categories: "Keep the catalogue structured and easy to navigate.",
  movements: "A complete chronological record of stock activity.",
  reports: "Understand valuation, movement and stock health.",
  settings: "Manage your workspace, profile and preferences.",
};

const storageKey = "stockroom-demo-v1";
const money = (value: number, currency = "GBP") =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 2 }).format(
    value,
  );
const date = (value: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(value),
  );
const dateTime = (value: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
const stockStatus = (product: Product) =>
  product.quantity === 0
    ? "Out of stock"
    : product.quantity <= product.reorderLevel
      ? "Low stock"
      : "In stock";
const statusClass = (status: string) => status.toLowerCase().replaceAll(" ", "-");

function useStore() {
  const [data, setData] = useState<StoreData>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved ? JSON.parse(saved) : initialData;
    } catch {
      return initialData;
    }
  });
  useEffect(() => localStorage.setItem(storageKey, JSON.stringify(data)), [data]);
  return [data, setData] as const;
}

function Button({
  children,
  variant = "primary",
  icon,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  icon?: string;
}) {
  return (
    <button className={`button ${variant}`} {...props}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {error && <small className="field-error">{error}</small>}
    </label>
  );
}

function Status({ product }: { product: Product }) {
  const value = stockStatus(product);
  return (
    <span className={`status ${statusClass(value)}`}>
      <i />
      {value}
    </span>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="empty">
      <div className="empty-mark">S</div>
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  );
}

function Modal({
  title,
  subtitle,
  onClose,
  children,
  size = "normal",
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  size?: "normal" | "wide";
}) {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section className={`modal ${size}`} role="dialog" aria-modal="true">
        <header>
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

function PageHeader({ page, action }: { page: Page; action?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{nav.find((item) => item.id === page)?.label}</h1>
        <p>{descriptions[page]}</p>
      </div>
      {action}
    </header>
  );
}

function Metric({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  tone?: string;
}) {
  return (
    <article className="metric">
      <div className={`metric-glyph ${tone || ""}`}>
        <span />
      </div>
      <div>
        <p>{label}</p>
        <strong>{value}</strong>
        <small>{note}</small>
      </div>
    </article>
  );
}

function Overview({ data, setPage }: { data: StoreData; setPage: (page: Page) => void }) {
  const { products, categories, movements, settings } = data;
  const value = products.reduce((sum, product) => sum + product.unitCost * product.quantity, 0);
  const low = products.filter(
    (product) => product.quantity > 0 && product.quantity <= product.reorderLevel,
  );
  const out = products.filter((product) => product.quantity === 0);
  const categoryValues = categories
    .map((category) => ({
      ...category,
      value: products
        .filter((p) => p.categoryId === category.id)
        .reduce((sum, p) => sum + p.unitCost * p.quantity, 0),
    }))
    .sort((a, b) => b.value - a.value);
  const maxCategory = Math.max(...categoryValues.map((category) => category.value));
  const trend = [0.84, 0.89, 0.87, 0.93, 0.91, 0.96, 1].map((ratio) => value * ratio);
  return (
    <>
      <PageHeader
        page="overview"
        action={
          <Button icon="plus" onClick={() => setPage("products")}>
            Add product
          </Button>
        }
      />
      <section className="metrics">
        <Metric
          label="Total products"
          value={String(products.length)}
          note={`${products.filter((p) => p.quantity > 0).length} currently available`}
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
              <h2>Inventory value trend</h2>
              <p>Estimated value over the last seven periods</p>
            </div>
            <span className="subtle-tag">Last 7 months</span>
          </div>
          <div className="value-label">
            <strong>{money(value, settings.currency)}</strong>
            <span>+8.4% period change</span>
          </div>
          <div className="line-chart" aria-label="Inventory value trend">
            <svg viewBox="0 0 700 180" preserveAspectRatio="none">
              <defs>
                <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor="#1b59f8" stopOpacity=".18" />
                  <stop offset="1" stopColor="#1b59f8" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path className="gridline" d="M0 25H700M0 75H700M0 125H700M0 175H700" />
              <path
                className="area"
                d={`M0,${180 - (trend[0] / value) * 130} ${trend.map((v, i) => `L${i * 116.6},${180 - (v / value) * 130}`).join(" ")} L700,180 L0,180Z`}
              />
              <path
                className="trend-line"
                d={`M0,${180 - (trend[0] / value) * 130} ${trend.map((v, i) => `L${i * 116.6},${180 - (v / value) * 130}`).join(" ")}`}
              />
            </svg>
            <div className="axis">
              <span>Nov</span>
              <span>Dec</span>
              <span>Jan</span>
              <span>Feb</span>
              <span>Mar</span>
              <span>Apr</span>
              <span>May</span>
            </div>
          </div>
        </section>
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Value by category</h2>
              <p>Cost value distribution</p>
            </div>
          </div>
          <div className="distribution">
            {categoryValues.map((category, index) => (
              <div className="distribution-row" key={category.id}>
                <div>
                  <span>
                    <i
                      style={{
                        background: [
                          "#1b59f8",
                          "#39cf98",
                          "#f3a73a",
                          "#7459d9",
                          "#ee6676",
                          "#58a6a6",
                        ][index],
                      }}
                    />
                    {category.name}
                  </span>
                  <strong>{money(category.value, settings.currency)}</strong>
                </div>
                <div className="progress">
                  <i
                    style={{
                      width: `${(category.value / maxCategory) * 100}%`,
                      background: [
                        "#1b59f8",
                        "#39cf98",
                        "#f3a73a",
                        "#7459d9",
                        "#ee6676",
                        "#58a6a6",
                      ][index],
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
        <section className="panel attention">
          <div className="panel-head">
            <div>
              <h2>Needs attention</h2>
              <p>Products at or below reorder level</p>
            </div>
            <button className="text-button" onClick={() => setPage("inventory")}>
              View inventory <Icon name="chevron" />
            </button>
          </div>
          <div className="attention-list">
            {[...out, ...low].slice(0, 5).map((product) => (
              <button key={product.id} onClick={() => setPage("inventory")}>
                <div className="product-monogram">{product.name.slice(0, 2).toUpperCase()}</div>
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
        </section>
        <section className="panel recent">
          <div className="panel-head">
            <div>
              <h2>Recent movements</h2>
              <p>Latest inventory activity</p>
            </div>
            <button className="text-button" onClick={() => setPage("movements")}>
              View all <Icon name="chevron" />
            </button>
          </div>
          <div className="movement-compact">
            {movements.slice(0, 5).map((movement) => {
              const product = products.find((p) => p.id === movement.productId)!;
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
                    <strong>{product.name}</strong>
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
        </section>
      </div>
    </>
  );
}

type ProductDraft = Omit<Product, "id" | "createdAt" | "updatedAt">;
const blankProduct: ProductDraft = {
  name: "",
  sku: "",
  categoryId: "",
  description: "",
  unitCost: 0,
  sellingPrice: 0,
  quantity: 0,
  reorderLevel: 0,
};

function ProductForm({
  product,
  categories,
  products,
  onSave,
  onClose,
}: {
  product?: Product;
  categories: Category[];
  products: Product[];
  onSave: (draft: ProductDraft) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<ProductDraft>(
    product
      ? {
          name: product.name,
          sku: product.sku,
          categoryId: product.categoryId,
          description: product.description,
          unitCost: product.unitCost,
          sellingPrice: product.sellingPrice,
          quantity: product.quantity,
          reorderLevel: product.reorderLevel,
        }
      : { ...blankProduct, categoryId: categories[0]?.id || "" },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const update = (key: keyof ProductDraft, value: string | number) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!draft.name.trim()) next.name = "Enter a product name.";
    if (!draft.sku.trim()) next.sku = "Enter a SKU.";
    else if (
      products.some(
        (item) => item.sku.toLowerCase() === draft.sku.toLowerCase() && item.id !== product?.id,
      )
    )
      next.sku = "This SKU is already in use.";
    if (!draft.categoryId) next.categoryId = "Select a category.";
    if (draft.unitCost < 0 || draft.sellingPrice < 0) next.pricing = "Prices cannot be negative.";
    if (draft.quantity < 0 || draft.reorderLevel < 0)
      next.stock = "Stock values cannot be negative.";
    setErrors(next);
    if (!Object.keys(next).length)
      onSave({ ...draft, name: draft.name.trim(), sku: draft.sku.trim().toUpperCase() });
  };
  return (
    <Modal
      title={product ? "Edit product" : "Add product"}
      subtitle="Product details are stored locally in this demo."
      onClose={onClose}
      size="wide"
    >
      <form onSubmit={submit} className="modal-form">
        <div className="form-grid">
          <Field label="Product name" error={errors.name}>
            <input
              value={draft.name}
              onChange={(e) => update("name", e.target.value)}
              placeholder="e.g. Shipping Box — Large"
              autoFocus
            />
          </Field>
          <Field label="SKU" error={errors.sku}>
            <input
              value={draft.sku}
              onChange={(e) => update("sku", e.target.value)}
              placeholder="e.g. PKG-1201"
            />
          </Field>
          <Field label="Category" error={errors.categoryId}>
            <select value={draft.categoryId} onChange={(e) => update("categoryId", e.target.value)}>
              {categories.map((category) => (
                <option value={category.id} key={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Reorder level" error={errors.stock}>
            <input
              type="number"
              min="0"
              value={draft.reorderLevel}
              onChange={(e) => update("reorderLevel", Number(e.target.value))}
            />
          </Field>
          <Field label="Unit cost" error={errors.pricing}>
            <input
              type="number"
              min="0"
              step=".01"
              value={draft.unitCost}
              onChange={(e) => update("unitCost", Number(e.target.value))}
            />
          </Field>
          <Field label="Selling price">
            <input
              type="number"
              min="0"
              step=".01"
              value={draft.sellingPrice}
              onChange={(e) => update("sellingPrice", Number(e.target.value))}
            />
          </Field>
          <Field label="Available quantity" error={errors.stock}>
            <input
              type="number"
              min="0"
              value={draft.quantity}
              onChange={(e) => update("quantity", Number(e.target.value))}
              disabled={Boolean(product)}
            />
          </Field>
          <Field label="Description">
            <textarea
              value={draft.description}
              onChange={(e) => update("description", e.target.value)}
              placeholder="Short product description"
            />
          </Field>
        </div>
        <footer>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">{product ? "Save changes" : "Add product"}</Button>
        </footer>
      </form>
    </Modal>
  );
}

function ProductDetail({
  product,
  category,
  currency,
  onEdit,
  onDelete,
  onClose,
}: {
  product: Product;
  category?: Category;
  currency: string;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <Modal title="Product details" onClose={onClose}>
      <div className="detail-hero">
        <div className="product-monogram large">{product.name.slice(0, 2).toUpperCase()}</div>
        <div>
          <h3>{product.name}</h3>
          <p>{product.sku}</p>
          <Status product={product} />
        </div>
      </div>
      <dl className="details">
        <div>
          <dt>Category</dt>
          <dd>{category?.name}</dd>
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

function ProductsPage({
  data,
  setData,
  notify,
}: {
  data: StoreData;
  setData: React.Dispatch<React.SetStateAction<StoreData>>;
  notify: (message: string, tone?: "success" | "error") => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("updated");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [detail, setDetail] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState<Product | null>(null);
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
  useEffect(() => setPage(1), [query, category, status]);
  const visible = filtered.slice((page - 1) * perPage, page * perPage);
  const save = (draft: ProductDraft) => {
    const now = new Date().toISOString();
    setData((current) =>
      editing === "new"
        ? {
            ...current,
            products: [
              { ...draft, id: `prod-${Date.now()}`, createdAt: now, updatedAt: now },
              ...current.products,
            ],
          }
        : {
            ...current,
            products: current.products.map((product) =>
              product.id === (editing as Product).id
                ? { ...product, ...draft, updatedAt: now }
                : product,
            ),
          },
    );
    setEditing(null);
    setDetail(null);
    notify(
      editing === "new"
        ? "Product added to the local catalogue."
        : "Product changes saved locally.",
    );
  };
  const remove = () => {
    if (!deleting) return;
    setData((current) => ({
      ...current,
      products: current.products.filter((product) => product.id !== deleting.id),
      movements: current.movements.filter((movement) => movement.productId !== deleting.id),
    }));
    setDeleting(null);
    setDetail(null);
    notify("Product deleted from the local demo.");
  };
  return (
    <>
      <PageHeader
        page="products"
        action={
          <Button icon="plus" onClick={() => setEditing("new")}>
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
                    <tr key={product.id} onClick={() => setDetail(product)}>
                      <td>
                        <div className="product-cell">
                          <div className="product-monogram">
                            {product.name.slice(0, 2).toUpperCase()}
                          </div>
                          <span>
                            <strong>{product.name}</strong>
                            <small>{product.sku}</small>
                          </span>
                        </div>
                      </td>
                      <td>
                        {data.categories.find((item) => item.id === product.categoryId)?.name}
                      </td>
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
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditing(product);
                            }}
                            aria-label={`Edit ${product.name}`}
                          >
                            <Icon name="edit" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleting(product);
                            }}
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
                Showing {(page - 1) * perPage + 1}–{Math.min(page * perPage, filtered.length)} of{" "}
                {filtered.length}
              </span>
              <div>
                <Button
                  variant="secondary"
                  disabled={page === 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <span>
                  {page} / {Math.max(1, Math.ceil(filtered.length / perPage))}
                </span>
                <Button
                  variant="secondary"
                  disabled={page * perPage >= filtered.length}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        ) : (
          <Empty title="No products found" text="Try adjusting your search or filters." />
        )}
      </section>
      {editing && (
        <ProductForm
          product={editing === "new" ? undefined : editing}
          categories={data.categories}
          products={data.products}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}
      {detail && (
        <ProductDetail
          product={detail}
          category={data.categories.find((c) => c.id === detail.categoryId)}
          currency={data.settings.currency}
          onEdit={() => setEditing(detail)}
          onDelete={() => setDeleting(detail)}
          onClose={() => setDetail(null)}
        />
      )}
      {deleting && (
        <Modal
          title="Delete product?"
          subtitle="This removes the product and its movement history from this local demo."
          onClose={() => setDeleting(null)}
        >
          <div className="confirm-copy">
            <strong>{deleting.name}</strong>
            <p>This action cannot be undone.</p>
          </div>
          <footer className="modal-actions">
            <span />
            <Button variant="secondary" onClick={() => setDeleting(null)}>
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

function StockModal({
  product,
  onClose,
  onSave,
}: {
  product: Product;
  onClose: () => void;
  onSave: (type: MovementType, quantity: number, notes: string, target?: number) => void;
}) {
  const [type, setType] = useState<MovementType>("incoming");
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const resulting =
    type === "incoming"
      ? product.quantity + quantity
      : type === "outgoing"
        ? product.quantity - quantity
        : quantity;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!notes.trim()) return setError("Add a short note for the movement history.");
    if (quantity < 0 || (type !== "adjustment" && quantity < 1))
      return setError("Enter a valid quantity.");
    if (resulting < 0)
      return setError(
        `Only ${product.quantity} units are available. Outgoing stock cannot be negative.`,
      );
    onSave(type, quantity, notes.trim(), type === "adjustment" ? quantity : undefined);
  };
  return (
    <Modal
      title="Update stock"
      subtitle={`${product.name} · ${product.quantity} currently available`}
      onClose={onClose}
    >
      <form className="modal-form" onSubmit={submit}>
        <div className="segmented">
          {(["incoming", "outgoing", "adjustment"] as MovementType[]).map((item) => (
            <button
              type="button"
              className={type === item ? "active" : ""}
              onClick={() => {
                setType(item);
                setError("");
              }}
              key={item}
            >
              {item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>
        <Field label={type === "adjustment" ? "Set quantity to" : "Quantity"} error={error}>
          <input
            type="number"
            min="0"
            value={quantity}
            onChange={(e) => setQuantity(Number(e.target.value))}
            autoFocus
          />
        </Field>
        <div className="stock-preview">
          <span>
            Current stock <strong>{product.quantity}</strong>
          </span>
          <Icon name="chevron" />
          <span>
            Updated stock <strong>{Math.max(0, resulting)}</strong>
          </span>
        </div>
        <Field label="Notes">
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Why is this stock changing?"
          />
        </Field>
        <footer>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Record movement</Button>
        </footer>
      </form>
    </Modal>
  );
}

function InventoryPage({
  data,
  setData,
  notify,
}: {
  data: StoreData;
  setData: React.Dispatch<React.SetStateAction<StoreData>>;
  notify: (message: string, tone?: "success" | "error") => void;
}) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Product | null>(null);
  const filtered = data.products.filter(
    (product) =>
      (!query || `${product.name} ${product.sku}`.toLowerCase().includes(query.toLowerCase())) &&
      (filter === "all" || statusClass(stockStatus(product)) === filter),
  );
  const adjust = (type: MovementType, amount: number, notes: string, target?: number) => {
    if (!selected) return;
    const previous = selected.quantity;
    const updated =
      type === "incoming"
        ? previous + amount
        : type === "outgoing"
          ? previous - amount
          : (target ?? previous);
    const movement: StockMovement = {
      id: `mov-${Date.now()}`,
      productId: selected.id,
      type,
      quantity: type === "adjustment" ? updated - previous : amount,
      previousStock: previous,
      updatedStock: updated,
      date: new Date().toISOString(),
      notes,
    };
    setData((current) => ({
      ...current,
      products: current.products.map((product) =>
        product.id === selected.id
          ? { ...product, quantity: updated, updatedAt: movement.date }
          : product,
      ),
      movements: [movement, ...current.movements],
    }));
    setSelected(null);
    notify(`Stock updated to ${updated} units and movement recorded.`);
  };
  const low = data.products.filter((p) => p.quantity > 0 && p.quantity <= p.reorderLevel).length;
  const out = data.products.filter((p) => p.quantity === 0).length;
  return (
    <>
      <PageHeader page="inventory" />
      <div className="inventory-summary">
        <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>
          <span>All inventory</span>
          <strong>{data.products.reduce((s, p) => s + p.quantity, 0)}</strong>
          <small>units on hand</small>
        </button>
        <button
          className={filter === "low-stock" ? "active" : ""}
          onClick={() => setFilter("low-stock")}
        >
          <span>Low stock</span>
          <strong>{low}</strong>
          <small>products to review</small>
        </button>
        <button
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
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search inventory"
            />
          </div>
          <span className="toolbar-note">Select a product to record a stock change</span>
        </div>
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
                      <div className="product-monogram">
                        {product.name.slice(0, 2).toUpperCase()}
                      </div>
                      <span>
                        <strong>{product.name}</strong>
                        <small>{product.sku}</small>
                      </span>
                    </div>
                  </td>
                  <td>{data.categories.find((c) => c.id === product.categoryId)?.name}</td>
                  <td className="quantity-cell">{product.quantity}</td>
                  <td>{product.reorderLevel}</td>
                  <td>
                    <div className="stock-bar">
                      <i
                        style={{
                          width: `${Math.min(100, (product.quantity / Math.max(product.reorderLevel * 2, 1)) * 100)}%`,
                        }}
                      />
                    </div>
                  </td>
                  <td>
                    <Status product={product} />
                  </td>
                  <td>
                    <Button variant="secondary" onClick={() => setSelected(product)}>
                      Update stock
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {selected && (
        <StockModal product={selected} onClose={() => setSelected(null)} onSave={adjust} />
      )}
    </>
  );
}

function CategoriesPage({
  data,
  setData,
  notify,
}: {
  data: StoreData;
  setData: React.Dispatch<React.SetStateAction<StoreData>>;
  notify: (message: string, tone?: "success" | "error") => void;
}) {
  const [modal, setModal] = useState<Category | "new" | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const open = (item: Category | "new") => {
    setModal(item);
    setName(item === "new" ? "" : item.name);
    setDescription(item === "new" ? "" : item.description);
    setError("");
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Enter a category name.");
    if (
      data.categories.some(
        (c) => c.name.toLowerCase() === name.toLowerCase() && c.id !== (modal as Category)?.id,
      )
    )
      return setError("A category with this name already exists.");
    setData((current) =>
      modal === "new"
        ? {
            ...current,
            categories: [
              ...current.categories,
              { id: `cat-${Date.now()}`, name: name.trim(), description: description.trim() },
            ],
          }
        : {
            ...current,
            categories: current.categories.map((c) =>
              c.id === (modal as Category).id
                ? { ...c, name: name.trim(), description: description.trim() }
                : c,
            ),
          },
    );
    setModal(null);
    notify(modal === "new" ? "Category created." : "Category updated.");
  };
  const remove = (category: Category) => {
    const count = data.products.filter((p) => p.categoryId === category.id).length;
    if (count)
      return notify(
        `Cannot delete ${category.name}: ${count} products are still assigned.`,
        "error",
      );
    setData((current) => ({
      ...current,
      categories: current.categories.filter((c) => c.id !== category.id),
    }));
    notify("Category deleted.");
  };
  return (
    <>
      <PageHeader
        page="categories"
        action={
          <Button icon="plus" onClick={() => open("new")}>
            New category
          </Button>
        }
      />
      <section className="category-list panel">
        <div className="category-row header">
          <span>Category</span>
          <span>Description</span>
          <span>Products</span>
          <span />
        </div>
        {data.categories.map((category) => {
          const count = data.products.filter((p) => p.categoryId === category.id).length;
          return (
            <div className="category-row" key={category.id}>
              <span>
                <i>{category.name.slice(0, 2).toUpperCase()}</i>
                <strong>{category.name}</strong>
              </span>
              <p>{category.description}</p>
              <span className="category-count">{count} products</span>
              <div className="row-actions">
                <button onClick={() => open(category)} aria-label={`Edit ${category.name}`}>
                  <Icon name="edit" />
                </button>
                <button onClick={() => remove(category)} aria-label={`Delete ${category.name}`}>
                  <Icon name="trash" />
                </button>
              </div>
            </div>
          );
        })}
      </section>
      {modal && (
        <Modal
          title={modal === "new" ? "Create category" : "Edit category"}
          onClose={() => setModal(null)}
        >
          <form className="modal-form" onSubmit={save}>
            <Field label="Category name" error={error}>
              <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </Field>
            <Field label="Description">
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <footer>
              <Button variant="secondary" type="button" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit">Save category</Button>
            </footer>
          </form>
        </Modal>
      )}
    </>
  );
}

function MovementsPage({ data }: { data: StoreData }) {
  const [type, setType] = useState("all");
  const [productId, setProductId] = useState("all");
  const [range, setRange] = useState("all");
  const filtered = data.movements.filter(
    (movement) =>
      (type === "all" || movement.type === type) &&
      (productId === "all" || movement.productId === productId) &&
      (range === "all" || +new Date(movement.date) > Date.now() - Number(range) * 86400000),
  );
  return (
    <>
      <PageHeader page="movements" />
      <section className="table-panel">
        <div className="toolbar">
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">All movement types</option>
            <option value="incoming">Incoming</option>
            <option value="outgoing">Outgoing</option>
            <option value="adjustment">Adjustment</option>
          </select>
          <select value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="all">All products</option>
            {data.products.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select value={range} onChange={(e) => setRange(e.target.value)}>
            <option value="all">All dates</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
          <span className="toolbar-note">{filtered.length} movements</span>
        </div>
        {filtered.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Type</th>
                  <th>Quantity</th>
                  <th>Previous</th>
                  <th>Updated</th>
                  <th>Date</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((movement) => {
                  const product = data.products.find((p) => p.id === movement.productId);
                  return (
                    product && (
                      <tr key={movement.id}>
                        <td>
                          <div className="product-cell">
                            <div className="product-monogram">
                              {product.name.slice(0, 2).toUpperCase()}
                            </div>
                            <span>
                              <strong>{product.name}</strong>
                              <small>{product.sku}</small>
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className={`movement-type ${movement.type}`}>{movement.type}</span>
                        </td>
                        <td>
                          <strong>
                            {movement.type === "outgoing"
                              ? "−"
                              : movement.type === "incoming"
                                ? "+"
                                : ""}
                            {Math.abs(movement.quantity)}
                          </strong>
                        </td>
                        <td>{movement.previousStock}</td>
                        <td>{movement.updatedStock}</td>
                        <td>{dateTime(movement.date)}</td>
                        <td className="notes-cell">{movement.notes}</td>
                      </tr>
                    )
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No movements found"
            text="Adjust the filters to see more inventory activity."
          />
        )}
      </section>
    </>
  );
}

function ReportsPage({
  data,
  notify,
}: {
  data: StoreData;
  notify: (message: string, tone?: "success" | "error") => void;
}) {
  const [range, setRange] = useState("all");
  const filtered = data.movements.filter(
    (m) => range === "all" || +new Date(m.date) > Date.now() - Number(range) * 86400000,
  );
  const value = data.products.reduce((sum, p) => sum + p.unitCost * p.quantity, 0);
  const incoming = filtered
    .filter((m) => m.type === "incoming")
    .reduce((sum, m) => sum + Math.abs(m.quantity), 0);
  const outgoing = filtered
    .filter((m) => m.type === "outgoing")
    .reduce((sum, m) => sum + Math.abs(m.quantity), 0);
  const exportCsv = () => {
    const rows = [
      ["Product", "SKU", "Category", "Unit cost", "Available", "Stock value", "Status"],
      ...data.products.map((p) => [
        p.name,
        p.sku,
        data.categories.find((c) => c.id === p.categoryId)?.name || "",
        p.unitCost,
        p.quantity,
        (p.unitCost * p.quantity).toFixed(2),
        stockStatus(p),
      ]),
    ];
    const csv = rows
      .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    link.download = "stockroom-inventory-report.csv";
    link.click();
    URL.revokeObjectURL(link.href);
    notify("CSV report exported.");
  };
  return (
    <>
      <PageHeader
        page="reports"
        action={
          <Button variant="secondary" icon="download" onClick={exportCsv}>
            Export CSV
          </Button>
        }
      />
      <div className="report-filter">
        <span>Reporting period</span>
        <select value={range} onChange={(e) => setRange(e.target.value)}>
          <option value="all">All time</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
        </select>
      </div>
      <section className="metrics report-metrics">
        <Metric
          label="Inventory valuation"
          value={money(value, data.settings.currency)}
          note={`${data.products.reduce((s, p) => s + p.quantity, 0)} units on hand`}
        />
        <Metric
          label="Incoming units"
          value={String(incoming)}
          note={`${filtered.filter((m) => m.type === "incoming").length} receipts`}
          tone="blue"
        />
        <Metric
          label="Outgoing units"
          value={String(outgoing)}
          note={`${filtered.filter((m) => m.type === "outgoing").length} dispatches`}
          tone="amber"
        />
        <Metric
          label="Low-stock items"
          value={String(data.products.filter((p) => p.quantity <= p.reorderLevel).length)}
          note="Including out of stock"
          tone="red"
        />
      </section>
      <div className="reports-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Inventory distribution</h2>
              <p>Units on hand by category</p>
            </div>
          </div>
          <div className="bar-report">
            {data.categories.map((category) => {
              const units = data.products
                .filter((p) => p.categoryId === category.id)
                .reduce((s, p) => s + p.quantity, 0);
              const max = Math.max(
                ...data.categories.map((c) =>
                  data.products
                    .filter((p) => p.categoryId === c.id)
                    .reduce((s, p) => s + p.quantity, 0),
                ),
              );
              return (
                <div key={category.id}>
                  <span>{category.name}</span>
                  <div>
                    <i style={{ width: `${(units / max) * 100}%` }} />
                  </div>
                  <strong>{units}</strong>
                </div>
              );
            })}
          </div>
        </section>
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Stock movement summary</h2>
              <p>Activity in the selected period</p>
            </div>
          </div>
          <div className="movement-summary">
            <div
              className="donut"
              style={{
                background: `conic-gradient(#1b59f8 0 ${(incoming / Math.max(incoming + outgoing, 1)) * 100}%, #ff9166 0)`,
              }}
            >
              <span>
                <strong>{incoming + outgoing}</strong>
                <small>units moved</small>
              </span>
            </div>
            <div>
              <p>
                <i className="incoming" />
                Incoming <strong>{incoming}</strong>
              </p>
              <p>
                <i className="outgoing" />
                Outgoing <strong>{outgoing}</strong>
              </p>
              <p>
                <i className="adjustment" />
                Adjustments{" "}
                <strong>{filtered.filter((m) => m.type === "adjustment").length}</strong>
              </p>
            </div>
          </div>
        </section>
        <section className="panel low-report">
          <div className="panel-head">
            <div>
              <h2>Low-stock overview</h2>
              <p>Current products requiring action</p>
            </div>
          </div>
          {data.products
            .filter((p) => p.quantity <= p.reorderLevel)
            .map((p) => (
              <div key={p.id}>
                <span>
                  <strong>{p.name}</strong>
                  <small>{p.sku}</small>
                </span>
                <Status product={p} />
                <b>
                  {p.quantity} / {p.reorderLevel}
                </b>
              </div>
            ))}
        </section>
      </div>
    </>
  );
}

function SettingsPage({
  settings,
  onSave,
  notify,
}: {
  settings: Settings;
  onSave: (settings: Settings) => void;
  notify: (message: string) => void;
}) {
  const [draft, setDraft] = useState(settings);
  const update = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave(draft);
    notify("Workspace settings saved locally.");
  };
  return (
    <>
      <PageHeader page="settings" />
      <form className="settings-layout" onSubmit={submit}>
        <section className="panel settings-section">
          <div>
            <h2>Business details</h2>
            <p>Information used throughout this workspace.</p>
          </div>
          <div className="settings-fields">
            <Field label="Business name">
              <input
                value={draft.businessName}
                onChange={(e) => update("businessName", e.target.value)}
                required
              />
            </Field>
            <Field label="Business information">
              <textarea
                value={draft.businessInfo}
                onChange={(e) => update("businessInfo", e.target.value)}
              />
            </Field>
            <Field label="Currency preference">
              <select value={draft.currency} onChange={(e) => update("currency", e.target.value)}>
                <option value="GBP">GBP — British pound</option>
                <option value="USD">USD — US dollar</option>
                <option value="EUR">EUR — Euro</option>
              </select>
            </Field>
          </div>
        </section>
        <section className="panel settings-section">
          <div>
            <h2>User profile</h2>
            <p>Your local demo profile and account details.</p>
          </div>
          <div className="settings-fields">
            <Field label="Full name">
              <input
                value={draft.userName}
                onChange={(e) => update("userName", e.target.value)}
                required
              />
            </Field>
            <Field label="Email address">
              <input
                type="email"
                value={draft.userEmail}
                onChange={(e) => update("userEmail", e.target.value)}
                required
              />
            </Field>
          </div>
        </section>
        <section className="panel settings-section">
          <div>
            <h2>Workspace preferences</h2>
            <p>Choose which operational updates you want to see.</p>
          </div>
          <div className="settings-fields toggles">
            <label>
              <span>
                <strong>Low-stock alerts</strong>
                <small>Show notifications when products reach their reorder level.</small>
              </span>
              <input
                type="checkbox"
                checked={draft.lowStockAlerts}
                onChange={(e) => update("lowStockAlerts", e.target.checked)}
              />
            </label>
            <label>
              <span>
                <strong>Weekly inventory digest</strong>
                <small>Include a weekly summary in the demo preferences.</small>
              </span>
              <input
                type="checkbox"
                checked={draft.weeklyDigest}
                onChange={(e) => update("weeklyDigest", e.target.checked)}
              />
            </label>
          </div>
        </section>
        <div className="settings-actions">
          <Button type="submit">Save settings</Button>
        </div>
      </form>
    </>
  );
}

function AppShell({
  data,
  page,
  setPage,
  children,
}: {
  data: StoreData;
  page: Page;
  setPage: (page: Page) => void;
  children: ReactNode;
}) {
  const [mobile, setMobile] = useState(false);
  const [account, setAccount] = useState(false);
  return (
    <div className="app-shell">
      {mobile && (
        <button
          className="nav-scrim"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className={mobile ? "open" : ""}>
        <div className="brand">
          <div className="brand-mark">S</div>
          <div>
            <strong>STOCKROOM</strong>
            <span>Inventory, considered.</span>
          </div>
          <button className="icon-button mobile-close" onClick={() => setMobile(false)}>
            <Icon name="close" />
          </button>
        </div>
        <button className="workspace">
          <div>NS</div>
          <span>
            <small>Workspace</small>
            <strong>{data.settings.businessName}</strong>
          </span>
          <Icon name="chevron" />
        </button>
        <nav>
          {nav.slice(0, 6).map((item) => (
            <button
              key={item.id}
              className={page === item.id ? "active" : ""}
              onClick={() => {
                setPage(item.id);
                setMobile(false);
              }}
            >
              <Icon name={item.id} />
              <span>{item.label}</span>
              {item.id === "inventory" &&
                data.products.filter((p) => p.quantity <= p.reorderLevel).length > 0 && (
                  <b>{data.products.filter((p) => p.quantity <= p.reorderLevel).length}</b>
                )}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <button
            className={page === "settings" ? "active" : ""}
            onClick={() => {
              setPage("settings");
              setMobile(false);
            }}
          >
            <Icon name="settings" />
            <span>Settings</span>
          </button>
          <button className="profile" onClick={() => setAccount(!account)}>
            <div>
              {data.settings.userName
                .split(" ")
                .map((part) => part[0])
                .join("")
                .slice(0, 2)}
            </div>
            <span>
              <strong>{data.settings.userName}</strong>
              <small>{data.settings.userEmail}</small>
            </span>
            <Icon name="chevron" />
          </button>
          {account && (
            <div className="account-menu">
              <button
                onClick={() => {
                  setPage("settings");
                  setAccount(false);
                }}
              >
                Profile settings
              </button>
              <button
                onClick={() => {
                  localStorage.removeItem(storageKey);
                  location.reload();
                }}
              >
                Reset demo data
              </button>
            </div>
          )}
        </div>
      </aside>
      <div className="app-main">
        <div className="mobile-bar">
          <button className="icon-button" onClick={() => setMobile(true)}>
            <Icon name="menu" />
          </button>
          <strong>STOCKROOM</strong>
          <button className="icon-button">
            <Icon name="bell" />
          </button>
        </div>
        <main>{children}</main>
      </div>
    </div>
  );
}

export default function App() {
  const [data, setData] = useStore();
  const [page, setPage] = useState<Page>(() => (location.hash.slice(1) as Page) || "overview");
  const [toasts, setToasts] = useState<Toast[]>([]);
  useEffect(() => {
    location.hash = page;
    window.scrollTo(0, 0);
  }, [page]);
  const notify = (message: string, tone: "success" | "error" = "success") => {
    const id = Date.now();
    setToasts((current) => [...current, { id, message, tone }]);
    window.setTimeout(
      () => setToasts((current) => current.filter((toast) => toast.id !== id)),
      3500,
    );
  };
  let content: ReactNode;
  if (page === "overview") content = <Overview data={data} setPage={setPage} />;
  else if (page === "products")
    content = <ProductsPage data={data} setData={setData} notify={notify} />;
  else if (page === "inventory")
    content = <InventoryPage data={data} setData={setData} notify={notify} />;
  else if (page === "categories")
    content = <CategoriesPage data={data} setData={setData} notify={notify} />;
  else if (page === "movements") content = <MovementsPage data={data} />;
  else if (page === "reports") content = <ReportsPage data={data} notify={notify} />;
  else
    content = (
      <SettingsPage
        settings={data.settings}
        onSave={(settings) => setData((current) => ({ ...current, settings }))}
        notify={notify}
      />
    );
  return (
    <AppShell data={data} page={page} setPage={setPage}>
      {content}
      <div className="toast-stack">
        {toasts.map((toast) => (
          <div className={`toast ${toast.tone}`} key={toast.id}>
            <i />
            {toast.message}
            <button
              onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))}
            >
              <Icon name="close" />
            </button>
          </div>
        ))}
      </div>
    </AppShell>
  );
}
