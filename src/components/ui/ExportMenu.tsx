import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "@/components/ui/Icon";
import { useDismissibleMenu } from "@/hooks/useDismissibleMenu";
import type { DateRangeFilter } from "@/lib/analytics";
import { downloadTextFile } from "@/lib/download";
import {
  buildCategoriesCsvExport,
  buildInventoryExport,
  buildProductsCsvExport,
  buildWorkspaceMovementsCsvExport,
  type FetchAllMovementsForExportFn,
  type ProductHealthFilter,
} from "@/lib/inventoryExport";
import type { StoreData } from "@/types/inventory";
import type { ExportFormat, NotifyFn } from "@/types/ui";

type ExportOption =
  | { kind: "movements-csv"; label: string; hint: string }
  | { kind: "products-csv"; label: string; hint: string }
  | { kind: "categories-csv"; label: string; hint: string }
  | { kind: "inventory"; format: Exclude<ExportFormat, "csv">; label: string; hint: string };

export function ExportMenu({
  data,
  notify,
  range,
  healthFilter = "all",
  workspaceId,
  isCloudMode,
  fetchAllMovements,
}: {
  data: StoreData;
  notify: NotifyFn;
  range?: DateRangeFilter;
  healthFilter?: ProductHealthFilter;
  workspaceId?: string;
  isCloudMode?: boolean;
  fetchAllMovements?: FetchAllMovementsForExportFn;
}) {
  const menuId = useId();
  const { open, setOpen, toggle, close, containerRef, triggerRef } = useDismissibleMenu();
  const [exportingMovements, setExportingMovements] = useState(false);
  const exportingMovementsRef = useRef(false);

  const options: ExportOption[] = [
    {
      kind: "movements-csv",
      label: exportingMovements ? "Exporting movements…" : "Stock movements (.csv)",
      hint: range && range.preset !== "all" ? "Filtered period" : "All movements",
    },
    {
      kind: "products-csv",
      label: "Product inventory (.csv)",
      hint: healthFilter === "all" ? "Active products" : "Filtered health",
    },
    {
      kind: "categories-csv",
      label: "Category summary (.csv)",
      hint: "Units & value",
    },
    {
      kind: "inventory",
      format: "txt",
      label: "Inventory summary (.txt)",
      hint: "Plain text",
    },
    {
      kind: "inventory",
      format: "json",
      label: "Inventory snapshot (.json)",
      hint: "Structured data",
    },
  ];

  const handleOption = (option: ExportOption) => {
    close();
    const scope = { range, healthFilter, workspaceId };

    if (option.kind === "movements-csv") {
      if (exportingMovementsRef.current) return;
      exportingMovementsRef.current = true;
      setExportingMovements(true);
      void (async () => {
        try {
          const result = await buildWorkspaceMovementsCsvExport({
            data,
            range,
            workspaceId,
            isCloudMode,
            fetchAllMovements,
          });
          if (!result.ok) {
            notify(result.error, "error");
            return;
          }
          downloadTextFile(result.data.content, result.data.filename, result.data.mimeType);
          notify("Stock movements CSV exported.");
        } finally {
          exportingMovementsRef.current = false;
          setExportingMovements(false);
        }
      })();
      return;
    }

    if (option.kind === "products-csv") {
      const file = buildProductsCsvExport(data, scope);
      downloadTextFile(file.content, file.filename, file.mimeType);
      notify("Product inventory CSV exported.");
      return;
    }

    if (option.kind === "categories-csv") {
      const file = buildCategoriesCsvExport(data, scope);
      downloadTextFile(file.content, file.filename, file.mimeType);
      notify("Category summary CSV exported.");
      return;
    }

    const file = buildInventoryExport(data, option.format, new Date(), scope);
    downloadTextFile(file.content, file.filename, file.mimeType);
    notify(`${option.format.toUpperCase()} report exported.`);
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    );
    if (!items.length) return;
    event.preventDefault();
    if (event.key === "Home") {
      items[0].focus();
      return;
    }
    if (event.key === "End") {
      items[items.length - 1].focus();
      return;
    }
    const currentIndex = items.findIndex((item) => item === document.activeElement);
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const nextIndex =
      currentIndex === -1 ? 0 : (currentIndex + delta + items.length) % items.length;
    items[nextIndex].focus();
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (!open) {
      setOpen(true);
    }
    window.requestAnimationFrame(() => {
      const menu = document.getElementById(menuId);
      const items = menu
        ? Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
        : [];
      if (!items.length) return;
      (event.key === "ArrowUp" ? items[items.length - 1] : items[0]).focus();
    });
  };

  return (
    <div className="export-menu-wrap" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className="button secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={toggle}
        onKeyDown={handleTriggerKeyDown}
      >
        <Icon name="download" />
        Export CSV
        <Icon name="chevron" className={`export-caret ${open ? "open" : ""}`} />
      </button>
      {open && (
        <div
          id={menuId}
          className="export-menu export-menu-wide"
          role="menu"
          aria-label="Export inventory reports"
          onKeyDown={handleMenuKeyDown}
        >
          {options.map((option) => (
            <button
              key={option.label}
              type="button"
              role="menuitem"
              onClick={() => handleOption(option)}
            >
              <span>{option.label}</span>
              <small>{option.hint}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
