import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { ProfileEditModal } from "@/features/settings/UserProfileCard";
import { CreateWorkspaceModal } from "@/features/workspaces/CreateWorkspaceModal";
import type { ThemeMode } from "@/hooks/useTheme";
import { resolveProfileAvatarUrl, resolveProfileDisplayName } from "@/lib/auth";
import type { PendingInvitationErrorState } from "@/lib/workspaces";
import type {
  AuthActionResult,
  CreateWorkspaceInput,
  CreateWorkspaceResultData,
  UpdateOwnProfileInput,
  UserProfile,
} from "@/types/auth";

export function NoWorkspacePage({
  user,
  profile,
  error,
  invitationError = null,
  onDismissInvitation,
  onRetryInvitation,
  refreshing,
  creatingWorkspace = false,
  createError = null,
  onClearCreateError,
  onCreateWorkspace,
  onRefresh,
  onSignOut,
  onEnterLocalDemo,
  profileLoaded,
  onUpdateProfile,
  theme = "light",
  onToggleTheme,
}: {
  user: User | null;
  profile: UserProfile | null;
  error: string | null;
  invitationError?: PendingInvitationErrorState | null;
  onDismissInvitation?: () => void;
  onRetryInvitation?: () => void;
  refreshing: boolean;
  creatingWorkspace?: boolean;
  createError?: string | null;
  onClearCreateError?: () => void;
  onCreateWorkspace?: (
    input: CreateWorkspaceInput,
  ) => Promise<AuthActionResult<CreateWorkspaceResultData>>;
  onRefresh: () => Promise<void>;
  onSignOut: () => Promise<AuthActionResult<null>>;
  onEnterLocalDemo: () => void;
  profileLoaded?: boolean;
  onUpdateProfile?: (input: UpdateOwnProfileInput) => Promise<AuthActionResult<UserProfile>>;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const displayName = resolveProfileDisplayName(profile, user);
  const displayEmail = profile?.email || user?.email || "";
  const resolvedAvatarUrl = resolveProfileAvatarUrl(
    profile,
    profileLoaded ?? Boolean(profile),
    user,
  );
  const visibleError = actionError ?? error;
  const busy = signingOut || refreshing || creatingWorkspace;

  const handleSignOut = async () => {
    setActionError(null);
    setSigningOut(true);
    const result = await onSignOut();
    setSigningOut(false);
    if (!result.ok) {
      setActionError(result.error);
    }
  };

  return (
    <main className="gate-shell">
      <section className="panel gate-card" aria-label="Workspace access required">
        <div className="gate-header">
          <div className="auth-brand">
            <div className="brand-mark" aria-hidden="true">
              S
            </div>
            <div>
              <strong>STOCKROOM</strong>
              <span>Workspace hub</span>
            </div>
          </div>
          {onToggleTheme && (
            <button
              type="button"
              className="icon-button"
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              onClick={onToggleTheme}
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} />
            </button>
          )}
        </div>

        <div className="gate-body">
          <h1>Create your first workspace</h1>
          <p className="gate-subtitle">
            Your cloud account is signed in, and you are not a member of any workspace yet. Create a
            new Stockroom workspace to get started, ask an existing workspace owner for access, or
            explore the browser-only local demo.
          </p>

          {(displayName || displayEmail) && (
            <div className="gate-identity gate-identity-row">
              <div className="gate-identity-user">
                <UserAvatar
                  name={displayName || displayEmail}
                  avatarUrl={resolvedAvatarUrl}
                  className="hub-account-avatar"
                />
                <div>
                  <strong>{displayName || displayEmail}</strong>
                  {displayName && displayEmail && <span>{displayEmail}</span>}
                </div>
              </div>
              {onUpdateProfile && (
                <Button
                  type="button"
                  variant="secondary"
                  icon="edit"
                  disabled={busy}
                  onClick={() => setProfileEditOpen(true)}
                >
                  Edit profile
                </Button>
              )}
            </div>
          )}

          {invitationError && (
            <div className="inline-alert error" role="alert" aria-live="polite">
              <div>
                <strong>Workspace invitation error:</strong> {invitationError.message}
              </div>
              {invitationError.kind === "email_mismatch" && (
                <div>
                  Sign out and sign in with the invited email address to join the workspace, or
                  dismiss this invitation.
                </div>
              )}
              {invitationError.kind === "unconfirmed_email" && (
                <div>
                  Confirm your email address using the link sent to your inbox, then retry joining.
                </div>
              )}
              <div className="gate-actions" style={{ marginTop: "10px" }}>
                {invitationError.kind === "email_mismatch" && (
                  <Button variant="primary" icon="logOut" disabled={busy} onClick={handleSignOut}>
                    {signingOut ? "Signing out…" : "Sign out & switch account"}
                  </Button>
                )}
                {(invitationError.kind === "transient" ||
                  invitationError.kind === "unconfirmed_email") &&
                  onRetryInvitation && (
                    <Button
                      variant="primary"
                      icon="refresh"
                      disabled={busy}
                      onClick={onRetryInvitation}
                    >
                      Retry invitation
                    </Button>
                  )}
                {onDismissInvitation && (
                  <Button variant="ghost" disabled={busy} onClick={onDismissInvitation}>
                    Dismiss invitation
                  </Button>
                )}
              </div>
            </div>
          )}

          {visibleError && (
            <div className="inline-alert error" role="alert" aria-live="polite">
              {visibleError}
            </div>
          )}

          <div className="gate-actions">
            {onCreateWorkspace && (
              <Button
                variant={invitationError?.kind === "email_mismatch" ? "secondary" : "primary"}
                icon="plus"
                disabled={busy}
                onClick={() => {
                  onClearCreateError?.();
                  setCreateOpen(true);
                }}
              >
                Create workspace
              </Button>
            )}
            <Button
              variant={onCreateWorkspace ? "secondary" : "primary"}
              icon="logOut"
              disabled={busy}
              onClick={handleSignOut}
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={onEnterLocalDemo}>
              Continue in local demo
            </Button>
            <Button variant="ghost" icon="refresh" disabled={busy} onClick={() => void onRefresh()}>
              {refreshing ? "Checking…" : "Check again"}
            </Button>
          </div>
        </div>
      </section>

      {createOpen && onCreateWorkspace && (
        <CreateWorkspaceModal
          submitting={creatingWorkspace}
          serverError={createError}
          onClearError={() => onClearCreateError?.()}
          onCreate={onCreateWorkspace}
          onClose={() => setCreateOpen(false)}
        />
      )}

      {profileEditOpen && onUpdateProfile && (
        <ProfileEditModal
          fullName={displayName}
          email={displayEmail}
          avatarUrl={resolvedAvatarUrl}
          onUpdateProfile={onUpdateProfile}
          onClose={() => setProfileEditOpen(false)}
        />
      )}
    </main>
  );
}
