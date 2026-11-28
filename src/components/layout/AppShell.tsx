import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";
import { useDismissibleMenu } from "@/hooks/useDismissibleMenu";
import { initials } from "@/lib/format";
import { NAV_ITEMS } from "@/lib/routes";
import { isLowStock } from "@/lib/stock";
import type { StoreData } from "@/types/inventory";
import type { Page } from "@/types/ui";

export function AppShell({
  data,
  page,
  setPage,
  onOpenWorkspaceData,
  children,
}: {
  data: StoreData;
  page: Page;
  setPage: (page: Page) => void;
  onOpenWorkspaceData?: () => void;
  children: ReactNode;
}) {
  const [mobile, setMobile] = useState(false);
  const mobileMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const accountMenuId = useId();
  const {
    open: account,
    setOpen: setAccount,
    toggle: toggleAccount,
    close: closeAccount,
    containerRef: accountWrapRef,
    triggerRef: profileTriggerRef,
  } = useDismissibleMenu();

  useEffect(() => {
    if (!mobile) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobile(false);
        mobileMenuBtnRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobile]);

  const lowStockCount = data.products.filter(isLowStock).length;
  const workspaceInitials = initials(data.settings.businessName, "WS");
  const userEmail = data.settings.userEmail.trim();

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    );
    if (!items.length) return;
    event.preventDefault();
    const currentIndex = items.findIndex((item) => item === document.activeElement);
    if (event.key === "Home") {
      items[0].focus();
      return;
    }
    if (event.key === "End") {
      items[items.length - 1].focus();
      return;
    }
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const nextIndex =
      currentIndex === -1 ? 0 : (currentIndex + delta + items.length) % items.length;
    items[nextIndex].focus();
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (!account) {
      setAccount(true);
    }
    window.requestAnimationFrame(() => {
      const menu = document.getElementById(accountMenuId);
      const items = menu
        ? Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
        : [];
      if (!items.length) return;
      (event.key === "ArrowUp" ? items[items.length - 1] : items[0]).focus();
    });
  };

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
        <div className="workspace">
          <div aria-hidden="true">{workspaceInitials}</div>
          <span>
            <small>Workspace</small>
            <strong>{data.settings.businessName}</strong>
          </span>
        </div>
        <nav aria-label="Main navigation">
          {NAV_ITEMS.slice(0, 6).map((item) => (
            <button
              type="button"
              key={item.id}
              className={page === item.id ? "active" : ""}
              aria-current={page === item.id ? "page" : undefined}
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
        <div className="sidebar-footer">
          <button
            type="button"
            className={page === "settings" ? "active" : ""}
            aria-current={page === "settings" ? "page" : undefined}
            onClick={() => {
              setPage("settings");
              setMobile(false);
            }}
          >
            <Icon name="settings" />
            <span>Settings</span>
          </button>
          <div className="account-menu-anchor" ref={accountWrapRef}>
            {account && (
              <div
                id={accountMenuId}
                className="account-menu"
                role="menu"
                aria-label="Account menu"
                onKeyDown={handleMenuKeyDown}
              >
                <div className="account-menu-header">
                  <div className="account-menu-user">
                    <div className="account-menu-avatar" aria-hidden="true">
                      {workspaceInitials}
                    </div>
                    <div className="account-menu-identity">
                      <strong>{data.settings.userName}</strong>
                      {userEmail && <small>{userEmail}</small>}
                    </div>
                  </div>
                  <div className="account-menu-workspace">
                    <span>Workspace</span>
                    <strong>{data.settings.businessName}</strong>
                  </div>
                </div>
                <div className="account-menu-actions">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPage("settings");
                      closeAccount();
                      setMobile(false);
                    }}
                  >
                    <Icon name="settings" />
                    <span>Settings</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      if (onOpenWorkspaceData) {
                        onOpenWorkspaceData();
                      } else {
                        setPage("settings");
                      }
                      closeAccount();
                      setMobile(false);
                    }}
                  >
                    <Icon name="download" />
                    <span>Workspace data</span>
                    <small>Backup</small>
                  </button>
                </div>
              </div>
            )}
            <button
              ref={profileTriggerRef}
              type="button"
              className={account ? "profile open" : "profile"}
              aria-haspopup="menu"
              aria-expanded={account}
              aria-controls={account ? accountMenuId : undefined}
              aria-label={`Account menu (${data.settings.userName})`}
              onClick={toggleAccount}
              onKeyDown={handleTriggerKeyDown}
            >
              <div aria-hidden="true">{workspaceInitials}</div>
              <span>
                <strong>{data.settings.userName}</strong>
                <small>Workspace account</small>
              </span>
              <Icon
                name="chevron"
                className={account ? "profile-caret open" : "profile-caret"}
              />
            </button>
          </div>
        </div>
      </aside>
      <div className="app-main">
        <div className="mobile-bar">
          <button
            ref={mobileMenuBtnRef}
            type="button"
            className="icon-button"
            aria-label="Open navigation"
            aria-expanded={mobile}
            onClick={() => setMobile(true)}
          >
            <Icon name="menu" />
          </button>
          <strong>STOCKROOM</strong>
          <button
            type="button"
            className="icon-button"
            aria-label="View inventory alerts"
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
