import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppShell, type AppShellCloudAccount } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/Button";
import { ToastStack } from "@/components/ui/ToastStack";
import { AuthPage } from "@/features/auth/AuthPage";
import { NoWorkspacePage } from "@/features/auth/NoWorkspacePage";
import { AccountErrorView, GateLoadingView } from "@/features/auth/WorkspaceGateViews";
import { CategoriesPage } from "@/features/categories/CategoriesPage";
import { InventoryPage } from "@/features/inventory/InventoryPage";
import { MovementsPage, type FetchMovementsPageFn } from "@/features/movements/MovementsPage";
import { OverviewPage } from "@/features/overview/OverviewPage";
import { ProductsPage } from "@/features/products/ProductsPage";
import { ReportsPage } from "@/features/reports/ReportsPage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { WorkspaceHubPage } from "@/features/workspaces/WorkspaceHubPage";
import { useAuthSession } from "@/hooks/useAuthSession";
import { useCloudInventory } from "@/hooks/useCloudInventory";
import { useHashRoute } from "@/hooks/useHashRoute";
import { useTheme, type ThemeMode } from "@/hooks/useTheme";
import { useToasts } from "@/hooks/useToasts";
import { useWorkspaceMembers } from "@/hooks/useWorkspaceMembers";
import { useWorkspaceSelection } from "@/hooks/useWorkspaceSelection";
import { useWorkspaceSettings } from "@/hooks/useWorkspaceSettings";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { resolveProfileAvatarUrl, resolveProfileDisplayName } from "@/lib/auth";
import type { FetchAllMovementsForExportFn } from "@/lib/inventoryExport";
import { validateStockAdjustment } from "@/lib/validation";
import {
  createCategory,
  createProduct,
  deleteCategory,
  deleteProduct,
  recordStockAdjustment,
  updateCategory,
  updateProduct,
} from "@/lib/workspaceMutations";
import {
  acceptWorkspaceInvitation,
  capturePendingInvitationFromUrl,
  classifyInvitationAcceptanceError,
  clearPendingInvitationToken,
  FULL_WORKSPACE_UI_CAPABILITIES,
  getWorkspaceUiCapabilities,
  type PendingInvitationErrorState,
  type WorkspaceUiCapabilities,
} from "@/lib/workspaces";
import type {
  AuthActionResult,
  UpdateOwnProfileInput,
  UserProfile,
  WorkspaceRole,
} from "@/types/auth";
import type { MovementType, StoreData } from "@/types/inventory";
import type { NotifyFn, Page, Toast, WorkspaceActions } from "@/types/ui";

const inFlightInvitationAcceptances = new Map<
  string,
  Promise<AuthActionResult<{ workspaceId: string; memberId: string; role: WorkspaceRole }>>
>();

export function WorkspaceApp({
  mode,
  data,
  actions,
  loading = false,
  loadError = null,
  onRetryLoad,
  capabilities = FULL_WORKSPACE_UI_CAPABILITIES,
  requireCategory = false,
  allowUncategorized = true,
  savingSettings = false,
  onImportWorkspace,
  onResetWorkspace,
  onExitLocalDemo,
  cloudAccount,
  profile,
  onUpdateProfile,
  theme,
  onToggleTheme,
  toasts,
  notify,
  dismissToast,
  workspaceId,
  totalMovementCount = null,
  fetchMovementsPage,
  fetchAllMovements,
}: {
  mode: "cloud" | "local-demo";
  data: StoreData;
  actions: WorkspaceActions;
  loading?: boolean;
  loadError?: string | null;
  onRetryLoad?: () => void;
  capabilities?: WorkspaceUiCapabilities;
  requireCategory?: boolean;
  allowUncategorized?: boolean;
  savingSettings?: boolean;
  onImportWorkspace?: (nextData: StoreData) => void;
  onResetWorkspace?: () => void;
  onExitLocalDemo?: () => void;
  cloudAccount?: AppShellCloudAccount | null;
  profile?: UserProfile | null;
  onUpdateProfile?: (input: UpdateOwnProfileInput) => Promise<AuthActionResult<UserProfile>>;
  theme: ThemeMode;
  onToggleTheme: () => void;
  toasts: Toast[];
  notify: NotifyFn;
  dismissToast: (id: number) => void;
  workspaceId?: string;
  totalMovementCount?: number | null;
  fetchMovementsPage?: FetchMovementsPageFn;
  fetchAllMovements?: FetchAllMovementsForExportFn;
}) {
  const [page, setPage] = useHashRoute();
  const [workspaceDataJumpSeq, setWorkspaceDataJumpSeq] = useState(0);
  const [profileEditJumpSeq, setProfileEditJumpSeq] = useState(0);
  const isCloudMode = mode === "cloud";

  useEffect(() => {
    if (page !== "settings") {
      setWorkspaceDataJumpSeq(0);
      setProfileEditJumpSeq(0);
    }
  }, [page]);

  useEffect(() => {
    if (!capabilities.canManageCategories && page === "categories") {
      setPage("overview");
    }
  }, [capabilities.canManageCategories, page, setPage]);

  const navigatePage = (nextPage: Page) => {
    setWorkspaceDataJumpSeq(0);
    setProfileEditJumpSeq(0);
    setPage(nextPage);
  };

  const openWorkspaceData = () => {
    if (!capabilities.canViewWorkspaceSettings) {
      return;
    }
    setProfileEditJumpSeq(0);
    setPage("settings");
    setWorkspaceDataJumpSeq((seq) => seq + 1);
  };

  const openProfileEditor = () => {
    setWorkspaceDataJumpSeq(0);
    setPage("settings");
    setProfileEditJumpSeq((seq) => seq + 1);
  };

  const effectiveCloudAccount: AppShellCloudAccount | null | undefined = cloudAccount
    ? {
        ...cloudAccount,
        onEditProfile: isCloudMode && onUpdateProfile ? openProfileEditor : cloudAccount.onEditProfile,
      }
    : cloudAccount;

  const isInitialCloudLoad =
    isCloudMode &&
    loading &&
    !loadError &&
    data.products.length === 0 &&
    data.categories.length === 0 &&
    data.movements.length === 0;

  const isInitialCloudError =
    isCloudMode &&
    Boolean(loadError) &&
    !loading &&
    data.products.length === 0 &&
    data.categories.length === 0 &&
    data.movements.length === 0;

  const allowedMovementTypes = useMemo<MovementType[]>(() => {
    const types: MovementType[] = [];
    if (capabilities.canRecordIncoming) types.push("incoming");
    if (capabilities.canRecordOutgoing) types.push("outgoing");
    if (capabilities.canRecordStockAdjustment) types.push("adjustment");
    return types;
  }, [
    capabilities.canRecordIncoming,
    capabilities.canRecordOutgoing,
    capabilities.canRecordStockAdjustment,
  ]);

  let content: ReactNode;
  if (isInitialCloudLoad) {
    content = (
      <div
        className="cloud-state-stack"
        role="status"
        aria-live="polite"
        aria-label="Loading workspace inventory"
      >
        <div className="cloud-status-banner inline-alert">
          <span>Loading workspace inventory…</span>
        </div>
        <div className="metrics" aria-hidden="true">
          <div className="metric pastel-blue cloud-skeleton-card" />
          <div className="metric pastel-indigo cloud-skeleton-card" />
          <div className="metric pastel-blue cloud-skeleton-card" />
          <div className="metric pastel-indigo cloud-skeleton-card" />
        </div>
        <div
          className={`snow-row-primary${!capabilities.canViewDashboardCategories || capabilities.isViewer ? " is-single" : ""}`}
          aria-hidden="true"
        >
          <div className="snow-card cloud-skeleton-panel" />
          {capabilities.canViewDashboardCategories && !capabilities.isViewer && (
            <div className="snow-card cloud-skeleton-panel" />
          )}
        </div>
      </div>
    );
  } else if (isInitialCloudError) {
    content = (
      <section className="cloud-state-panel panel" role="alert">
        <h2>Unable to load cloud inventory</h2>
        <p>{loadError}</p>
        {onRetryLoad && (
          <Button type="button" variant="secondary" icon="refresh" onClick={onRetryLoad}>
            Retry loading workspace
          </Button>
        )}
      </section>
    );
  } else if (page === "overview" || (page === "categories" && !capabilities.canManageCategories))
    content = (
      <OverviewPage
        data={data}
        onCreateProduct={actions.createProduct}
        notify={notify}
        setPage={navigatePage}
        canManageCategories={capabilities.canManageCategories}
        canCreateProducts={capabilities.canCreateProducts}
        canAdjustStock={capabilities.canAdjustStock}
        canViewDashboardCategories={capabilities.canViewDashboardCategories}
        requireCategory={requireCategory}
        allowUncategorized={allowUncategorized}
        isViewer={capabilities.isViewer}
      />
    );
  else if (page === "products")
    content = (
      <ProductsPage
        data={data}
        actions={actions}
        isCloudMode={isCloudMode}
        notify={notify}
        canCreateProducts={capabilities.canCreateProducts}
        canEditProducts={capabilities.canEditProducts}
        canArchiveProducts={capabilities.canArchiveProducts}
        requireCategory={requireCategory}
        allowUncategorized={allowUncategorized}
      />
    );
  else if (page === "inventory")
    content = (
      <InventoryPage
        data={data}
        actions={actions}
        notify={notify}
        canCreateProducts={capabilities.canCreateProducts}
        canAdjustStock={capabilities.canAdjustStock}
        allowedMovementTypes={allowedMovementTypes}
        requireCategory={requireCategory}
        allowUncategorized={allowUncategorized}
      />
    );
  else if (page === "categories")
    content = (
      <CategoriesPage
        data={data}
        actions={actions}
        notify={notify}
        canManageCategories={capabilities.canManageCategories}
      />
    );
  else if (page === "movements")
    content = (
      <MovementsPage
        data={data}
        workspaceId={workspaceId}
        isCloudMode={isCloudMode}
        totalMovementCount={totalMovementCount}
        fetchMovementsPage={fetchMovementsPage}
      />
    );
  else if (page === "reports")
    content = (
      <ReportsPage
        data={data}
        notify={notify}
        workspaceId={workspaceId}
        isCloudMode={isCloudMode}
        fetchAllMovements={fetchAllMovements}
      />
    );
  else
    content = (
      <SettingsPage
        data={data}
        onSave={actions.saveSettings}
        onImportData={onImportWorkspace ?? (() => {})}
        onResetWorkspace={() => {
          onResetWorkspace?.();
          navigatePage("overview");
          notify("Workspace reset to empty initial state.");
        }}
        notify={notify}
        workspaceDataJumpSeq={workspaceDataJumpSeq}
        profileEditJumpSeq={profileEditJumpSeq}
        workspaceId={workspaceId}
        totalMovementCount={totalMovementCount}
        isCloudMode={isCloudMode}
        canViewWorkspaceSettings={capabilities.canViewWorkspaceSettings}
        canEditWorkspaceSettings={capabilities.canEditWorkspaceSettings}
        savingSettings={savingSettings}
        profile={profile}
        cloudUserName={cloudAccount?.name}
        cloudUserEmail={cloudAccount?.email}
        cloudAvatarUrl={cloudAccount?.avatarUrl ?? null}
        onUpdateProfile={onUpdateProfile}
        onOpenWorkspaceHub={cloudAccount?.onReturnToCloud}
        onSignOut={cloudAccount?.onSignOut}
      />
    );

  return (
    <AppShell
      data={data}
      page={page === "categories" && !capabilities.canManageCategories ? "overview" : page}
      setPage={navigatePage}
      theme={theme}
      onToggleTheme={onToggleTheme}
      onOpenWorkspaceData={openWorkspaceData}
      onExitLocalDemo={onExitLocalDemo}
      cloudAccount={effectiveCloudAccount}
      isLocalDemo={!isCloudMode}
      loading={isCloudMode && loading}
      canManageCategories={capabilities.canManageCategories}
      canCreateProducts={capabilities.canCreateProducts}
      canViewWorkspaceSettings={capabilities.canViewWorkspaceSettings}
      canViewDashboardCategories={capabilities.canViewDashboardCategories}
      isViewer={capabilities.isViewer}
    >
      {isCloudMode && loadError && !isInitialCloudError && (
        <div className="inline-alert error cloud-status-banner" role="alert">
          <span>Unable to refresh cloud inventory: {loadError}</span>
          {onRetryLoad && (
            <Button type="button" variant="secondary" icon="refresh" onClick={onRetryLoad}>
              Retry
            </Button>
          )}
        </div>
      )}
      {content}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </AppShell>
  );
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const auth = useAuthSession();
  const [openedWorkspaceId, setOpenedWorkspaceId] = useState<string | null>(null);
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(
    () => capturePendingInvitationFromUrl().token,
  );
  const [acceptingInvitation, setAcceptingInvitation] = useState(false);
  const [invitationError, setInvitationError] = useState<PendingInvitationErrorState | null>(null);
  const [pendingJoinedWorkspaceId, setPendingJoinedWorkspaceId] = useState<string | null>(null);
  const [inviteRetrySeq, setInviteRetrySeq] = useState(0);

  const isMountedRef = useRef(true);
  const currentUserIdRef = useRef<string | null>(null);
  const completedInviteAttemptKeyRef = useRef<string | null>(null);
  currentUserIdRef.current = auth.user?.id ?? null;

  const { toasts, notify, dismissToast } = useToasts();

  const workspaceSelection = useWorkspaceSelection({
    userId: auth.user?.id ?? null,
    memberships: auth.memberships,
    membershipsLoaded: auth.membershipsLoaded,
    onMembershipCreated: auth.upsertMembership,
    onRefreshAccountData: auth.refreshAccountData,
  });

  const activeMembership = workspaceSelection.activeMembership;
  const activeWorkspaceId = activeMembership?.workspaceId ?? null;
  const capabilities = useMemo(
    () => getWorkspaceUiCapabilities(auth.mode, activeMembership),
    [auth.mode, activeMembership],
  );
  const inPasswordRecovery = auth.passwordRecoveryPending || auth.passwordRecoveryComplete;

  const membersEnabled =
    auth.isConfigured &&
    auth.status === "authenticated" &&
    auth.mode === "cloud" &&
    !inPasswordRecovery &&
    auth.membershipsLoaded &&
    Boolean(activeWorkspaceId);

  const workspaceSettings = useWorkspaceSettings({
    activeMembership,
    onWorkspaceUpdated: auth.upsertWorkspaceSummary,
    onRefreshAccountData: auth.refreshAccountData,
  });

  const workspaceMembers = useWorkspaceMembers({
    workspaceId: activeWorkspaceId,
    enabled: membersEnabled,
    canViewMembers: capabilities.canViewWorkspaceMembers,
    canManageMembers: capabilities.canManageWorkspaceMembers,
  });

  const handleErrorNotification = useCallback((msg: string) => notify(msg, "error"), [notify]);

  const resolvedUserName = resolveProfileDisplayName(auth.profile, auth.user);
  const resolvedUserEmail = auth.profile?.email || auth.user?.email || "";
  const resolvedAvatarUrl = resolveProfileAvatarUrl(auth.profile, auth.profileLoaded, auth.user);

  const handleUpdateProfile = useCallback(
    async (input: UpdateOwnProfileInput): Promise<AuthActionResult<UserProfile>> => {
      const result = await auth.updateProfile(input);
      if (result.ok && membersEnabled && capabilities.canViewWorkspaceMembers) {
        void workspaceMembers.refreshMembers();
      }
      return result;
    },
    [auth, capabilities.canViewWorkspaceMembers, membersEnabled, workspaceMembers],
  );

  const cloudInventory = useCloudInventory({
    activeMembership,
    enabled:
      auth.status === "authenticated" &&
      auth.mode === "cloud" &&
      !inPasswordRecovery &&
      Boolean(activeWorkspaceId) &&
      Boolean(openedWorkspaceId),
    userName: resolvedUserName,
    userEmail: resolvedUserEmail,
    onNotifyError: handleErrorNotification,
  });

  const localStore = useWorkspaceStore(handleErrorNotification);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const syncInvitationFromUrl = () => {
      const captured = capturePendingInvitationFromUrl();
      if (captured.capturedFromUrl && captured.token) {
        completedInviteAttemptKeyRef.current = null;
        setInvitationError(null);
        setPendingInviteToken(captured.token);
      }
    };
    window.addEventListener("hashchange", syncInvitationFromUrl);
    return () => window.removeEventListener("hashchange", syncInvitationFromUrl);
  }, []);

  useEffect(() => {
    if (auth.status === "unauthenticated") {
      setAcceptingInvitation(false);
      setInvitationError(null);
      setPendingJoinedWorkspaceId(null);
      completedInviteAttemptKeyRef.current = null;
    }
  }, [auth.status]);

  useEffect(() => {
    if (activeWorkspaceId && activeWorkspaceId === pendingJoinedWorkspaceId) {
      return;
    }
    setOpenedWorkspaceId(null);
  }, [activeWorkspaceId, pendingJoinedWorkspaceId]);

  const handleDismissInvitation = useCallback(() => {
    clearPendingInvitationToken();
    completedInviteAttemptKeyRef.current = null;
    setPendingInviteToken(null);
    setInvitationError(null);
    setPendingJoinedWorkspaceId(null);
  }, []);

  const handleRetryInvitation = useCallback(() => {
    completedInviteAttemptKeyRef.current = null;
    setInvitationError(null);
    setInviteRetrySeq((seq) => seq + 1);
  }, []);

  useEffect(() => {
    if (
      auth.status !== "authenticated" ||
      auth.mode !== "cloud" ||
      inPasswordRecovery ||
      !auth.user ||
      !pendingInviteToken
    ) {
      return;
    }

    if (!auth.user.email_confirmed_at) {
      setInvitationError({
        kind: "unconfirmed_email",
        message: "Email verification is required before accepting a workspace invitation.",
      });
      return;
    }

    const targetUserId = auth.user.id;
    const attemptKey = `${targetUserId}:${pendingInviteToken}:${inviteRetrySeq}`;
    if (completedInviteAttemptKeyRef.current === attemptKey) {
      return;
    }
    completedInviteAttemptKeyRef.current = attemptKey;

    setAcceptingInvitation(true);
    setInvitationError(null);

    let acceptPromise = inFlightInvitationAcceptances.get(attemptKey);
    if (!acceptPromise) {
      acceptPromise = acceptWorkspaceInvitation(pendingInviteToken).finally(() => {
        inFlightInvitationAcceptances.delete(attemptKey);
      });
      inFlightInvitationAcceptances.set(attemptKey, acceptPromise);
    }

    void (async () => {
      try {
        const result = await acceptPromise;
        if (!isMountedRef.current || currentUserIdRef.current !== targetUserId) {
          return;
        }

        if (!result.ok) {
          const kind = classifyInvitationAcceptanceError(result.error);
          if (kind === "terminal") {
            clearPendingInvitationToken();
            setPendingInviteToken(null);
          }
          setOpenedWorkspaceId(null);
          setInvitationError({ kind, message: result.error });
          notify(result.error, "error");
          return;
        }

        clearPendingInvitationToken();
        setPendingInviteToken(null);
        setInvitationError(null);
        setPendingJoinedWorkspaceId(result.data.workspaceId);
        await auth.refreshAccountData();
        notify("Successfully joined workspace!", "success");
      } finally {
        if (isMountedRef.current && currentUserIdRef.current === targetUserId) {
          setAcceptingInvitation(false);
        }
      }
    })();
  }, [
    auth.mode,
    auth.refreshAccountData,
    auth.status,
    auth.user,
    inPasswordRecovery,
    inviteRetrySeq,
    notify,
    pendingInviteToken,
  ]);

  useEffect(() => {
    if (!pendingJoinedWorkspaceId || !auth.membershipsLoaded) return;
    const hasJoinedMembership = auth.memberships.some(
      (membership) => membership.workspaceId === pendingJoinedWorkspaceId,
    );
    if (!hasJoinedMembership) {
      if (!auth.error && !auth.loadingAccountData) {
        setPendingJoinedWorkspaceId(null);
      }
      return;
    }

    if (activeWorkspaceId !== pendingJoinedWorkspaceId) {
      workspaceSelection.selectWorkspace(pendingJoinedWorkspaceId);
      return;
    }

    setOpenedWorkspaceId(pendingJoinedWorkspaceId);
    setPendingJoinedWorkspaceId(null);
  }, [
    activeWorkspaceId,
    auth.error,
    auth.loadingAccountData,
    auth.memberships,
    auth.membershipsLoaded,
    pendingJoinedWorkspaceId,
    workspaceSelection,
  ]);

  const localActions = useMemo<WorkspaceActions>(
    () => ({
      createProduct: async (draft) => {
        localStore.setData((current) => createProduct(current, draft));
        return true;
      },
      updateProduct: async (productId, draft) => {
        localStore.setData((current) => updateProduct(current, productId, draft));
        return true;
      },
      deleteProduct: async (productId) => {
        localStore.setData((current) => deleteProduct(current, productId));
        return true;
      },
      createCategory: async (input) => {
        localStore.setData((current) => createCategory(current, input));
        return true;
      },
      updateCategory: async (categoryId, input) => {
        localStore.setData((current) => updateCategory(current, categoryId, input));
        return true;
      },
      deleteCategory: async (categoryId) => {
        let deleted = false;
        let assigned = 0;
        localStore.setData((current) => {
          const result = deleteCategory(current, categoryId);
          if (!result.ok) {
            assigned = result.assignedCount;
            return current;
          }
          deleted = true;
          return result.data;
        });
        if (!deleted && assigned > 0) {
          notify(`Cannot delete category: ${assigned} products are still assigned.`, "error");
        }
        return deleted;
      },
      recordStockAdjustment: async (input) => {
        const result = recordStockAdjustment(localStore.data, input);
        if (!result.ok) {
          notify(result.error, "error");
          return result;
        }
        localStore.setData(result.data);
        return { ok: true, updatedStock: result.updatedStock };
      },
      saveSettings: async (settings) => {
        localStore.saveSettings(settings);
        return true;
      },
    }),
    [localStore, notify],
  );

  const cloudActions = useMemo<WorkspaceActions>(
    () => ({
      createProduct: async (draft) => {
        const res = await cloudInventory.addProduct({
          name: draft.name,
          sku: draft.sku,
          categoryId: draft.categoryId || undefined,
          description: draft.description,
          unitCost: draft.unitCost,
          sellingPrice: draft.sellingPrice,
          initialQuantity: draft.quantity,
          reorderLevel: draft.reorderLevel,
        });
        return res.ok;
      },
      updateProduct: async (productId, draft) => {
        const res = await cloudInventory.editProduct(productId, {
          name: draft.name,
          sku: draft.sku,
          categoryId: draft.categoryId || undefined,
          description: draft.description,
          unitCost: draft.unitCost,
          sellingPrice: draft.sellingPrice,
          reorderLevel: draft.reorderLevel,
        });
        return res.ok;
      },
      deleteProduct: async (productId) => {
        const res = await cloudInventory.archiveProduct(productId);
        return res.ok;
      },
      createCategory: async (input) => {
        const res = await cloudInventory.addCategory(input);
        return res.ok;
      },
      updateCategory: async (categoryId, input) => {
        const res = await cloudInventory.editCategory(categoryId, input);
        return res.ok;
      },
      deleteCategory: async (categoryId) => {
        const res = await cloudInventory.removeCategory(categoryId);
        return res.ok;
      },
      recordStockAdjustment: async (input) => {
        const targetProduct = cloudInventory.data.products.find(
          (product) => product.id === input.productId,
        );
        if (!targetProduct) {
          const error = "Product not found in active workspace.";
          notify(error, "error");
          return { ok: false, error };
        }
        const effectiveQuantity =
          input.type === "adjustment" && input.target !== undefined ? input.target : input.quantity;
        const validation = validateStockAdjustment(
          input.type,
          effectiveQuantity,
          targetProduct.quantity,
          input.notes,
        );
        if (!validation.ok) {
          notify(validation.error, "error");
          return validation;
        }
        const movementQuantity =
          input.type === "adjustment"
            ? validation.resultingStock - targetProduct.quantity
            : input.quantity;
        const res = await cloudInventory.recordMovement({
          productId: input.productId,
          type: input.type,
          quantity: movementQuantity,
          notes: input.notes,
        });
        if (!res.ok) {
          return { ok: false, error: res.error };
        }
        return { ok: true, updatedStock: res.data.updatedStock };
      },
      saveSettings: async (settings) => {
        const res = await workspaceSettings.saveSettings({
          businessName: settings.businessName,
          businessInfo: settings.businessInfo,
          currency: settings.currency,
          lowStockAlerts: settings.lowStockAlerts,
          weeklyDigest: settings.weeklyDigest,
        });
        if (!res.ok) {
          notify(res.error, "error");
          return false;
        }
        return true;
      },
    }),
    [cloudInventory, notify, workspaceSettings],
  );

  const cloudAccount: AppShellCloudAccount | null =
    auth.isConfigured && auth.status === "authenticated" && auth.user
      ? {
          name: resolvedUserName,
          email: resolvedUserEmail,
          avatarUrl: resolvedAvatarUrl,
          onReturnToCloud: () => {
            setOpenedWorkspaceId(null);
            auth.exitLocalDemo();
          },
          onSignOut: auth.signOut,
        }
      : null;

  if (
    !auth.isConfigured ||
    auth.status === "unavailable" ||
    (auth.mode === "local-demo" && !inPasswordRecovery)
  ) {
    return (
      <WorkspaceApp
        mode="local-demo"
        data={localStore.data}
        actions={localActions}
        onImportWorkspace={localStore.importWorkspace}
        onResetWorkspace={localStore.resetWorkspace}
        onExitLocalDemo={auth.isConfigured && !cloudAccount ? auth.exitLocalDemo : undefined}
        cloudAccount={cloudAccount}
        theme={theme}
        onToggleTheme={toggleTheme}
        toasts={toasts}
        notify={notify}
        dismissToast={dismissToast}
      />
    );
  }

  if (auth.status === "initializing") {
    return <GateLoadingView message="Checking your session…" />;
  }

  if (auth.status === "unauthenticated") {
    return (
      <AuthPage
        authError={auth.error}
        onClearError={auth.clearError}
        onSignIn={auth.signIn}
        onSignUp={auth.signUp}
        onResetPassword={auth.resetPassword}
        onEnterLocalDemo={auth.enterLocalDemo}
        pendingInviteToken={pendingInviteToken}
        onDismissPendingInvite={handleDismissInvitation}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (inPasswordRecovery) {
    return (
      <AuthPage
        authError={auth.error}
        onClearError={auth.clearError}
        onSignIn={auth.signIn}
        onSignUp={auth.signUp}
        onResetPassword={auth.resetPassword}
        onUpdatePassword={auth.updatePassword}
        onCancelRecovery={auth.signOut}
        onCompleteRecovery={auth.dismissPasswordRecoveryComplete}
        recoveryMode={auth.passwordRecoveryPending ? "update-password" : "recovery-complete"}
        recoveryEmail={resolvedUserEmail}
        onEnterLocalDemo={auth.enterLocalDemo}
        pendingInviteToken={pendingInviteToken}
        onDismissPendingInvite={handleDismissInvitation}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (acceptingInvitation) {
    return <GateLoadingView message="Joining your invited workspace…" />;
  }

  if (!auth.membershipsLoaded && (auth.loadingAccountData || !auth.error)) {
    return <GateLoadingView message="Loading your workspace access…" />;
  }

  if (!auth.membershipsLoaded && auth.error) {
    return (
      <AccountErrorView
        userEmail={auth.profile?.email ?? auth.user?.email ?? ""}
        error={auth.error}
        loading={auth.loadingAccountData}
        onRetry={auth.refreshAccountData}
        onSignOut={auth.signOut}
        onEnterLocalDemo={auth.enterLocalDemo}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (
    pendingJoinedWorkspaceId &&
    auth.memberships.some((membership) => membership.workspaceId === pendingJoinedWorkspaceId)
  ) {
    return <GateLoadingView message="Opening your workspace…" />;
  }

  if (auth.memberships.length === 0) {
    return (
      <NoWorkspacePage
        user={auth.user}
        profile={auth.profile}
        profileLoaded={auth.profileLoaded}
        error={auth.error}
        invitationError={invitationError}
        onDismissInvitation={handleDismissInvitation}
        onRetryInvitation={handleRetryInvitation}
        refreshing={auth.loadingAccountData}
        creatingWorkspace={workspaceSelection.creatingWorkspace}
        createError={workspaceSelection.createError}
        onClearCreateError={workspaceSelection.clearCreateError}
        onCreateWorkspace={workspaceSelection.createWorkspace}
        onRefresh={auth.refreshAccountData}
        onSignOut={auth.signOut}
        onEnterLocalDemo={auth.enterLocalDemo}
        onUpdateProfile={handleUpdateProfile}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (openedWorkspaceId && activeWorkspaceId === openedWorkspaceId) {
    const allowUncategorized = capabilities.isRestrictedMember
      ? Boolean(cloudInventory.selfCategoryAccess?.includeUncategorized)
      : true;
    return (
      <WorkspaceApp
        mode="cloud"
        data={cloudInventory.data}
        actions={cloudActions}
        loading={cloudInventory.loading}
        loadError={cloudInventory.loadError}
        onRetryLoad={() => void cloudInventory.reload()}
        capabilities={capabilities}
        requireCategory={capabilities.isRestrictedMember}
        allowUncategorized={allowUncategorized}
        savingSettings={workspaceSettings.saving}
        onExitLocalDemo={undefined}
        profile={auth.profile}
        onUpdateProfile={handleUpdateProfile}
        cloudAccount={
          cloudAccount
            ? {
                ...cloudAccount,
                onReturnToCloud: () => setOpenedWorkspaceId(null),
              }
            : null
        }
        theme={theme}
        onToggleTheme={toggleTheme}
        toasts={toasts}
        notify={notify}
        dismissToast={dismissToast}
        workspaceId={openedWorkspaceId}
        totalMovementCount={cloudInventory.totalMovementCount}
        fetchMovementsPage={cloudInventory.fetchMovementsPage}
        fetchAllMovements={cloudInventory.fetchAllMovements}
      />
    );
  }

  return (
    <WorkspaceHubPage
      user={auth.user}
      profile={auth.profile}
      profileLoaded={auth.profileLoaded}
      memberships={auth.memberships}
      activeMembership={activeMembership}
      capabilities={capabilities}
      error={auth.error}
      invitationError={invitationError}
      onDismissInvitation={handleDismissInvitation}
      onRetryInvitation={handleRetryInvitation}
      refreshing={auth.loadingAccountData}
      creatingWorkspace={workspaceSelection.creatingWorkspace}
      createError={workspaceSelection.createError}
      onClearCreateError={workspaceSelection.clearCreateError}
      onSelectWorkspace={workspaceSelection.selectWorkspace}
      onCreateWorkspace={workspaceSelection.createWorkspace}
      onRefresh={auth.refreshAccountData}
      onSignOut={auth.signOut}
      onEnterLocalDemo={auth.enterLocalDemo}
      onUpdateProfile={handleUpdateProfile}
      savingSettings={workspaceSettings.saving}
      settingsError={workspaceSettings.saveError}
      settingsSuccess={workspaceSettings.saveSuccess}
      onClearSettingsFeedback={workspaceSettings.clearFeedback}
      onSaveSettings={workspaceSettings.saveSettings}
      members={workspaceMembers.members}
      workspaceCategories={workspaceMembers.categories}
      invitations={workspaceMembers.invitations}
      membersLoading={workspaceMembers.loading}
      membersLoadError={workspaceMembers.loadError}
      categoriesLoadError={workspaceMembers.categoriesLoadError}
      invitationsLoadError={workspaceMembers.invitationsLoadError}
      updatingMemberId={workspaceMembers.updatingMemberId}
      memberActionError={workspaceMembers.actionError}
      memberActionSuccess={workspaceMembers.actionSuccess}
      onClearMemberFeedback={workspaceMembers.clearFeedback}
      onRefreshMembers={workspaceMembers.refreshMembers}
      onUpdateMember={workspaceMembers.updateMember}
      onUpdateCategoryAccess={workspaceMembers.updateCategoryAccess}
      onInviteMember={workspaceMembers.createInvitation}
      onRevokeInvitation={workspaceMembers.revokeInvitation}
      onOpenWorkspace={() => {
        if (activeWorkspaceId) {
          setOpenedWorkspaceId(activeWorkspaceId);
        }
      }}
      theme={theme}
      onToggleTheme={toggleTheme}
    />
  );
}
