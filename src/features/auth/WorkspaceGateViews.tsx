import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import type { ThemeMode } from "@/hooks/useTheme";
import type { AuthActionResult, UserProfile, WorkspaceMembershipSummary } from "@/types/auth";

export function GateLoadingView({ message }: { message: string }) {
  return (
    <main className="gate-shell">
      <section className="panel gate-loading" aria-busy="true" aria-live="polite">
        <div className="auth-brand">
          <div className="brand-mark" aria-hidden="true">
            S
          </div>
          <div>
            <strong>STOCKROOM</strong>
            <span>Inventory, considered.</span>
          </div>
        </div>
        <p>{message}</p>
      </section>
    </main>
  );
}

export function AccountErrorView({
  userEmail,
  error,
  loading,
  onRetry,
  onSignOut,
  onEnterLocalDemo,
  theme = "light",
  onToggleTheme,
}: {
  userEmail: string;
  error: string;
  loading: boolean;
  onRetry: () => Promise<void>;
  onSignOut: () => Promise<AuthActionResult<null>>;
  onEnterLocalDemo: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}) {
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const busy = loading || signingOut;

  const handleSignOut = async () => {
    setSignOutError(null);
    setSigningOut(true);
    const result = await onSignOut();
    setSigningOut(false);
    if (!result.ok) {
      setSignOutError(result.error);
    }
  };

  return (
    <main className="gate-shell">
      <section className="panel gate-card" aria-label="Account load error">
        <div className="gate-header">
          <div className="auth-brand">
            <div className="brand-mark" aria-hidden="true">
              S
            </div>
            <div>
              <strong>STOCKROOM</strong>
              <span>Cloud account</span>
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
          <h1>Unable to verify workspace access</h1>
          <p className="gate-subtitle">
            We could not load your workspace memberships right now. Retry the check, sign out, or
            continue in the browser-only local demo.
          </p>

          {userEmail && (
            <div className="gate-identity">
              <strong>Signed in as</strong>
              <span>{userEmail}</span>
            </div>
          )}

          <div className="inline-alert error" role="alert" aria-live="polite">
            {signOutError ?? error}
          </div>

          <div className="gate-actions">
            <Button variant="primary" icon="refresh" disabled={busy} onClick={() => void onRetry()}>
              {loading ? "Retrying…" : "Try again"}
            </Button>
            <Button variant="secondary" icon="logOut" disabled={busy} onClick={handleSignOut}>
              {signingOut ? "Signing out…" : "Sign out"}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={onEnterLocalDemo}>
              Continue in local demo
            </Button>
          </div>
        </div>
      </section>
    </main>
  );
}

export function WorkspaceReadyView({
  user,
  profile,
  memberships,
  error,
  refreshing,
  onRefresh,
  onSignOut,
  onEnterLocalDemo,
}: {
  user: User | null;
  profile: UserProfile | null;
  memberships: WorkspaceMembershipSummary[];
  error: string | null;
  refreshing: boolean;
  onRefresh: () => Promise<void>;
  onSignOut: () => Promise<AuthActionResult<null>>;
  onEnterLocalDemo: () => void;
}) {
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const busy = signingOut || refreshing;

  const metadataName =
    typeof user?.user_metadata?.full_name === "string" ? user.user_metadata.full_name.trim() : "";
  const displayName = profile?.fullName?.trim() || metadataName;
  const displayEmail = profile?.email || user?.email || "";
  const visibleError = signOutError ?? error;

  const handleSignOut = async () => {
    setSignOutError(null);
    setSigningOut(true);
    const result = await onSignOut();
    setSigningOut(false);
    if (!result.ok) {
      setSignOutError(result.error);
    }
  };

  return (
    <main className="gate-shell">
      <section className="panel gate-card" aria-label="Workspace ready">
        <div className="gate-header">
          <div className="auth-brand">
            <div className="brand-mark" aria-hidden="true">
              S
            </div>
            <div>
              <strong>STOCKROOM</strong>
              <span>Cloud session active</span>
            </div>
          </div>
        </div>

        <div className="gate-body">
          <h1>Workspaces ready</h1>
          <p className="gate-subtitle">
            Your cloud account is authenticated and your active workspace memberships are listed
            below. Workspace selection and cloud inventory sync will open in the next stage.
          </p>

          {(displayName || displayEmail) && (
            <div className="gate-identity">
              <strong>{displayName || displayEmail}</strong>
              {displayName && displayEmail && <span>{displayEmail}</span>}
            </div>
          )}

          {visibleError && (
            <div className="inline-alert error" role="alert" aria-live="polite">
              {visibleError}
            </div>
          )}

          <ul className="membership-list" aria-label="Assigned workspaces">
            {memberships.map((membership) => (
              <li key={membership.id} className="membership-row">
                <div>
                  <strong>{membership.workspace?.businessName || "Stockroom workspace"}</strong>
                  <div className="membership-meta">
                    <span>{membership.role}</span>
                    {membership.workspace?.currency && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{membership.workspace.currency}</span>
                      </>
                    )}
                  </div>
                </div>
                <span className="membership-status">Active</span>
              </li>
            ))}
          </ul>

          <div className="gate-actions">
            <Button variant="primary" icon="logOut" disabled={busy} onClick={handleSignOut}>
              {signingOut ? "Signing out…" : "Sign out"}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={onEnterLocalDemo}>
              Continue in local demo
            </Button>
            <Button variant="ghost" icon="refresh" disabled={busy} onClick={() => void onRefresh()}>
              {refreshing ? "Refreshing…" : "Refresh"}
            </Button>
          </div>
        </div>
      </section>
    </main>
  );
}
