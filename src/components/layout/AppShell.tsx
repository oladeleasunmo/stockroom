import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { RightRail } from "@/components/layout/RightRail";
import { Icon } from "@/components/ui/Icon";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { useDismissibleMenu } from "@/hooks/useDismissibleMenu";
import type { ThemeMode } from "@/hooks/useTheme";
import { initials } from "@/lib/format";
import { NAV_ITEMS } from "@/lib/routes";
import { isLowStock, isOutOfStock } from "@/lib/stock";
import type { AuthActionResult } from "@/types/auth";
import type { StoreData } from "@/types/inventory";
import type { Page } from "@/types/ui";

export interface AppShellCloudAccount {
  name: string;
  email: string;
  avatarUrl?: string | null;
  onEditProfile?: () => void;
  onReturnToCloud: () => void;
  onSignOut: () => Promise<AuthActionResult<null>>;
}

const WORKSPACE_NAV_IDS: Page[] = ["overview", "reports"];
const CATALOGUE_NAV_IDS: Page[] = ["products", "inventory", "categories", "movements"];

export function AppShell({
  data,
  page,
  setPage,
  theme,
  onToggleTheme,
  onOpenWorkspaceData,
  onExitLocalDemo,
  cloudAccount,
  isLocalDemo,
  loading = false,
  canManageCategories = true,
  canCreateProducts = true,
  canViewWorkspaceSettings = true,
  canViewDashboardCategories = true,
  isViewer = false,
  children,
}: {
  data: StoreData;
  page: Page;
  setPage: (page: Page) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenWorkspaceData?: () => void;
  onExitLocalDemo?: () => void;
  cloudAccount?: AppShellCloudAccount | null;
  isLocalDemo?: boolean;
  loading?: boolean;
  canManageCategories?: boolean;
  canCreateProducts?: boolean;
  canViewWorkspaceSettings?: boolean;
  canViewDashboardCategories?: boolean;
  isViewer?: boolean;
  children: ReactNode;
}) {
  const [mobile, setMobile] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [railOverrides, setRailOverrides] = useState<Partial<Record<Page, boolean>>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeSearchIdx, setActiveSearchIdx] = useState(-1);
  const [signingOut, setSigningOut] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const mobileMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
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
    const onGlobalKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
      if (event.key === "Escape") {
        if (mobile) {
          setMobile(false);
          mobileMenuBtnRef.current?.focus();
        }
        if (searchFocused) {
          setSearchFocused(false);
          setActiveSearchIdx(-1);
          searchInputRef.current?.blur();
        }
      }
    };
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, [mobile, searchFocused]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(event.target as Node)) {
        setSearchFocused(false);
        setActiveSearchIdx(-1);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  useEffect(() => {
    if (!account) {
      setMenuError(null);
    }
  }, [account]);

  const railOpen = railOverrides[page] ?? page === "overview";
  const attentionCount = data.products.filter(
    (p) => !p.archivedAt && (isLowStock(p) || isOutOfStock(p)),
  ).length;
  const workspaceInitials = initials(data.settings.businessName, "SR");
  const isLocalDemoMode = isLocalDemo ?? Boolean(onExitLocalDemo || !cloudAccount);
  const cloudDisplayName = cloudAccount?.name.trim() || cloudAccount?.email.trim() || "";
  const cloudEmail = cloudAccount?.email.trim() || "";
  const activeUserName = !isLocalDemoMode
    ? cloudDisplayName || data.settings.userName
    : data.settings.userName;
  const activeUserEmail = !isLocalDemoMode
    ? cloudEmail || data.settings.userEmail.trim()
    : data.settings.userEmail.trim();
  const activeAvatarUrl = !isLocalDemoMode ? (cloudAccount?.avatarUrl ?? null) : null;
  const currentPageLabel = NAV_ITEMS.find((item) => item.id === page)?.label ?? "Overview";

  const workspaceNavItems = NAV_ITEMS.filter((item) => WORKSPACE_NAV_IDS.includes(item.id));
  const catalogueNavItems = NAV_ITEMS.filter(
    (item) =>
      CATALOGUE_NAV_IDS.includes(item.id) &&
      (canManageCategories || item.id !== "categories"),
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{ id: string; label: string; hint: string; target: Page }> = [];
    for (const item of NAV_ITEMS) {
      if (!canManageCategories && item.id === "categories") continue;
      if (item.label.toLowerCase().includes(q)) {
        results.push({ id: `page-${item.id}`, label: item.label, hint: "Page", target: item.id });
      }
    }
    for (const p of data.products) {
      if (p.archivedAt) continue;
      if (p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)) {
        results.push({
          id: `prod-${p.id}`,
          label: p.name,
          hint: `${p.sku} · ${p.quantity.toLocaleString()} on hand`,
          target: "products",
        });
      }
      if (results.length >= 7) break;
    }
    if (canManageCategories) {
      for (const c of data.categories) {
        if (results.length >= 8) break;
        if (c.name.toLowerCase().includes(q)) {
          results.push({
            id: `cat-${c.id}`,
            label: c.name,
            hint: "Category",
            target: "categories",
          });
        }
      }
    }
    return results.slice(0, 8);
  }, [searchQuery, data.products, data.categories, canManageCategories]);

  useEffect(() => {
    setActiveSearchIdx(searchResults.length > 0 ? 0 : -1);
  }, [searchQuery, searchResults.length]);

  const handleSidebarToggle = () => {
    if (window.innerWidth <= 860) {
      setMobile(true);
      return;
    }
    setSidebarCollapsed((cur) => !cur);
  };

  const handleCloudSignOut = async () => {
    if (!cloudAccount || signingOut) return;
    setMenuError(null);
    setSigningOut(true);
    const result = await cloudAccount.onSignOut();
    setSigningOut(false);
    if (!result.ok) {
      setMenuError(result.error);
      return;
    }
    closeAccount();
    setMobile(false);
  };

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

  const renderNavButton = (item: (typeof NAV_ITEMS)[number]) => (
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
      {item.id === "inventory" && attentionCount > 0 && (
        <b className="tabular-nums">{attentionCount}</b>
      )}
    </button>
  );

  const shellClasses = [
    "app-shell",
    railOpen ? "with-rail" : "",
    sidebarCollapsed ? "sidebar-collapsed" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={shellClasses}>
      {mobile && (
        <button
          type="button"
          className="nav-scrim"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className={`left-sidebar${mobile ? " open" : ""}`}>
        <div className="sidebar-identity">
          <div className="sidebar-avatar" aria-hidden="true">
            {workspaceInitials}
          </div>
          <span className="sidebar-workspace-name" title={data.settings.businessName}>
            {data.settings.businessName}
          </span>
          <button
            type="button"
            className="icon-button mobile-close"
            aria-label="Close navigation"
            onClick={() => setMobile(false)}
          >
            <Icon name="close" />
          </button>
        </div>

        <nav aria-label="Main navigation">
          <span className="sidebar-group-label">Dashboards</span>
          {workspaceNavItems.map(renderNavButton)}
          <span className="sidebar-group-label">Catalogue</span>
          {catalogueNavItems.map(renderNavButton)}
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
                    <UserAvatar
                      name={activeUserName}
                      avatarUrl={activeAvatarUrl}
                      fallbackInitials={workspaceInitials}
                      className="account-menu-avatar"
                    />
                    <div className="account-menu-identity">
                      <strong>{activeUserName}</strong>
                      {activeUserEmail && <small>{activeUserEmail}</small>}
                    </div>
                  </div>
                  <div className="account-menu-workspace">
                    <span>{isLocalDemoMode ? "Local demo" : "Workspace"}</span>
                    <strong>{data.settings.businessName}</strong>
                  </div>
                  {isLocalDemoMode && cloudAccount && (
                    <div className="account-menu-cloud">
                      <span>Cloud account</span>
                      <strong>{cloudDisplayName || "Signed in"}</strong>
                      {cloudAccount.name.trim() && cloudEmail && <small>{cloudEmail}</small>}
                    </div>
                  )}
                </div>
                {menuError && (
                  <div className="account-menu-error" role="alert" aria-live="polite">
                    {menuError}
                  </div>
                )}
                <div className="account-menu-actions">
                  {!isLocalDemoMode && cloudAccount?.onEditProfile && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={signingOut}
                      onClick={() => {
                        cloudAccount.onEditProfile?.();
                        closeAccount();
                        setMobile(false);
                      }}
                    >
                      <Icon name="edit" />
                      <span>Edit profile</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={signingOut}
                    onClick={() => {
                      setPage("settings");
                      closeAccount();
                      setMobile(false);
                    }}
                  >
                    <Icon name="settings" />
                    <span>Settings</span>
                  </button>
                  {canViewWorkspaceSettings && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={signingOut}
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
                      <small>{isLocalDemoMode ? "Backup" : "Export"}</small>
                    </button>
                  )}
                  {isLocalDemoMode && !cloudAccount && onExitLocalDemo && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        closeAccount();
                        setMobile(false);
                        onExitLocalDemo();
                      }}
                    >
                      <Icon name="logIn" />
                      <span>Cloud sign in</span>
                      <small>Exit demo</small>
                    </button>
                  )}
                  {cloudAccount && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={signingOut}
                        onClick={() => {
                          closeAccount();
                          setMobile(false);
                          cloudAccount.onReturnToCloud();
                        }}
                      >
                        <Icon name="logIn" />
                        <span>{isLocalDemoMode ? "Return to cloud" : "Workspace hub"}</span>
                        <small>{isLocalDemoMode ? "Exit demo" : "Switch"}</small>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={signingOut}
                        onClick={() => void handleCloudSignOut()}
                      >
                        <Icon name="logOut" />
                        <span>{signingOut ? "Signing out…" : "Sign out"}</span>
                      </button>
                    </>
                  )}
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
              aria-label={
                isLocalDemoMode && cloudAccount
                  ? `Account menu (Local demo; signed in as ${cloudDisplayName})`
                  : isLocalDemoMode
                    ? `Account menu (${activeUserName}, local demo)`
                    : `Account menu (${activeUserName}, ${data.settings.businessName})`
              }
              onClick={toggleAccount}
              onKeyDown={handleTriggerKeyDown}
            >
              <UserAvatar
                name={activeUserName}
                avatarUrl={activeAvatarUrl}
                fallbackInitials={workspaceInitials}
              />
              <span>
                <strong>{activeUserName}</strong>
                <small>
                  {isLocalDemoMode && cloudAccount
                    ? `Local demo · ${cloudEmail || cloudDisplayName}`
                    : isLocalDemoMode
                      ? "Local demo"
                      : cloudEmail || data.settings.businessName}
                </small>
              </span>
              <Icon name="chevron" className={account ? "profile-caret open" : "profile-caret"} />
            </button>
          </div>
        </div>
      </aside>
      <div className="app-main">
        <header className="top-bar">
          <div className="top-bar-left">
            <button
              ref={mobileMenuBtnRef}
              type="button"
              className="icon-button"
              aria-label={sidebarCollapsed ? "Show sidebar" : "Toggle navigation"}
              aria-expanded={!sidebarCollapsed || mobile}
              onClick={handleSidebarToggle}
            >
              <Icon name="sidebarLeft" />
            </button>
            <div className="top-bar-breadcrumb" aria-label="Breadcrumb">
              <span>{data.settings.businessName}</span>
              <i aria-hidden="true">/</i>
              <strong>{currentPageLabel}</strong>
            </div>
          </div>
          <div className="top-bar-actions">
            <div className="top-bar-search-wrap" ref={searchWrapRef}>
              <div className="top-bar-search">
                <Icon name="search" />
                <input
                  ref={searchInputRef}
                  type="search"
                  aria-label="Quick search products, categories, or pages"
                  aria-expanded={Boolean(searchFocused && searchQuery.trim())}
                  aria-controls="top-search-results"
                  placeholder="Search"
                  value={searchQuery}
                  onFocus={() => setSearchFocused(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchFocused(true);
                  }}
                  onKeyDown={(e) => {
                    if (!searchResults.length) return;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setSearchFocused(true);
                      setActiveSearchIdx((idx) => (idx + 1) % searchResults.length);
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setSearchFocused(true);
                      setActiveSearchIdx((idx) => (idx <= 0 ? searchResults.length - 1 : idx - 1));
                    } else if (e.key === "Enter" && searchFocused) {
                      const chosen = searchResults[activeSearchIdx] ?? searchResults[0];
                      if (chosen) {
                        e.preventDefault();
                        setPage(chosen.target);
                        setSearchQuery("");
                        setSearchFocused(false);
                        setActiveSearchIdx(-1);
                      }
                    }
                  }}
                />
                <kbd aria-hidden="true">⌘K</kbd>
              </div>
              {searchFocused && searchQuery.trim() && (
                <div
                  id="top-search-results"
                  className="top-search-popover"
                  role="listbox"
                  aria-label="Search results"
                >
                  {searchResults.length > 0 ? (
                    searchResults.map((hit, idx) => (
                      <button
                        type="button"
                        key={hit.id}
                        role="option"
                        aria-selected={idx === activeSearchIdx}
                        className={`top-search-result${idx === activeSearchIdx ? " active" : ""}`}
                        onMouseEnter={() => setActiveSearchIdx(idx)}
                        onClick={() => {
                          setPage(hit.target);
                          setSearchQuery("");
                          setSearchFocused(false);
                          setActiveSearchIdx(-1);
                        }}
                      >
                        <strong>{hit.label}</strong>
                        <small>{hit.hint}</small>
                      </button>
                    ))
                  ) : (
                    <div className="top-search-empty">No matching items</div>
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              onClick={onToggleTheme}
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} />
            </button>
            <button
              type="button"
              className={`icon-button${page === "movements" ? " active" : ""}`}
              aria-label="View stock movement history"
              title="Stock movements"
              onClick={() => setPage("movements")}
            >
              <Icon name="clock" />
            </button>
            <button
              type="button"
              className={`icon-button top-bar-bell${attentionCount > 0 ? " has-alerts" : ""}`}
              aria-label={
                attentionCount > 0
                  ? `${attentionCount.toLocaleString()} low or out-of-stock products`
                  : "Inventory alerts"
              }
              title="Inventory alerts"
              onClick={() => setPage("inventory")}
            >
              <Icon name="bell" />
              {attentionCount > 0 && <span className="bell-dot" aria-hidden="true" />}
            </button>
            <button
              type="button"
              className={`icon-button rail-toggle${railOpen ? " active" : ""}`}
              aria-label={railOpen ? "Hide right rail" : "Show right rail"}
              aria-pressed={railOpen}
              title={railOpen ? "Hide right rail" : "Show right rail"}
              onClick={() =>
                setRailOverrides((current) => ({
                  ...current,
                  [page]: !railOpen,
                }))
              }
            >
              <Icon name="panelRight" />
            </button>
          </div>
        </header>
        <main>{children}</main>
      </div>
      {railOpen && (
        <RightRail
          data={data}
          isLocalDemo={isLocalDemoMode}
          loading={loading}
          setPage={setPage}
          canManageCategories={canManageCategories}
          canCreateProducts={canCreateProducts}
          canViewDashboardCategories={canViewDashboardCategories}
          isViewer={isViewer}
        />
      )}
    </div>
  );
}
