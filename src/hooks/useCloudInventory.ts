import { useCallback, useEffect, useRef, useState } from "react";
import { createEmptyWorkspaceData } from "@/lib/storage";
import {
  archiveCloudProduct,
  createCloudCategory,
  createCloudProduct,
  deleteCloudCategory,
  fetchAllWorkspaceMovements,
  fetchWorkspaceInventory,
  fetchWorkspaceMovementsPage,
  recordCloudStockMovement,
  updateCloudCategory,
  updateCloudProduct,
  type MovementQueryOptions,
} from "@/lib/inventoryApi";
import {
  isRestrictedWorkspaceMember,
  listWorkspaceMemberCategoryAccess,
  scopeStoreDataByCategoryAccess,
} from "@/lib/workspaces";
import type { MovementType, Settings, StoreData } from "@/types/inventory";
import type { MemberCategoryAccessRecord, WorkspaceMembershipSummary } from "@/types/auth";

function buildCloudSettings(
  workspace: WorkspaceMembershipSummary["workspace"],
  userName: string,
  userEmail: string,
): Settings {
  return {
    businessName: workspace?.businessName ?? "Workspace",
    businessInfo: workspace?.businessInfo ?? "",
    currency: workspace?.currency ?? "GBP",
    userName: userName.trim() || userEmail.trim() || "Signed in",
    userEmail: userEmail.trim(),
    lowStockAlerts: workspace?.lowStockAlerts ?? true,
    weeklyDigest: workspace?.weeklyDigest ?? true,
  };
}

function areSettingsEqual(a: Settings, b: Settings): boolean {
  return (
    a.businessName === b.businessName &&
    a.businessInfo === b.businessInfo &&
    a.currency === b.currency &&
    a.userName === b.userName &&
    a.userEmail === b.userEmail &&
    a.lowStockAlerts === b.lowStockAlerts &&
    a.weeklyDigest === b.weeklyDigest
  );
}

export function useCloudInventory({
  activeMembership,
  enabled,
  userName = "",
  userEmail = "",
  onNotifyError,
}: {
  activeMembership: WorkspaceMembershipSummary | null;
  enabled: boolean;
  userName?: string;
  userEmail?: string;
  onNotifyError?: (message: string) => void;
}) {
  const workspaceId = activeMembership?.workspaceId ?? null;
  const workspace = activeMembership?.workspace ?? null;
  const businessName = workspace?.businessName ?? "Workspace";
  const businessInfo = workspace?.businessInfo ?? "";
  const currency = workspace?.currency ?? "GBP";
  const lowStockAlerts = workspace?.lowStockAlerts ?? true;
  const weeklyDigest = workspace?.weeklyDigest ?? true;

  const [data, setData] = useState<StoreData>(() => createEmptyWorkspaceData());
  const [selfCategoryAccess, setSelfCategoryAccess] = useState<MemberCategoryAccessRecord | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const activeMembershipRef = useRef(activeMembership);
  activeMembershipRef.current = activeMembership;
  const activeWorkspaceIdRef = useRef(workspaceId);
  activeWorkspaceIdRef.current = workspaceId;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const onNotifyErrorRef = useRef(onNotifyError);
  onNotifyErrorRef.current = onNotifyError;
  const settingsRef = useRef<Settings>(buildCloudSettings(workspace, userName, userEmail));
  settingsRef.current = buildCloudSettings(workspace, userName, userEmail);
  const fetchSeqRef = useRef(0);

  const [movementHasMore, setMovementHasMore] = useState(false);
  const [loadingMoreMovements, setLoadingMoreMovements] = useState(false);
  const [movementLoadError, setMovementLoadError] = useState<string | null>(null);
  const [totalMovementCount, setTotalMovementCount] = useState<number | null>(null);
  const movementCursorRef = useRef<{ occurredAt: string; id: string } | null>(null);
  const loadingMoreRef = useRef(false);
  const selfCategoryAccessRef = useRef<MemberCategoryAccessRecord | null>(null);
  selfCategoryAccessRef.current = selfCategoryAccess;

  const reloadInventory = useCallback(async (targetWorkspaceId: string) => {
    const reqSeq = ++fetchSeqRef.current;
    loadingMoreRef.current = false;
    setLoadingMoreMovements(false);
    setMovementLoadError(null);
    setLoading(true);
    setLoadError(null);

    const membershipSnapshot = activeMembershipRef.current;
    const restrictedMember = isRestrictedWorkspaceMember(membershipSnapshot);

    const [result, accessResult] = await Promise.all([
      fetchWorkspaceInventory(targetWorkspaceId),
      restrictedMember
        ? listWorkspaceMemberCategoryAccess(targetWorkspaceId)
        : Promise.resolve(null),
    ]);

    if (
      !enabledRef.current ||
      activeWorkspaceIdRef.current !== targetWorkspaceId ||
      fetchSeqRef.current !== reqSeq
    ) {
      return;
    }

    const matchedAccess =
      accessResult && accessResult.ok
        ? (accessResult.data.find((record) => record.memberId === membershipSnapshot?.id) ??
          accessResult.data[0] ??
          null)
        : null;

    selfCategoryAccessRef.current = restrictedMember ? matchedAccess : null;
    setSelfCategoryAccess(restrictedMember ? matchedAccess : null);

    if (result.ok) {
      const movements = result.data.movements;
      const lastMov = movements[movements.length - 1];
      const hasMore = result.data.hasMoreMovements;
      movementCursorRef.current =
        hasMore && lastMov ? { occurredAt: lastMov.date, id: lastMov.id } : null;
      setMovementHasMore(hasMore);
      setTotalMovementCount(result.data.totalMovementCount);

      const nextRawData: StoreData = {
        categories: result.data.categories,
        products: result.data.products,
        movements,
        settings: settingsRef.current,
      };
      setData(scopeStoreDataByCategoryAccess(nextRawData, membershipSnapshot, matchedAccess));
      setLoadError(null);
    } else {
      setLoadError(result.error);
      onNotifyErrorRef.current?.(result.error);
    }

    setLoading(false);
  }, []);

  const loadMoreMovements = useCallback(
    async (options?: MovementQueryOptions) => {
      const targetWorkspaceId = activeWorkspaceIdRef.current;
      const cursorSnapshot = movementCursorRef.current;
      if (!targetWorkspaceId || loadingMoreRef.current || !cursorSnapshot) return;

      const reqSeq = fetchSeqRef.current;
      loadingMoreRef.current = true;
      setLoadingMoreMovements(true);
      setMovementLoadError(null);

      try {
        const res = await fetchWorkspaceMovementsPage(targetWorkspaceId, {
          ...options,
          cursor: cursorSnapshot,
        });

        if (
          !enabledRef.current ||
          activeWorkspaceIdRef.current !== targetWorkspaceId ||
          fetchSeqRef.current !== reqSeq
        ) {
          return;
        }

        if (res.ok) {
          const membershipSnapshot = activeMembershipRef.current;
          const accessSnapshot = selfCategoryAccessRef.current;
          setData((current) => {
            const seenIds = new Set(current.movements.map((m) => m.id));
            const appended = res.data.movements.filter((m) => {
              if (seenIds.has(m.id)) return false;
              seenIds.add(m.id);
              return true;
            });
            const nextRawData: StoreData = {
              ...current,
              movements: [...current.movements, ...appended],
            };
            return scopeStoreDataByCategoryAccess(nextRawData, membershipSnapshot, accessSnapshot);
          });
          setMovementHasMore(res.data.hasMore);
          movementCursorRef.current = res.data.nextCursor;
        } else {
          setMovementLoadError(res.error);
          onNotifyErrorRef.current?.(res.error);
        }
      } finally {
        if (
          fetchSeqRef.current === reqSeq &&
          activeWorkspaceIdRef.current === targetWorkspaceId
        ) {
          loadingMoreRef.current = false;
          setLoadingMoreMovements(false);
        }
      }
    },
    [],
  );

  const fetchMovementsPage = useCallback(
    async (options?: MovementQueryOptions) => {
      const targetWorkspaceId = activeWorkspaceIdRef.current;
      if (!targetWorkspaceId) {
        return {
          ok: false as const,
          error: "No active workspace.",
        };
      }
      return fetchWorkspaceMovementsPage(targetWorkspaceId, options);
    },
    [],
  );

  const fetchAllMovements = useCallback(
    async (options?: Omit<MovementQueryOptions, "pageSize" | "cursor">) => {
      const targetWorkspaceId = activeWorkspaceIdRef.current;
      if (!targetWorkspaceId) return { ok: false as const, error: "No active workspace." };
      return fetchAllWorkspaceMovements(targetWorkspaceId, options);
    },
    [],
  );

  useEffect(() => {
    fetchSeqRef.current += 1;
    loadingMoreRef.current = false;
    movementCursorRef.current = null;
    setMovementHasMore(false);
    setLoadingMoreMovements(false);
    setMovementLoadError(null);
    setTotalMovementCount(null);

    if (!enabled || !workspaceId) {
      setData(createEmptyWorkspaceData());
      selfCategoryAccessRef.current = null;
      setSelfCategoryAccess(null);
      setLoadError(null);
      setLoading(false);
      return;
    }

    setData({
      ...createEmptyWorkspaceData(),
      settings: settingsRef.current,
    });
    selfCategoryAccessRef.current = null;
    setSelfCategoryAccess(null);
    setLoadError(null);
    void reloadInventory(workspaceId);
  }, [enabled, reloadInventory, workspaceId]);

  useEffect(() => {
    if (!enabled || !workspaceId) return;
    const nextSettings: Settings = {
      businessName,
      businessInfo,
      currency,
      userName: userName.trim() || userEmail.trim() || "Signed in",
      userEmail: userEmail.trim(),
      lowStockAlerts,
      weeklyDigest,
    };
    setData((current) =>
      areSettingsEqual(current.settings, nextSettings)
        ? current
        : { ...current, settings: nextSettings },
    );
  }, [
    businessInfo,
    businessName,
    currency,
    enabled,
    lowStockAlerts,
    userEmail,
    userName,
    weeklyDigest,
    workspaceId,
  ]);

  const addCategory = useCallback(
    async (input: { name: string; description?: string }) => {
      const targetWorkspaceId = activeWorkspaceIdRef.current;
      if (!targetWorkspaceId) return { ok: false as const, error: "No active workspace." };
      const res = await createCloudCategory(targetWorkspaceId, input);
      if (activeWorkspaceIdRef.current !== targetWorkspaceId) {
        return { ok: false as const, error: "Workspace changed before the category was saved." };
      }
      if (res.ok) {
        await reloadInventory(targetWorkspaceId);
      } else {
        onNotifyErrorRef.current?.(res.error);
      }
      return res;
    },
    [reloadInventory],
  );

  const editCategory = useCallback(
    async (categoryId: string, input: { name: string; description?: string }) => {
      const targetWorkspaceId = activeWorkspaceIdRef.current;
      if (!targetWorkspaceId) return { ok: false as const, error: "No active workspace." };
      const res = await updateCloudCategory(targetWorkspaceId, categoryId, input);
      if (activeWorkspaceIdRef.current !== targetWorkspaceId) {
        return { ok: false as const, error: "Workspace changed before the category was updated." };
      }
      if (res.ok) {
        await reloadInventory(targetWorkspaceId);
      } else {
        onNotifyErrorRef.current?.(res.error);
      }
      return res;
    },
    [reloadInventory],
  );

  const removeCategory = useCallback(
    async (categoryId: string) => {
      const targetWorkspaceId = activeWorkspaceIdRef.current;
      if (!targetWorkspaceId) return { ok: false as const, error: "No active workspace." };
      const res = await deleteCloudCategory(targetWorkspaceId, categoryId);
      if (activeWorkspaceIdRef.current !== targetWorkspaceId) {
        return { ok: false as const, error: "Workspace changed before the category was deleted." };
      }
      if (res.ok) {
        await reloadInventory(targetWorkspaceId);
      } else {
        onNotifyErrorRef.current?.(res.error);
      }
      return res;
    },
    [reloadInventory],
  );

  const addProduct = useCallback(
    async (input: {
      name: string;
      sku: string;
      categoryId?: string;
      description?: string;
      unitCost: number;
      sellingPrice: number;
      initialQuantity?: number;
      reorderLevel: number;
    }) => {
      const targetWorkspaceId = activeWorkspaceIdRef.current;
      if (!targetWorkspaceId) return { ok: false as const, error: "No active workspace." };
      const res = await createCloudProduct(targetWorkspaceId, input);
      if (activeWorkspaceIdRef.current !== targetWorkspaceId) {
        return { ok: false as const, error: "Workspace changed before the product was created." };
      }
      if (res.ok) {
        await reloadInventory(targetWorkspaceId);
      } else {
        onNotifyErrorRef.current?.(res.error);
      }
      return res;
    },
    [reloadInventory],
  );

  const editProduct = useCallback(
    async (
      productId: string,
      input: {
        name: string;
        sku: string;
        categoryId?: string;
        description?: string;
        unitCost: number;
        sellingPrice: number;
        reorderLevel: number;
      },
    ) => {
      const targetWorkspaceId = activeWorkspaceIdRef.current;
      if (!targetWorkspaceId) return { ok: false as const, error: "No active workspace." };
      const res = await updateCloudProduct(targetWorkspaceId, productId, input);
      if (activeWorkspaceIdRef.current !== targetWorkspaceId) {
        return { ok: false as const, error: "Workspace changed before the product was updated." };
      }
      if (res.ok) {
        await reloadInventory(targetWorkspaceId);
      } else {
        onNotifyErrorRef.current?.(res.error);
      }
      return res;
    },
    [reloadInventory],
  );

  const archiveProduct = useCallback(
    async (productId: string) => {
      const targetWorkspaceId = activeWorkspaceIdRef.current;
      if (!targetWorkspaceId) return { ok: false as const, error: "No active workspace." };
      const res = await archiveCloudProduct(targetWorkspaceId, productId);
      if (activeWorkspaceIdRef.current !== targetWorkspaceId) {
        return { ok: false as const, error: "Workspace changed before the product was archived." };
      }
      if (res.ok) {
        await reloadInventory(targetWorkspaceId);
      } else {
        onNotifyErrorRef.current?.(res.error);
      }
      return res;
    },
    [reloadInventory],
  );

  const recordMovement = useCallback(
    async (input: { productId: string; type: MovementType; quantity: number; notes?: string }) => {
      const targetWorkspaceId = activeWorkspaceIdRef.current;
      if (!targetWorkspaceId) return { ok: false as const, error: "No active workspace." };
      const res = await recordCloudStockMovement(targetWorkspaceId, input);
      if (activeWorkspaceIdRef.current !== targetWorkspaceId) {
        return {
          ok: false as const,
          error: "Workspace changed before the stock movement was recorded.",
        };
      }
      if (res.ok) {
        await reloadInventory(targetWorkspaceId);
      } else {
        onNotifyErrorRef.current?.(res.error);
      }
      return res;
    },
    [reloadInventory],
  );

  const reload = useCallback(() => {
    const targetWorkspaceId = activeWorkspaceIdRef.current;
    return enabledRef.current && targetWorkspaceId
      ? reloadInventory(targetWorkspaceId)
      : Promise.resolve();
  }, [reloadInventory]);

  return {
    data,
    selfCategoryAccess,
    loading,
    loadError,
    reload,
    addCategory,
    editCategory,
    removeCategory,
    addProduct,
    editProduct,
    archiveProduct,
    recordMovement,
    movementHasMore,
    loadingMoreMovements,
    movementLoadError,
    totalMovementCount,
    loadMoreMovements,
    fetchMovementsPage,
    fetchAllMovements,
  };
}
