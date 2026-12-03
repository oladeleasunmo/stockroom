import { useCallback, useEffect, useRef, useState } from "react";
import { canEditWorkspaceSettings, updateWorkspaceSettings } from "@/lib/workspaces";
import type {
  AuthActionResult,
  UpdateWorkspaceSettingsInput,
  WorkspaceMembershipSummary,
  WorkspaceSummary,
} from "@/types/auth";

export function useWorkspaceSettings({
  activeMembership,
  onWorkspaceUpdated,
  onRefreshAccountData,
}: {
  activeMembership: WorkspaceMembershipSummary | null;
  onWorkspaceUpdated: (workspace: WorkspaceSummary) => void;
  onRefreshAccountData: () => Promise<void>;
}) {
  const workspaceId = activeMembership?.workspaceId ?? null;
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const savingRef = useRef(false);
  const activeWorkspaceIdRef = useRef(workspaceId);
  activeWorkspaceIdRef.current = workspaceId;
  const seqRef = useRef(0);

  useEffect(() => {
    seqRef.current += 1;
    setSaveError(null);
    setSaveSuccess(null);
    setSaving(false);
    savingRef.current = false;
  }, [workspaceId]);

  const clearFeedback = useCallback(() => {
    setSaveError(null);
    setSaveSuccess(null);
  }, []);

  const saveSettings = useCallback(
    async (input: UpdateWorkspaceSettingsInput): Promise<AuthActionResult<WorkspaceSummary>> => {
      if (savingRef.current) {
        return { ok: false, error: "Workspace settings are already being saved." };
      }

      if (!activeMembership || !workspaceId) {
        return { ok: false, error: "Select an active workspace before updating settings." };
      }

      if (!canEditWorkspaceSettings(activeMembership)) {
        const message = "Only workspace owners and admins can edit workspace settings.";
        setSaveError(message);
        setSaveSuccess(null);
        return { ok: false, error: message };
      }

      const targetWorkspaceId = workspaceId;
      const reqSeq = ++seqRef.current;
      savingRef.current = true;
      setSaving(true);
      setSaveError(null);
      setSaveSuccess(null);

      try {
        const result = await updateWorkspaceSettings(targetWorkspaceId, input);
        if (activeWorkspaceIdRef.current !== targetWorkspaceId || seqRef.current !== reqSeq) {
          return {
            ok: false,
            error: "The selected workspace changed before settings finished saving.",
          };
        }

        if (!result.ok) {
          setSaveError(result.error);
          return result;
        }

        onWorkspaceUpdated(result.data);
        await onRefreshAccountData();

        if (activeWorkspaceIdRef.current === targetWorkspaceId && seqRef.current === reqSeq) {
          setSaveSuccess("Workspace settings updated.");
        }

        return result;
      } finally {
        if (seqRef.current === reqSeq) {
          savingRef.current = false;
          setSaving(false);
        }
      }
    },
    [activeMembership, onRefreshAccountData, onWorkspaceUpdated, workspaceId],
  );

  return {
    saving,
    saveError,
    saveSuccess,
    clearFeedback,
    saveSettings,
  };
}
