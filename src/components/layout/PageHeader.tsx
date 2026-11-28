import type { ReactNode } from "react";
import { NAV_ITEMS, PAGE_DESCRIPTIONS } from "@/lib/routes";
import type { Page } from "@/types/ui";

export function PageHeader({ page, action }: { page: Page; action?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{NAV_ITEMS.find((item) => item.id === page)?.label}</h1>
        <p>{PAGE_DESCRIPTIONS[page]}</p>
      </div>
      {action}
    </header>
  );
}
