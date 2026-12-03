import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createWorkspace,
  persistSelectedWorkspaceId,
  readPersistedWorkspaceId,
  resolveSelectedMembership,
} from "@/lib/workspaces";
import type {
  AuthActionResult,
  CreateWorkspaceInput,
  CreateWorkspaceResultData,
  WorkspaceMembershipSummary,
} from "@/types/auth";

export function useWorkspaceSelection({
  userId,
  memberships,
  membershipsLoaded,
  onMembershipCreated,
  onRefreshAccountData,
}: {
  userId: string | null;
  memberships: WorkspaceMembershipSummary[];
  membershipsLoaded: boolean;
  onMembershipCreated: (membership: WorkspaceMembershipSummary) => void;
  onRefreshAccountData: () => Promise<void>;
}) {
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(() =>
    readPersistedWorkspaceId(userId),
  );
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const creatingRef = useRef(false);
  const currentUserIdRef = useRef(userId);
  currentUserIdRef.current = userId;

  useEffect(() => {
    setCreateError(null);
    if (!userId) {
      setSelectedWorkspaceId(null);
      return;
    }
    setSelectedWorkspaceId(readPersistedWorkspaceId(userId));
  }, [userId]);

  useEffect(() => {
    if (!userId || !membershipsLoaded) return;
    const resolved = resolveSelectedMembership(memberships, selectedWorkspaceId);
    const nextId = resolved?.workspaceId ?? null;
    if (nextId !== selectedWorkspaceId) {
      setSelectedWorkspaceId(nextId);
    }
    persistSelectedWorkspaceId(userId, nextId);
  }, [memberships, membershipsLoaded, selectedWorkspaceId, userId]);

  const activeMembership = useMemo(
    () => (userId ? resolveSelectedMembership(memberships, selectedWorkspaceId) : null),
    [memberships, selectedWorkspaceId, userId],
  );

  const selectWorkspace = useCallback(
    (workspaceId: string) => {
      if (!userId) return;
      const valid = memberships.some((membership) => membership.workspaceId === workspaceId);
      if (!valid) return;
      setSelectedWorkspaceId(workspaceId);
      persistSelectedWorkspaceId(userId, workspaceId);
    },
    [memberships, userId],
  );

  const handleCreateWorkspace = useCallback(
    async (input: CreateWorkspaceInput): Promise<AuthActionResult<CreateWorkspaceResultData>> => {
      if (creatingRef.current) {
        return { ok: false, error: "Workspace creation is already in progress." };
      }
      if (!userId) {
        return { ok: false, error: "Sign in before creating a workspace." };
      }

      creatingRef.current = true;
      setCreatingWorkspace(true);
      setCreateError(null);
      const targetUserId = userId;

      try {
        const result = await createWorkspace(input);
        if (currentUserIdRef.current !== targetUserId) {
          return { ok: false, error: "Your session changed while creating the workspace." };
        }
        if (!result.ok) {
          setCreateError(result.error);
          return result;
        }

        persistSelectedWorkspaceId(targetUserId, result.data.workspaceId);
        setSelectedWorkspaceId(result.data.workspaceId);
        onMembershipCreated(result.data.membership);
        await onRefreshAccountData();
        return result;
      } finally {
        creatingRef.current = false;
        setCreatingWorkspace(false);
      }
    },
    [onMembershipCreated, onRefreshAccountData, userId],
  );

  const clearCreateError = useCallback(() => {
    setCreateError(null);
  }, []);

  return {
    selectedWorkspaceId: activeMembership?.workspaceId ?? null,
    activeMembership,
    creatingWorkspace,
    createError,
    selectWorkspace,
    createWorkspace: handleCreateWorkspace,
    clearCreateError,
  };
}
