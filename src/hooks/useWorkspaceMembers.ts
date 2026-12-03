import { useCallback, useEffect, useRef, useState } from "react";
import {
  createWorkspaceInvitation,
  listWorkspaceCategories,
  listWorkspaceInvitations,
  listWorkspaceMemberCategoryAccess,
  listWorkspaceMembers,
  mergeMemberCategoryAccess,
  revokeWorkspaceInvitation,
  updateMemberCategoryAccess,
  updateWorkspaceMember,
} from "@/lib/workspaces";
import type {
  AuthActionResult,
  CategoryScope,
  CreateWorkspaceInvitationInput,
  CreateWorkspaceInvitationResultData,
  MembershipStatus,
  UpdateMemberCategoryAccessResultData,
  UpdateWorkspaceMemberResultData,
  WorkspaceCategoryOption,
  WorkspaceInvitationRecord,
  WorkspaceMemberRecord,
  WorkspaceRole,
} from "@/types/auth";

export function useWorkspaceMembers({
  workspaceId,
  enabled,
  canViewMembers = true,
  canManageMembers = false,
}: {
  workspaceId: string | null;
  enabled: boolean;
  canViewMembers?: boolean;
  canManageMembers?: boolean;
}) {
  const [members, setMembers] = useState<WorkspaceMemberRecord[]>([]);
  const [categories, setCategories] = useState<WorkspaceCategoryOption[]>([]);
  const [invitations, setInvitations] = useState<WorkspaceInvitationRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [categoriesLoadError, setCategoriesLoadError] = useState<string | null>(null);
  const [invitationsLoadError, setInvitationsLoadError] = useState<string | null>(null);
  const [updatingMemberId, setUpdatingMemberId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const activeWorkspaceIdRef = useRef(workspaceId);
  activeWorkspaceIdRef.current = workspaceId;
  const fetchSeqRef = useRef(0);
  const updatingRef = useRef(false);

  const fetchMembersForWorkspace = useCallback(
    async (targetWorkspaceId: string) => {
      if (!canViewMembers && !canManageMembers) {
        setMembers([]);
        setCategories([]);
        setInvitations([]);
        setLoadError(null);
        setCategoriesLoadError(null);
        setInvitationsLoadError(null);
        setLoading(false);
        return { ok: true as const, data: [] as WorkspaceMemberRecord[] };
      }

      const reqSeq = ++fetchSeqRef.current;
      setLoading(true);
      setLoadError(null);
      setCategoriesLoadError(null);
      setInvitationsLoadError(null);

      const [membersResult, accessResult, categoriesResult, invitationsResult] = await Promise.all([
        listWorkspaceMembers(targetWorkspaceId),
        listWorkspaceMemberCategoryAccess(targetWorkspaceId),
        listWorkspaceCategories(targetWorkspaceId),
        canManageMembers
          ? listWorkspaceInvitations(targetWorkspaceId)
          : Promise.resolve({ ok: true as const, data: [] as WorkspaceInvitationRecord[] }),
      ]);

      if (activeWorkspaceIdRef.current !== targetWorkspaceId || fetchSeqRef.current !== reqSeq) {
        return membersResult;
      }

      if (categoriesResult.ok) {
        setCategories(categoriesResult.data);
        setCategoriesLoadError(null);
      } else {
        setCategories([]);
        if (canManageMembers) {
          setCategoriesLoadError(categoriesResult.error);
        }
      }

      if (invitationsResult.ok) {
        setInvitations(invitationsResult.data);
        setInvitationsLoadError(null);
      } else {
        setInvitations([]);
        if (canManageMembers) {
          setInvitationsLoadError(invitationsResult.error);
        }
      }

      if (membersResult.ok) {
        if (accessResult.ok) {
          setMembers(mergeMemberCategoryAccess(membersResult.data, accessResult.data));
          setLoadError(null);
        } else {
          setMembers(membersResult.data);
          setLoadError(accessResult.error);
        }
      } else {
        setLoadError(membersResult.error);
      }

      setLoading(false);
      return membersResult;
    },
    [canManageMembers, canViewMembers],
  );

  useEffect(() => {
    fetchSeqRef.current += 1;
    updatingRef.current = false;
    setMembers([]);
    setCategories([]);
    setInvitations([]);
    setLoadError(null);
    setCategoriesLoadError(null);
    setInvitationsLoadError(null);
    setActionError(null);
    setActionSuccess(null);
    setUpdatingMemberId(null);

    if (!enabled || !workspaceId) {
      setLoading(false);
      return;
    }

    void fetchMembersForWorkspace(workspaceId);
  }, [enabled, fetchMembersForWorkspace, workspaceId]);

  const refreshMembers = useCallback(async () => {
    if (!enabled || !workspaceId) return;
    await fetchMembersForWorkspace(workspaceId);
  }, [enabled, fetchMembersForWorkspace, workspaceId]);

  const clearFeedback = useCallback(() => {
    setActionError(null);
    setActionSuccess(null);
  }, []);

  const updateMember = useCallback(
    async (input: {
      memberId: string;
      newRole?: WorkspaceRole;
      newStatus?: MembershipStatus;
    }): Promise<AuthActionResult<UpdateWorkspaceMemberResultData>> => {
      if (updatingRef.current) {
        return { ok: false, error: "Another membership update is currently in progress." };
      }
      if (!enabled || !workspaceId) {
        return { ok: false, error: "Select an active workspace before managing members." };
      }

      const targetWorkspaceId = workspaceId;
      updatingRef.current = true;
      setUpdatingMemberId(input.memberId);
      setActionError(null);
      setActionSuccess(null);

      try {
        const result = await updateWorkspaceMember({
          workspaceId: targetWorkspaceId,
          memberId: input.memberId,
          newRole: input.newRole,
          newStatus: input.newStatus,
        });

        if (activeWorkspaceIdRef.current !== targetWorkspaceId) {
          return {
            ok: false,
            error: "The selected workspace changed before the membership update completed.",
          };
        }

        if (!result.ok) {
          setActionError(result.error);
          await fetchMembersForWorkspace(targetWorkspaceId);
          return result;
        }

        await fetchMembersForWorkspace(targetWorkspaceId);

        if (activeWorkspaceIdRef.current === targetWorkspaceId) {
          if (input.newRole && input.newStatus) {
            setActionSuccess("Member role and status updated.");
          } else if (input.newRole) {
            setActionSuccess(`Member role updated to ${input.newRole}.`);
          } else if (input.newStatus === "suspended") {
            setActionSuccess("Member suspended.");
          } else if (input.newStatus === "active") {
            setActionSuccess("Member reactivated.");
          }
        }

        return result;
      } finally {
        updatingRef.current = false;
        setUpdatingMemberId(null);
      }
    },
    [enabled, fetchMembersForWorkspace, workspaceId],
  );

  const updateCategoryAccess = useCallback(
    async (input: {
      workspaceId?: string;
      memberId: string;
      categoryScope: CategoryScope;
      includeUncategorized: boolean;
      categoryIds: string[];
    }): Promise<AuthActionResult<UpdateMemberCategoryAccessResultData>> => {
      if (updatingRef.current) {
        return { ok: false, error: "Another membership update is currently in progress." };
      }
      if (!enabled || !workspaceId || !canManageMembers) {
        return {
          ok: false,
          error: "You do not have permission to update member category access.",
        };
      }

      if (input.workspaceId && input.workspaceId !== workspaceId) {
        return {
          ok: false,
          error:
            "The active workspace changed. Reopen category permissions for the current workspace.",
        };
      }

      const targetWorkspaceId = workspaceId;
      updatingRef.current = true;
      setUpdatingMemberId(input.memberId);
      setActionError(null);
      setActionSuccess(null);

      try {
        const result = await updateMemberCategoryAccess({
          workspaceId: targetWorkspaceId,
          memberId: input.memberId,
          categoryScope: input.categoryScope,
          includeUncategorized: input.includeUncategorized,
          categoryIds: input.categoryIds,
        });

        if (activeWorkspaceIdRef.current !== targetWorkspaceId) {
          return {
            ok: false,
            error:
              "The selected workspace changed before the category permission update completed.",
          };
        }

        if (!result.ok) {
          setActionError(result.error);
          await fetchMembersForWorkspace(targetWorkspaceId);
          return result;
        }

        await fetchMembersForWorkspace(targetWorkspaceId);

        if (activeWorkspaceIdRef.current === targetWorkspaceId) {
          setActionSuccess("Member category permissions updated.");
        }

        return result;
      } finally {
        updatingRef.current = false;
        setUpdatingMemberId(null);
      }
    },
    [canManageMembers, enabled, fetchMembersForWorkspace, workspaceId],
  );

  const createInvitation = useCallback(
    async (input: {
      email: string;
      role: WorkspaceRole;
      categoryScope: CategoryScope;
      includeUncategorized: boolean;
      categoryIds: string[];
    }): Promise<AuthActionResult<CreateWorkspaceInvitationResultData>> => {
      if (!enabled || !workspaceId || !canManageMembers) {
        return { ok: false, error: "You do not have permission to create invitations." };
      }

      const targetWorkspaceId = workspaceId;
      setActionError(null);
      setActionSuccess(null);

      const result = await createWorkspaceInvitation({
        workspaceId: targetWorkspaceId,
        email: input.email,
        role: input.role,
        categoryScope: input.categoryScope,
        includeUncategorized: input.includeUncategorized,
        categoryIds: input.categoryIds,
      });

      if (!result.ok) {
        setActionError(result.error);
        return result;
      }

      setActionSuccess(`Invitation created and sent to ${input.email}.`);
      await fetchMembersForWorkspace(targetWorkspaceId);
      return result;
    },
    [canManageMembers, enabled, fetchMembersForWorkspace, workspaceId],
  );

  const revokeInvitation = useCallback(
    async (invitationId: string): Promise<AuthActionResult<{ success: boolean; invitationId: string }>> => {
      if (!enabled || !workspaceId || !canManageMembers) {
        return { ok: false, error: "You do not have permission to revoke invitations." };
      }

      const targetWorkspaceId = workspaceId;
      setActionError(null);
      setActionSuccess(null);

      const result = await revokeWorkspaceInvitation(targetWorkspaceId, invitationId);
      if (!result.ok) {
        setActionError(result.error);
        return result;
      }

      setActionSuccess("Invitation revoked.");
      await fetchMembersForWorkspace(targetWorkspaceId);
      return result;
    },
    [canManageMembers, enabled, fetchMembersForWorkspace, workspaceId],
  );

  return {
    members,
    categories,
    invitations,
    loading,
    loadError,
    categoriesLoadError,
    invitationsLoadError,
    updatingMemberId,
    actionError,
    actionSuccess,
    clearFeedback,
    refreshMembers,
    updateMember,
    updateCategoryAccess,
    createInvitation,
    revokeInvitation,
  };
}

