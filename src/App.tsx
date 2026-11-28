import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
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

const storageKey = "stockroom-demo-v2";
const money = (value: number, currency = "GBP") =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 2 }).format(
    value,
  );
const date = (value: string) => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Invalid date";
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(
    parsed,
  );
};
const dateTime = (value: string) => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Invalid date";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
};

function getPageFromHash(): Page {
  const hash = location.hash.replace(/^#/, "");
  return nav.find((item) => item.id === hash)?.id ?? "overview";
}

const isOutOfStock = (product: Product): boolean => product.quantity === 0;
const isLowStock = (product: Product): boolean =>
  product.quantity > 0 && product.quantity <= product.reorderLevel;

const stockStatus = (product: Product) =>
  isOutOfStock(product) ? "Out of stock" : isLowStock(product) ? "Low stock" : "In stock";
const statusClass = (status: string) => status.toLowerCase().replaceAll(" ", "-");
const monogram = (label: string) => label.trim().slice(0, 2).toUpperCase() || "PR";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidCategory(value: unknown): value is Category {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.description === "string"
  );
}

function isValidProduct(value: unknown): value is Product {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.sku === "string" &&
    typeof value.categoryId === "string" &&
    typeof value.description === "string" &&
    typeof value.unitCost === "number" &&
    Number.isFinite(value.unitCost) &&
    typeof value.sellingPrice === "number" &&
    Number.isFinite(value.sellingPrice) &&
    typeof value.quantity === "number" &&
    Number.isFinite(value.quantity) &&
    typeof value.reorderLevel === "number" &&
    Number.isFinite(value.reorderLevel) &&
    typeof value.createdAt === "string" &&
    typeof value.updatedAt === "string"
  );
}

function isValidMovement(value: unknown): value is StockMovement {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.productId === "string" &&
    (value.type === "incoming" || value.type === "outgoing" || value.type === "adjustment") &&
    typeof value.quantity === "number" &&
    Number.isFinite(value.quantity) &&
    typeof value.previousStock === "number" &&
    Number.isFinite(value.previousStock) &&
    typeof value.updatedStock === "number" &&
    Number.isFinite(value.updatedStock) &&
    typeof value.date === "string" &&
    typeof value.notes === "string"
  );
}

function sanitizeSettings(raw: unknown): Settings {
  if (!isRecord(raw)) return initialData.settings;
  return {
    businessName:
      typeof raw.businessName === "string" ? raw.businessName : initialData.settings.businessName,
    businessInfo:
      typeof raw.businessInfo === "string" ? raw.businessInfo : initialData.settings.businessInfo,
    currency: typeof raw.currency === "string" ? raw.currency : initialData.settings.currency,
    userName: typeof raw.userName === "string" ? raw.userName : initialData.settings.userName,
    userEmail: typeof raw.userEmail === "string" ? raw.userEmail : initialData.settings.userEmail,
    lowStockAlerts:
      typeof raw.lowStockAlerts === "boolean"
        ? raw.lowStockAlerts
        : initialData.settings.lowStockAlerts,
    weeklyDigest:
      typeof raw.weeklyDigest === "boolean" ? raw.weeklyDigest : initialData.settings.weeklyDigest,
  };
}

function sanitizeStoreData(raw: unknown): { data: StoreData; fromValidStorage: boolean } {
  if (!isRecord(raw)) {
    return { data: initialData, fromValidStorage: false };
  }
  const hasAnyDomainKey =
    "categories" in raw || "products" in raw || "movements" in raw || "settings" in raw;
  if (!hasAnyDomainKey) {
    return { data: initialData, fromValidStorage: false };
  }
  const categories = Array.isArray(raw.categories)
    ? raw.categories.filter(isValidCategory)
    : initialData.categories;
  const products = Array.isArray(raw.products)
    ? raw.products.filter(isValidProduct)
    : initialData.products;
  const movements = Array.isArray(raw.movements)
    ? raw.movements.filter(isValidMovement)
    : initialData.movements;
  const settings = sanitizeSettings(raw.settings);
  return {
    data: { categories, products, movements, settings },
    fromValidStorage: true,
  };
}

function useStore() {
  const loadedFromStorageRef = useRef(false);
  const isFirstWriteRef = useRef(true);
  const [data, setData] = useState<StoreData>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (!saved) return initialData;
      const parsed: unknown = JSON.parse(saved);
      const sanitized = sanitizeStoreData(parsed);
      loadedFromStorageRef.current = sanitized.fromValidStorage;
      return sanitized.data;
    } catch {
      return initialData;
    }
  });
  useEffect(() => {
    if (isFirstWriteRef.current) {
      isFirstWriteRef.current = false;
      if (loadedFromStorageRef.current) return;
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(data));
    } catch {
      // Ignore storage quota or restricted-storage errors so UI remains functional.
    }
  }, [data]);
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

function Empty({
  title,
  text,
  compact = false,
  action,
}: {
  title: string;
  text: string;
  compact?: boolean;
  action?: ReactNode;
}) {
  return (
    <div className={compact ? "empty compact" : "empty"}>
      <div className="empty-mark">S</div>
      <strong>{title}</strong>
      <p>{text}</p>
      {action}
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
  const titleId = useId();
  const dialogRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    const previousActive =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement)) {
      dialog.focus();
    }
    const getFocusable = () =>
      dialog
        ? Array.from(
            dialog.querySelectorAll<HTMLElement>(
              'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          ).filter((el) => el.offsetParent !== null || el === document.activeElement)
        : [];
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key === "Tab" && dialog) {
        const focusable = getFocusable();
        if (!focusable.length) {
          event.preventDefault();
          dialog.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey) {
          if (
            document.activeElement === first ||
            !dialog.contains(document.activeElement) ||
            document.activeElement === dialog
          ) {
            event.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !dialog.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => {
      window.removeEventListener("keydown", handler);
      if (
        previousActive &&
        document.contains(previousActive) &&
        !document.querySelector(".modal-backdrop")
      ) {
        previousActive.focus();
      }
    };
  }, []);

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        ref={dialogRef}
        className={`modal ${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header>
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        {children}
      </section>
    </div>,
    document.body,
  );
}

type ExportFormat = "csv" | "txt" | "json";

function exportInventory(
  data: StoreData,
  format: ExportFormat,
  notify: (message: string, tone?: "success" | "error") => void,
) {
  const categoryName = (categoryId: string) =>
    data.categories.find((c) => c.id === categoryId)?.name || "";

  const rows = data.products.map((p) => ({
    id: p.id,
    product: p.name,
    sku: p.sku,
    category: categoryName(p.categoryId),
    unitCost: p.unitCost,
    sellingPrice: p.sellingPrice,
    available: p.quantity,
    reorderLevel: p.reorderLevel,
    stockValue: Number((p.unitCost * p.quantity).toFixed(2)),
    status: stockStatus(p),
    updatedAt: p.updatedAt,
  }));

  let content = "";
  let mimeType = "text/plain;charset=utf-8";
  let filename = "stockroom-inventory-report.txt";

  if (format === "csv") {
    const csvRows = [
      ["Product", "SKU", "Category", "Unit cost", "Available", "Stock value", "Status"],
      ...rows.map((r) => [
        r.product,
        r.sku,
        r.category,
        r.unitCost,
        r.available,
        r.stockValue.toFixed(2),
        r.status,
      ]),
    ];
    content = csvRows
      .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","))
      .join("\n");
    mimeType = "text/csv;charset=utf-8";
    filename = "stockroom-inventory-report.csv";
  } else if (format === "json") {
    const totalUnits = data.products.reduce((sum, p) => sum + p.quantity, 0);
    const totalValue = Number(
      data.products.reduce((sum, p) => sum + p.unitCost * p.quantity, 0).toFixed(2),
    );
    content = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        workspace: data.settings.businessName,
        currency: data.settings.currency,
        totalProducts: rows.length,
        totalUnits,
        totalValue,
        items: rows,
      },
      null,
      2,
    );
    mimeType = "application/json;charset=utf-8";
    filename = "stockroom-inventory-report.json";
  } else {
    const headers = ["Product", "SKU", "Category", "Unit cost", "Available", "Stock value", "Status"];
    const tableRows = rows.map((r) => [
      r.product,
      r.sku,
      r.category,
      money(r.unitCost, data.settings.currency),
      String(r.available),
      money(r.stockValue, data.settings.currency),
      r.status,
    ]);
    const widths = headers.map((h, col) =>
      Math.max(h.length, ...tableRows.map((row) => row[col].length)),
    );
    const formatRow = (cols: string[]) =>
      cols.map((col, idx) => col.padEnd(widths[idx])).join("  |  ");
    const divider = "-".repeat(formatRow(headers).length);
    const totalUnits = data.products.reduce((sum, p) => sum + p.quantity, 0);
    const totalValue = data.products.reduce((sum, p) => sum + p.unitCost * p.quantity, 0);
    content = [
      "STOCKROOM — INVENTORY REPORT",
      `Workspace: ${data.settings.businessName}`,
      `Exported: ${dateTime(new Date().toISOString())}`,
      `Summary: ${rows.length} products · ${totalUnits} units · ${money(totalValue, data.settings.currency)} total value`,
      "",
      divider,
      formatRow(headers),
      divider,
      ...tableRows.map(formatRow),
      divider,
    ].join("\n");
  }

  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify(`${format.toUpperCase()} report exported.`);
}

function ExportMenu({
  data,
  notify,
}: {
  data: StoreData;
  notify: (message: string, tone?: "success" | "error") => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (
        wrapRef.current &&
        event.target instanceof Node &&
        !wrapRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleExport = (format: ExportFormat) => {
    setOpen(false);
    exportInventory(data, format, notify);
  };

  return (
    <div className="export-menu-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="button secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Icon name="download" />
        Export
        <Icon name="chevron" className={`export-caret ${open ? "open" : ""}`} />
      </button>
      {open && (
        <div className="export-menu" role="menu" aria-label="Export inventory format">
          <button type="button" role="menuitem" onClick={() => handleExport("csv")}>
            <span>CSV (.csv)</span>
            <small>Spreadsheet</small>
          </button>
          <button type="button" role="menuitem" onClick={() => handleExport("txt")}>
            <span>Text (.txt)</span>
            <small>Plain text</small>
          </button>
          <button type="button" role="menuitem" onClick={() => handleExport("json")}>
            <span>JSON (.json)</span>
            <small>Structured data</small>
          </button>
        </div>
      )}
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

const categoryColors = ["#1b59f8", "#39cf98", "#f3a73a", "#7459d9", "#ee6676", "#58a6a6"];

function Overview({
  data,
  setData,
  notify,
  setPage,
}: {
  data: StoreData;
  setData: React.Dispatch<React.SetStateAction<StoreData>>;
  notify: (message: string, tone?: "success" | "error") => void;
  setPage: (page: Page) => void;
}) {
  const { products, categories, movements, settings } = data;
  const [creating, setCreating] = useState(false);
  const value = products.reduce((sum, product) => sum + product.unitCost * product.quantity, 0);
  const low = products.filter(isLowStock);
  const out = products.filter(isOutOfStock);
  const inStockCount = products.filter((product) => !isOutOfStock(product)).length;
  const categoryValues = categories
    .map((category) => ({
      ...category,
      value: products
        .filter((p) => p.categoryId === category.id)
        .reduce((sum, p) => sum + p.unitCost * p.quantity, 0),
    }))
    .sort((a, b) => b.value - a.value);
  const maxCategory = categoryValues.reduce((max, category) => Math.max(max, category.value), 0);
  const saveNewProduct = (draft: ProductDraft) => {
    const now = new Date().toISOString();
    setData((current) => ({
      ...current,
      products: [
        { ...draft, id: `prod-${Date.now()}`, createdAt: now, updatedAt: now },
        ...current.products,
      ],
    }));
    setCreating(false);
    notify("Product added to the local catalogue.");
  };

  const activityBuckets = useMemo(() => {
    const byDay = new Map<
      string,
      { dayKey: string; label: string; incoming: number; outgoing: number }
    >();
    const sorted = [...movements].sort((a, b) => +new Date(a.date) - +new Date(b.date));
    for (const movement of sorted) {
      const parsed = new Date(movement.date);
      if (Number.isNaN(parsed.getTime())) continue;
      const dayKey = parsed.toISOString().slice(0, 10);
      const existing = byDay.get(dayKey) ?? {
        dayKey,
        label: new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short" }).format(parsed),
        incoming: 0,
        outgoing: 0,
      };
      if (movement.type === "incoming") existing.incoming += Math.abs(movement.quantity);
      else if (movement.type === "outgoing") existing.outgoing += Math.abs(movement.quantity);
      byDay.set(dayKey, existing);
    }
    return Array.from(byDay.values()).slice(-7);
  }, [movements]);

  const recentIncoming = activityBuckets.reduce((sum, b) => sum + b.incoming, 0);
  const recentOutgoing = activityBuckets.reduce((sum, b) => sum + b.outgoing, 0);
  const recentVolume = recentIncoming + recentOutgoing;
  const maxBucketUnits = activityBuckets.reduce(
    (max, b) => Math.max(max, b.incoming, b.outgoing),
    0,
  );
  const attentionItems = [...out, ...low];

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
                const color = categoryColors[index % categoryColors.length];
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
                const product = products.find((p) => p.id === movement.productId);
                const productName = product?.name ?? "Unknown product";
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
  const updateNumeric = (key: "reorderLevel" | "unitCost" | "sellingPrice" | "quantity", raw: string) => {
    const parsed = Number(raw);
    update(key, Number.isFinite(parsed) ? parsed : 0);
  };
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
    if (categories.length > 0 && !draft.categoryId) next.categoryId = "Select a category.";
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
      subtitle="Product details are stored locally in this workspace."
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
              {!categories.length && <option value="">Uncategorized</option>}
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
              onChange={(e) => updateNumeric("reorderLevel", e.target.value)}
            />
          </Field>
          <Field label="Unit cost" error={errors.pricing}>
            <input
              type="number"
              min="0"
              step=".01"
              value={draft.unitCost}
              onChange={(e) => updateNumeric("unitCost", e.target.value)}
            />
          </Field>
          <Field label="Selling price">
            <input
              type="number"
              min="0"
              step=".01"
              value={draft.sellingPrice}
              onChange={(e) => updateNumeric("sellingPrice", e.target.value)}
            />
          </Field>
          <Field label="Available quantity" error={errors.stock}>
            <input
              type="number"
              min="0"
              value={draft.quantity}
              onChange={(e) => updateNumeric("quantity", e.target.value)}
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
  const [dialog, setDialog] = useState<
    | { type: "detail"; product: Product }
    | { type: "create" }
    | { type: "edit"; product: Product }
    | { type: "delete"; product: Product }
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
  useEffect(() => setPage(1), [query, category, status]);
  const visible = filtered.slice((page - 1) * perPage, page * perPage);
  const save = (draft: ProductDraft) => {
    const isNew = dialog?.type === "create";
    const editingId = dialog?.type === "edit" ? dialog.product.id : null;
    const now = new Date().toISOString();
    setData((current) =>
      isNew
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
              product.id === editingId
                ? { ...product, ...draft, updatedAt: now }
                : product,
            ),
          },
    );
    setDialog(null);
    notify(
      isNew
        ? "Product added to the catalogue."
        : "Product changes saved.",
    );
  };
  const remove = () => {
    if (dialog?.type !== "delete") return;
    const targetId = dialog.product.id;
    setData((current) => ({
      ...current,
      products: current.products.filter((product) => product.id !== targetId),
      movements: current.movements.filter((movement) => movement.productId !== targetId),
    }));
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
                      onClick={() => setDialog({ type: "detail", product })}
                      onKeyDown={(e) => {
                        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          setDialog({ type: "detail", product });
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
                      <td>
                        {data.categories.find((item) => item.id === product.categoryId)?.name ??
                          "Uncategorized"}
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
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDialog({ type: "edit", product });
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
                              setDialog({ type: "delete", product });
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
      {(dialog?.type === "create" || dialog?.type === "edit") && (
        <ProductForm
          key={dialog.type === "edit" ? dialog.product.id : "new"}
          product={dialog.type === "edit" ? dialog.product : undefined}
          categories={data.categories}
          products={data.products}
          onSave={save}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === "detail" && (
        <ProductDetail
          product={dialog.product}
          category={data.categories.find((c) => c.id === dialog.product.categoryId)}
          currency={data.settings.currency}
          onEdit={() => setDialog({ type: "edit", product: dialog.product })}
          onDelete={() => setDialog({ type: "delete", product: dialog.product })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === "delete" && (
        <Modal
          title="Delete product?"
          subtitle="This removes the product and its movement history from this workspace."
          onClose={() => setDialog(null)}
        >
          <div className="confirm-copy">
            <strong>{dialog.product.name}</strong>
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
          {(["incoming", "outgoing", "adjustment"] satisfies MovementType[]).map((item) => (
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
            onChange={(e) => {
              const parsed = Number(e.target.value);
              setQuantity(Number.isFinite(parsed) ? parsed : 0);
            }}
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
  const [creating, setCreating] = useState(false);
  const filtered = data.products.filter(
    (product) =>
      (!query || `${product.name} ${product.sku}`.toLowerCase().includes(query.toLowerCase())) &&
      (filter === "all" || statusClass(stockStatus(product)) === filter),
  );
  const saveNewProduct = (draft: ProductDraft) => {
    const now = new Date().toISOString();
    setData((current) => ({
      ...current,
      products: [
        { ...draft, id: `prod-${Date.now()}`, createdAt: now, updatedAt: now },
        ...current.products,
      ],
    }));
    setCreating(false);
    notify("Product added to the catalogue.");
  };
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
  const low = data.products.filter(isLowStock).length;
  const out = data.products.filter(isOutOfStock).length;
  return (
    <>
      <PageHeader
        page="inventory"
        action={<ExportMenu data={data} notify={notify} />}
      />
      <div className="inventory-summary">
        <button
          type="button"
          className={filter === "all" ? "active" : ""}
          onClick={() => setFilter("all")}
        >
          <span>All inventory</span>
          <strong>{data.products.reduce((s, p) => s + p.quantity, 0)}</strong>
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
                    <td>
                      {data.categories.find((c) => c.id === product.categoryId)?.name ??
                        "Uncategorized"}
                    </td>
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
                      <Button variant="secondary" onClick={() => setSelected(product)}>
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
        <StockModal product={selected} onClose={() => setSelected(null)} onSave={adjust} />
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
    const editingId = modal && modal !== "new" ? modal.id : null;
    if (
      data.categories.some(
        (c) => c.name.toLowerCase() === name.trim().toLowerCase() && c.id !== editingId,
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
              c.id === editingId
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
        {data.categories.length ? (
          <>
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
                    <i>{monogram(category.name)}</i>
                    <strong>{category.name}</strong>
                  </span>
                  <p>{category.description}</p>
                  <span className="category-count">{count} products</span>
                  <div className="row-actions">
                    <button
                      type="button"
                      onClick={() => open(category)}
                      aria-label={`Edit ${category.name}`}
                    >
                      <Icon name="edit" />
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(category)}
                      aria-label={`Delete ${category.name}`}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                </div>
              );
            })}
          </>
        ) : (
          <Empty
            title="No categories yet"
            text="Create your first category using New category to keep your product catalogue organized."
          />
        )}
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
          <select
            aria-label="Filter by movement type"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="all">All movement types</option>
            <option value="incoming">Incoming</option>
            <option value="outgoing">Outgoing</option>
            <option value="adjustment">Adjustment</option>
          </select>
          <select
            aria-label="Filter by product"
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
          >
            <option value="all">All products</option>
            {data.products.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by date range"
            value={range}
            onChange={(e) => setRange(e.target.value)}
          >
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
                  const productName = product?.name ?? "Unknown product";
                  return (
                    <tr key={movement.id}>
                      <td>
                        <div className="product-cell">
                          <div className="product-monogram">{monogram(productName)}</div>
                          <span>
                            <strong>{productName}</strong>
                            <small>{product?.sku ?? "Missing SKU"}</small>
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
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={data.movements.length ? "No movements found" : "No stock movements yet"}
            text={
              data.movements.length
                ? "Adjust the filters to see more inventory activity."
                : "Record stock changes on the Inventory page to build an activity log."
            }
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
  const totalMoved = incoming + outgoing;
  const incomingPct = totalMoved > 0 ? (incoming / totalMoved) * 100 : 0;
  const lowProducts = data.products.filter(isLowStock);
  const outProducts = data.products.filter(isOutOfStock);
  const attentionProducts = [...outProducts, ...lowProducts];
  const categoryUnits = data.categories.map((category) => ({
    ...category,
    units: data.products
      .filter((p) => p.categoryId === category.id)
      .reduce((s, p) => s + p.quantity, 0),
  }));
  const maxCategoryUnits = categoryUnits.reduce((max, c) => Math.max(max, c.units), 0);

  return (
    <>
      <PageHeader
        page="reports"
        action={<ExportMenu data={data} notify={notify} />}
      />
      <div className="report-filter">
        <span>Reporting period</span>
        <select aria-label="Reporting period" value={range} onChange={(e) => setRange(e.target.value)}>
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
          value={String(lowProducts.length)}
          note={`${outProducts.length} out of stock`}
          tone="red"
        />
      </section>
      {data.products.length ? (
        <div className="reports-grid">
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Inventory distribution</h2>
                <p>Units on hand by category</p>
              </div>
            </div>
            {categoryUnits.length ? (
              <div className="bar-report">
                {categoryUnits.map((category) => {
                  const barWidth = maxCategoryUnits > 0 ? (category.units / maxCategoryUnits) * 100 : 0;
                  return (
                    <div key={category.id}>
                      <span>{category.name}</span>
                      <div>
                        <i style={{ width: `${barWidth}%` }} />
                      </div>
                      <strong>{category.units}</strong>
                    </div>
                  );
                })}
              </div>
            ) : (
              <Empty
                compact
                title="No categories available"
                text="Create a category to view unit distribution."
              />
            )}
          </section>
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Stock movement summary</h2>
                <p>Activity in the selected period</p>
              </div>
            </div>
            {filtered.length ? (
              <div className="movement-summary">
                <div
                  className="donut"
                  style={{
                    background:
                      totalMoved > 0
                        ? `conic-gradient(#1b59f8 0 ${incomingPct}%, #ff9166 0)`
                        : "#edf0f4",
                  }}
                >
                  <span>
                    <strong>{totalMoved}</strong>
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
            ) : (
              <Empty
                compact
                title="No movements in period"
                text="Try selecting a wider reporting period or record new stock movements."
              />
            )}
          </section>
          <section className="panel low-report">
            <div className="panel-head">
              <div>
                <h2>Low-stock overview</h2>
                <p>Current products at or below reorder level</p>
              </div>
            </div>
            {attentionProducts.length ? (
              attentionProducts.map((p) => (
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
              ))
            ) : (
              <Empty
                compact
                title="No items below reorder level"
                text="All current products are stocked above their reorder threshold."
              />
            )}
          </section>
        </div>
      ) : (
        <section className="panel">
          <Empty
            title="No inventory data to report"
            text="Add products on the Products page to generate valuation, distribution, and low-stock reports."
          />
        </section>
      )}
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
    notify("Workspace settings saved.");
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
                placeholder="Optional description of your business or warehouse"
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
            <p>Your workspace profile and account details.</p>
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
                placeholder="Enter your email address"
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
                <small>Include a weekly summary in your workspace preferences.</small>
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
  const accountWrapRef = useRef<HTMLDivElement | null>(null);
  const profileTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!account) return;
    const onMouseDown = (event: MouseEvent) => {
      if (
        accountWrapRef.current &&
        event.target instanceof Node &&
        !accountWrapRef.current.contains(event.target)
      ) {
        setAccount(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAccount(false);
        profileTriggerRef.current?.focus();
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [account]);

  const lowStockCount = data.products.filter(isLowStock).length;
  const workspaceInitials =
    data.settings.businessName
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "WS";

  return (
    <div className="app-shell">
      {mobile && (
        <button
          type="button"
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
          <button
            type="button"
            className="icon-button mobile-close"
            aria-label="Close navigation"
            onClick={() => setMobile(false)}
          >
            <Icon name="close" />
          </button>
        </div>
        <button type="button" className="workspace">
          <div>{workspaceInitials}</div>
          <span>
            <small>Workspace</small>
            <strong>{data.settings.businessName}</strong>
          </span>
          <Icon name="chevron" />
        </button>
        <nav aria-label="Main navigation">
          {nav.slice(0, 6).map((item) => (
            <button
              type="button"
              key={item.id}
              className={page === item.id ? "active" : ""}
              onClick={() => {
                setPage(item.id);
                setMobile(false);
              }}
            >
              <Icon name={item.id} />
              <span>{item.label}</span>
              {item.id === "inventory" && lowStockCount > 0 && <b>{lowStockCount}</b>}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer" ref={accountWrapRef}>
          <button
            type="button"
            className={page === "settings" ? "active" : ""}
            onClick={() => {
              setPage("settings");
              setMobile(false);
            }}
          >
            <Icon name="settings" />
            <span>Settings</span>
          </button>
          <button
            ref={profileTriggerRef}
            type="button"
            className="profile"
            aria-haspopup="menu"
            aria-expanded={account}
            onClick={() => setAccount((current) => !current)}
          >
            <div>
              {data.settings.userName
                .split(" ")
                .filter(Boolean)
                .map((part) => part[0])
                .join("")
                .slice(0, 2)
                .toUpperCase() || "U"}
            </div>
            <span>
              <strong>{data.settings.userName}</strong>
              <small>{data.settings.userEmail || "Email not configured"}</small>
            </span>
            <Icon name="chevron" />
          </button>
          {account && (
            <div className="account-menu" role="menu" aria-label="Account menu">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPage("settings");
                  setAccount(false);
                  setMobile(false);
                }}
              >
                Profile settings
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  try {
                    localStorage.removeItem(storageKey);
                  } catch {
                    // Ignore storage removal errors.
                  }
                  location.reload();
                }}
              >
                Reset workspace data
              </button>
            </div>
          )}
        </div>
      </aside>
      <div className="app-main">
        <div className="mobile-bar">
          <button
            type="button"
            className="icon-button"
            aria-label="Open navigation"
            onClick={() => setMobile(true)}
          >
            <Icon name="menu" />
          </button>
          <strong>STOCKROOM</strong>
          <button
            type="button"
            className="icon-button"
            aria-label="Notifications"
            onClick={() => setPage("inventory")}
          >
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
  const [page, setPage] = useState<Page>(getPageFromHash);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeqRef = useRef(0);

  useEffect(() => {
    const onHashChange = () => {
      setPage(getPageFromHash());
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    const targetHash = `#${page}`;
    if (location.hash !== targetHash) {
      location.hash = targetHash;
    }
    window.scrollTo(0, 0);
  }, [page]);

  const notify = (message: string, tone: "success" | "error" = "success") => {
    toastSeqRef.current += 1;
    const id = Date.now() + toastSeqRef.current;
    setToasts((current) => [...current, { id, message, tone }]);
    window.setTimeout(
      () => setToasts((current) => current.filter((toast) => toast.id !== id)),
      3500,
    );
  };
  let content: ReactNode;
  if (page === "overview")
    content = <Overview data={data} setData={setData} notify={notify} setPage={setPage} />;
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
              type="button"
              aria-label="Dismiss notification"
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
