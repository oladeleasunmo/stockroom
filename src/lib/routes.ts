import type { Page } from "@/types/ui";

export const NAV_ITEMS: Array<{ id: Page; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "products", label: "Products" },
  { id: "inventory", label: "Inventory" },
  { id: "categories", label: "Categories" },
  { id: "movements", label: "Stock Movements" },
  { id: "reports", label: "Reports" },
  { id: "settings", label: "Settings" },
];

export const PAGE_DESCRIPTIONS: Record<Page, string> = {
  overview: "A clear view of your inventory position.",
  products: "Manage your catalogue, pricing and product details.",
  inventory: "Monitor stock levels and record quantity changes.",
  categories: "Keep the catalogue structured and easy to navigate.",
  movements: "A complete chronological record of stock activity.",
  reports: "Understand valuation, movement and stock health.",
  settings: "Manage your workspace, profile and preferences.",
};

export function getPageFromHash(): Page {
  if (typeof location === "undefined") return "overview";
  const hash = location.hash.replace(/^#/, "");
  return NAV_ITEMS.find((item) => item.id === hash)?.id ?? "overview";
}
