import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  buildLocationWithoutAuthError,
  clearPendingPasswordRecovery,
  extractAuthCallbackErrorFromLocation,
  fetchOwnProfile,
  fetchWorkspaceMemberships,
  getCurrentSession,
  getVerifiedUser,
  isAuthAvailable,
  isSessionInvalidError,
  persistPendingPasswordRecovery,
  readPendingPasswordRecovery,
  requestPasswordReset,
  saveOwnProfileWithAvatar,
  signInWithEmail,
  signOutFromCloud,
  signUpWithEmail,
  subscribeToAuthState,
  updateUserPassword,
} from "@/lib/auth";
import {
  clearPersistedWorkspaceId,
  mergeCreatedMembership,
  mergeUpdatedWorkspace,
} from "@/lib/workspaces";
import type {
  AuthActionResult,
  AuthMode,
  AuthSessionState,
  AuthStatus,
  UpdateOwnProfileInput,
  UserProfile,
  WorkspaceMembershipSummary,
  WorkspaceSummary,
} from "@/types/auth";

export const AUTH_MODE_STORAGE_KEY = "stockroom-auth-mode";

function consumeAuthCallbackErrorFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  const callbackError = extractAuthCallbackErrorFromLocation(window.location);
  if (!callbackError) return null;
  try {
    const cleaned = buildLocationWithoutAuthError(window.location);
    window.history.replaceState(null, "", cleaned);
  } catch {
    // Ignore history API restrictions.
  }
  return callbackError;
}

function readPersistedAuthMode(configured: boolean): AuthMode {
  if (!configured) return "local-demo";
  if (typeof globalThis.localStorage === "undefined") return "cloud";
  try {
    return globalThis.localStorage.getItem(AUTH_MODE_STORAGE_KEY) === "local-demo"
      ? "local-demo"
      : "cloud";
  } catch {
    return "cloud";
  }
}

function persistAuthMode(mode: AuthMode): void {
  if (typeof globalThis.localStorage === "undefined") return;
  try {
    if (mode === "local-demo") {
      globalThis.localStorage.setItem(AUTH_MODE_STORAGE_KEY, "local-demo");
    } else {
      globalThis.localStorage.removeItem(AUTH_MODE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage write restrictions for UI mode preference.
  }
}

export function useAuthSession() {
  const configured = isAuthAvailable();

  const [status, setStatus] = useState<AuthStatus>(() =>
    configured ? "initializing" : "unavailable",
  );
  const [mode, setMode] = useState<AuthMode>(() => readPersistedAuthMode(configured));
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [memberships, setMemberships] = useState<WorkspaceMembershipSummary[]>([]);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [membershipsLoaded, setMembershipsLoaded] = useState(false);
  const [loadingAccountData, setLoadingAccountData] = useState(false);
  const [passwordRecoveryPending, setPasswordRecoveryPending] = useState(false);
  const [passwordRecoveryComplete, setPasswordRecoveryComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const authSeqRef = useRef(0);
  const accountSeqRef = useRef(0);
  const prevSessionRef = useRef<Session | null>(null);
  const manualSignOutRef = useRef(false);

  const clearAccountData = useCallback(() => {
    accountSeqRef.current += 1;
    setProfile(null);
    setMemberships([]);
    setProfileLoaded(false);
    setMembershipsLoaded(false);
    setLoadingAccountData(false);
  }, []);

  // Subscribe to auth state changes & restore initial session safely.
  // Never perform async database queries inside onAuthStateChange callback.
  useEffect(() => {
    if (!configured) {
      setStatus("unavailable");
      setMode("local-demo");
      return;
    }

    let active = true;
    const initSeq = authSeqRef.current;

    const unsubscribe = subscribeToAuthState((event, nextSession) => {
      if (!active) return;
      authSeqRef.current += 1;

      const prevUserId = prevSessionRef.current?.user?.id ?? null;
      const nextUserId = nextSession?.user?.id ?? null;
      const hadPreviousSession = prevSessionRef.current !== null;
      prevSessionRef.current = nextSession;

      if (event === "SIGNED_OUT") {
        const wasManual = manualSignOutRef.current;
        manualSignOutRef.current = false;
        clearPendingPasswordRecovery();
        setPasswordRecoveryPending(false);
        setPasswordRecoveryComplete(false);
        clearPersistedWorkspaceId(prevUserId);
        setSession(null);
        setStatus("unauthenticated");
        clearAccountData();
        if (hadPreviousSession && !wasManual) {
          setError("Your session has expired. Please sign in again.");
          persistAuthMode("cloud");
          setMode("cloud");
        }
        return;
      }

      manualSignOutRef.current = false;

      if (prevUserId && nextUserId && prevUserId !== nextUserId) {
        clearPendingPasswordRecovery();
        setPasswordRecoveryPending(false);
        setPasswordRecoveryComplete(false);
        clearPersistedWorkspaceId(prevUserId);
        clearAccountData();
      }

      setSession(nextSession);

      if (nextSession) {
        const isRecoveryEvent = event === "PASSWORD_RECOVERY";
        const matchesPersistedRecovery =
          Boolean(nextUserId) && readPendingPasswordRecovery() === nextUserId;

        if (isRecoveryEvent) {
          persistPendingPasswordRecovery(nextUserId);
          setPasswordRecoveryPending(true);
          setPasswordRecoveryComplete(false);
          persistAuthMode("cloud");
          setMode("cloud");
        } else if (matchesPersistedRecovery) {
          setPasswordRecoveryPending(true);
          setPasswordRecoveryComplete(false);
          persistAuthMode("cloud");
          setMode("cloud");
        } else if (event === "SIGNED_IN") {
          persistAuthMode("cloud");
          setMode("cloud");
        }

        setStatus("authenticated");
        setError(null);
      } else {
        clearPendingPasswordRecovery();
        setPasswordRecoveryPending(false);
        setPasswordRecoveryComplete(false);
        setStatus("unauthenticated");
        clearAccountData();
        const callbackError = consumeAuthCallbackErrorFromUrl();
        if (callbackError) {
          persistAuthMode("cloud");
          setMode("cloud");
          setError(callbackError);
        }
      }
    });

    void getCurrentSession().then((result) => {
      if (!active || authSeqRef.current !== initSeq) return;
      if (!result.ok) {
        clearPendingPasswordRecovery();
        setPasswordRecoveryPending(false);
        setPasswordRecoveryComplete(false);
        prevSessionRef.current = null;
        setSession(null);
        setStatus("unauthenticated");
        clearAccountData();
        const callbackError = consumeAuthCallbackErrorFromUrl();
        if (callbackError) {
          persistAuthMode("cloud");
          setMode("cloud");
        }
        setError(callbackError ?? result.error);
        return;
      }
      const restored = result.data;
      prevSessionRef.current = restored;
      setSession(restored);
      if (restored) {
        const restoredUserId = restored.user?.id ?? null;
        if (restoredUserId && readPendingPasswordRecovery() === restoredUserId) {
          setPasswordRecoveryPending(true);
          setPasswordRecoveryComplete(false);
          persistAuthMode("cloud");
          setMode("cloud");
        }
        setStatus("authenticated");
      } else {
        clearPendingPasswordRecovery();
        setPasswordRecoveryPending(false);
        setPasswordRecoveryComplete(false);
        setStatus("unauthenticated");
        clearAccountData();
        const callbackError = consumeAuthCallbackErrorFromUrl();
        if (callbackError) {
          persistAuthMode("cloud");
          setMode("cloud");
          setError(callbackError);
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [clearAccountData, configured]);

  const userId = session?.user?.id ?? null;

  const loadAccountData = useCallback(
    async (targetUserId: string) => {
      const reqSeq = ++accountSeqRef.current;
      setLoadingAccountData(true);

      const [profileResult, membershipsResult] = await Promise.all([
        fetchOwnProfile(targetUserId),
        fetchWorkspaceMemberships(targetUserId),
      ]);

      if (accountSeqRef.current !== reqSeq) return;

      const possibleAuthError =
        (!profileResult.ok && isSessionInvalidError(profileResult.error) && profileResult.error) ||
        (!membershipsResult.ok &&
          isSessionInvalidError(membershipsResult.error) &&
          membershipsResult.error);

      if (possibleAuthError) {
        const verified = await getVerifiedUser();
        if (accountSeqRef.current !== reqSeq) return;
        if (!verified.ok || !verified.data) {
          manualSignOutRef.current = true;
          await signOutFromCloud();
          if (accountSeqRef.current !== reqSeq) return;
          clearPendingPasswordRecovery();
          setPasswordRecoveryPending(false);
          setPasswordRecoveryComplete(false);
          clearPersistedWorkspaceId(targetUserId);
          prevSessionRef.current = null;
          setSession(null);
          setStatus("unauthenticated");
          clearAccountData();
          persistAuthMode("cloud");
          setMode("cloud");
          setError("Your session has expired. Please sign in again.");
          return;
        }
      }

      if (profileResult.ok) {
        setProfile(profileResult.data);
        setProfileLoaded(true);
      } else {
        setProfile(null);
        setProfileLoaded(false);
      }

      if (membershipsResult.ok) {
        setMemberships(membershipsResult.data);
        setMembershipsLoaded(true);
      } else {
        setMemberships([]);
        setMembershipsLoaded(false);
      }

      if (!profileResult.ok && !membershipsResult.ok) {
        setError(
          membershipsResult.error === profileResult.error
            ? membershipsResult.error
            : `${membershipsResult.error} (${profileResult.error})`,
        );
      } else if (!membershipsResult.ok) {
        setError(membershipsResult.error);
      } else if (!profileResult.ok) {
        setError(profileResult.error);
      } else {
        setError(null);
      }

      setLoadingAccountData(false);
    },
    [clearAccountData],
  );

  useEffect(() => {
    if (!configured || status !== "authenticated" || !userId || passwordRecoveryPending) {
      return;
    }
    void loadAccountData(userId);
  }, [configured, loadAccountData, passwordRecoveryPending, status, userId]);

  const signIn = useCallback(async (email: string, password: string) => {
    setError(null);
    clearPendingPasswordRecovery();
    setPasswordRecoveryPending(false);
    setPasswordRecoveryComplete(false);
    const result = await signInWithEmail(email, password);
    if (!result.ok) {
      setError(result.error);
    } else if (result.data.session) {
      persistAuthMode("cloud");
      setMode("cloud");
    }
    return result;
  }, []);

  const signUp = useCallback(
    async (input: {
      email: string;
      password: string;
      fullName?: string;
      emailRedirectTo?: string;
    }) => {
      setError(null);
      clearPendingPasswordRecovery();
      setPasswordRecoveryPending(false);
      setPasswordRecoveryComplete(false);
      const result = await signUpWithEmail(input);
      if (!result.ok) {
        setError(result.error);
      } else if (result.data.session) {
        persistAuthMode("cloud");
        setMode("cloud");
      }
      return result;
    },
    [],
  );

  const signOut = useCallback(async () => {
    setError(null);
    const activeUserId = prevSessionRef.current?.user?.id ?? null;
    manualSignOutRef.current = true;
    const result = await signOutFromCloud();
    if (!result.ok) {
      manualSignOutRef.current = false;
      setError(result.error);
      return result;
    }
    authSeqRef.current += 1;
    clearPendingPasswordRecovery();
    setPasswordRecoveryPending(false);
    setPasswordRecoveryComplete(false);
    clearPersistedWorkspaceId(activeUserId);
    prevSessionRef.current = null;
    setSession(null);
    setStatus(configured ? "unauthenticated" : "unavailable");
    clearAccountData();
    if (configured) {
      persistAuthMode("cloud");
      setMode("cloud");
    }
    return result;
  }, [clearAccountData, configured]);

  const resetPassword = useCallback(async (email: string, redirectTo?: string) => {
    setError(null);
    const result = await requestPasswordReset(email, redirectTo);
    if (!result.ok) {
      setError(result.error);
    }
    return result;
  }, []);

  const updatePassword = useCallback(
    async (newPassword: string): Promise<AuthActionResult<null>> => {
      setError(null);
      const activeUserId = prevSessionRef.current?.user?.id ?? null;
      const result = await updateUserPassword(newPassword);

      if (!result.ok) {
        if (isSessionInvalidError(result.error)) {
          const expiredMessage =
            "Your password reset link or session has expired. Please request a new reset email.";
          manualSignOutRef.current = true;
          await signOutFromCloud();
          authSeqRef.current += 1;
          clearPendingPasswordRecovery();
          setPasswordRecoveryPending(false);
          setPasswordRecoveryComplete(false);
          clearPersistedWorkspaceId(activeUserId);
          prevSessionRef.current = null;
          setSession(null);
          setStatus(configured ? "unauthenticated" : "unavailable");
          clearAccountData();
          if (configured) {
            persistAuthMode("cloud");
            setMode("cloud");
          }
          setError(expiredMessage);
          return { ok: false, error: expiredMessage };
        }

        setError(result.error);
        return { ok: false, error: result.error };
      }

      clearPendingPasswordRecovery();
      setPasswordRecoveryPending(false);
      setPasswordRecoveryComplete(true);
      return { ok: true, data: null };
    },
    [clearAccountData, configured],
  );

  const dismissPasswordRecoveryComplete = useCallback(() => {
    setPasswordRecoveryComplete(false);
    setError(null);
  }, []);

  const enterLocalDemo = useCallback(() => {
    if (passwordRecoveryPending || passwordRecoveryComplete) {
      return;
    }
    setError(null);
    persistAuthMode("local-demo");
    setMode("local-demo");
  }, [passwordRecoveryComplete, passwordRecoveryPending]);

  const exitLocalDemo = useCallback(() => {
    setError(null);
    if (!configured) return;
    persistAuthMode("cloud");
    setMode("cloud");
  }, [configured]);

  const refreshAccountData = useCallback(async () => {
    if (!configured || status !== "authenticated" || !userId || passwordRecoveryPending) return;
    await loadAccountData(userId);
  }, [configured, loadAccountData, passwordRecoveryPending, status, userId]);

  const upsertMembership = useCallback(
    (membership: WorkspaceMembershipSummary) => {
      if (!configured || status !== "authenticated" || !userId) return;
      setMemberships((current) => mergeCreatedMembership(current, membership));
      setMembershipsLoaded(true);
      setError(null);
    },
    [configured, status, userId],
  );

  const upsertWorkspaceSummary = useCallback(
    (workspace: WorkspaceSummary) => {
      if (!configured || status !== "authenticated" || !userId) return;
      setMemberships((current) => mergeUpdatedWorkspace(current, workspace));
    },
    [configured, status, userId],
  );

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const updateProfile = useCallback(
    async (input: UpdateOwnProfileInput): Promise<AuthActionResult<UserProfile>> => {
      if (!configured || status !== "authenticated" || !userId || passwordRecoveryPending) {
        return { ok: false, error: "Sign in to update your profile." };
      }
      const result = await saveOwnProfileWithAvatar(userId, {
        ...input,
        previousAvatarUrl: input.previousAvatarUrl ?? profile?.avatarUrl ?? null,
      });
      if (!result.ok) {
        if (isSessionInvalidError(result.error)) {
          const verified = await getVerifiedUser();
          if (!verified.ok || !verified.data) {
            const expiredMessage = "Your session has expired. Please sign in again.";
            manualSignOutRef.current = true;
            await signOutFromCloud();
            authSeqRef.current += 1;
            clearPendingPasswordRecovery();
            setPasswordRecoveryPending(false);
            setPasswordRecoveryComplete(false);
            clearPersistedWorkspaceId(userId);
            prevSessionRef.current = null;
            setSession(null);
            setStatus("unauthenticated");
            clearAccountData();
            persistAuthMode("cloud");
            setMode("cloud");
            setError(expiredMessage);
            return { ok: false, error: expiredMessage };
          }
        }
        return result;
      }

      setProfile(result.data);
      setProfileLoaded(true);
      setError(null);
      return result;
    },
    [clearAccountData, configured, passwordRecoveryPending, profile?.avatarUrl, status, userId],
  );

  const state: AuthSessionState = {
    status,
    mode,
    isConfigured: configured,
    session,
    user: session?.user ?? null,
    profile,
    memberships,
    profileLoaded,
    membershipsLoaded,
    loadingAccountData,
    passwordRecoveryPending,
    passwordRecoveryComplete,
    error,
  };

  return {
    ...state,
    signIn,
    signUp,
    signOut,
    resetPassword,
    updatePassword,
    dismissPasswordRecoveryComplete,
    enterLocalDemo,
    exitLocalDemo,
    refreshAccountData,
    upsertMembership,
    upsertWorkspaceSummary,
    updateProfile,
    clearError,
  };
}
