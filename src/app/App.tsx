import { useEffect, useState, type ReactNode } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { ToastStack } from "@/components/ui/ToastStack";
import { CategoriesPage } from "@/features/categories/CategoriesPage";
import { InventoryPage } from "@/features/inventory/InventoryPage";
import { MovementsPage } from "@/features/movements/MovementsPage";
import { OverviewPage } from "@/features/overview/OverviewPage";
import { ProductsPage } from "@/features/products/ProductsPage";
import { ReportsPage } from "@/features/reports/ReportsPage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { useHashRoute } from "@/hooks/useHashRoute";
import { useToasts } from "@/hooks/useToasts";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import type { Page } from "@/types/ui";

export default function App() {
  const [page, setPage] = useHashRoute();
  const [workspaceDataJumpSeq, setWorkspaceDataJumpSeq] = useState(0);
  const { toasts, notify, dismissToast } = useToasts();
  const {
    data,
    setData,
    saveSettings,
    importWorkspace,
    resetWorkspace,
  } = useWorkspaceStore((message) => notify(message, "error"));

  useEffect(() => {
    if (page !== "settings") {
      setWorkspaceDataJumpSeq(0);
    }
  }, [page]);

  const navigatePage = (nextPage: Page) => {
    setWorkspaceDataJumpSeq(0);
    setPage(nextPage);
  };

  const openWorkspaceData = () => {
    setPage("settings");
    setWorkspaceDataJumpSeq((seq) => seq + 1);
  };

  let content: ReactNode;
  if (page === "overview")
    content = <OverviewPage data={data} setData={setData} notify={notify} setPage={navigatePage} />;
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
        data={data}
        onSave={saveSettings}
        onImportData={importWorkspace}
        onResetWorkspace={() => {
          resetWorkspace();
          navigatePage("overview");
          notify("Workspace reset to empty initial state.");
        }}
        notify={notify}
        workspaceDataJumpSeq={workspaceDataJumpSeq}
      />
    );

  return (
    <AppShell
      data={data}
      page={page}
      setPage={navigatePage}
      onOpenWorkspaceData={openWorkspaceData}
    >
      {content}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </AppShell>
  );
}
