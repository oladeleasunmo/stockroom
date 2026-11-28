import { useId, type KeyboardEvent } from "react";
import { Icon } from "@/components/ui/Icon";
import { useDismissibleMenu } from "@/hooks/useDismissibleMenu";
import { downloadTextFile } from "@/lib/download";
import { buildInventoryExport } from "@/lib/inventoryExport";
import type { StoreData } from "@/types/inventory";
import type { ExportFormat, NotifyFn } from "@/types/ui";

export function ExportMenu({
  data,
  notify,
}: {
  data: StoreData;
  notify: NotifyFn;
}) {
  const menuId = useId();
  const { open, setOpen, toggle, close, containerRef, triggerRef } = useDismissibleMenu();

  const handleExport = (format: ExportFormat) => {
    close();
    const { content, mimeType, filename } = buildInventoryExport(data, format);
    downloadTextFile(content, filename, mimeType);
    notify(`${format.toUpperCase()} report exported.`);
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
        Export
        <Icon name="chevron" className={`export-caret ${open ? "open" : ""}`} />
      </button>
      {open && (
        <div
          id={menuId}
          className="export-menu"
          role="menu"
          aria-label="Export inventory format"
          onKeyDown={handleMenuKeyDown}
        >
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
