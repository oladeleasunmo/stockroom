import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { ProfileEditModal } from "@/features/settings/UserProfileCard";
import { CreateWorkspaceModal } from "@/features/workspaces/CreateWorkspaceModal";
import { WorkspaceMembersPanel } from "@/features/workspaces/WorkspaceMembersPanel";
import { WorkspaceSettingsPanel } from "@/features/workspaces/WorkspaceSettingsPanel";
import type { ThemeMode } from "@/hooks/useTheme";
import { resolveProfileAvatarUrl, resolveProfileDisplayName } from "@/lib/auth";
import {
  getWorkspaceUiCapabilities,
  type PendingInvitationErrorState,
  type WorkspaceUiCapabilities,
} from "@/lib/workspaces";
import type {
  AuthActionResult,
  CategoryScope,
  CreateWorkspaceInput,
  CreateWorkspaceInvitationResultData,
  CreateWorkspaceResultData,
  MembershipStatus,
  UpdateMemberCategoryAccessResultData,
  UpdateOwnProfileInput,
  UpdateWorkspaceMemberResultData,
  UpdateWorkspaceSettingsInput,
  UserProfile,
  WorkspaceCategoryOption,
  WorkspaceInvitationRecord,
  WorkspaceMemberRecord,
  WorkspaceMembershipSummary,
  WorkspaceRole,
  WorkspaceSummary,
} from "@/types/auth";

export type HubTab = "workspaces" | "settings" | "members";

const DEFAULT_SETTINGS_RESULT: AuthActionResult<WorkspaceSummary> = {
  ok: false,
  error: "Workspace settings are unavailable.",
};

const DEFAULT_MEMBER_RESULT: AuthActionResult<UpdateWorkspaceMemberResultData> = {
  ok: false,
  error: "Member management is unavailable.",
};

export function WorkspaceHubPage({
  user,
  profile,
  memberships,
  activeMembership,
  error,
  invitationError = null,
  onDismissInvitation,
  onRetryInvitation,
  refreshing,
  creatingWorkspace,
  createError,
  onClearCreateError,
  onSelectWorkspace,
  onCreateWorkspace,
  onRefresh,
  onSignOut,
  onEnterLocalDemo,
  initialTab = "workspaces",
  savingSettings = false,
  settingsError = null,
  settingsSuccess = null,
  onClearSettingsFeedback,
  onSaveSettings,
  members = [],
  workspaceCategories = [],
  invitations = [],
  membersLoading = false,
  membersLoadError = null,
  categoriesLoadError = null,
  invitationsLoadError = null,
  updatingMemberId = null,
  memberActionError = null,
  memberActionSuccess = null,
  onClearMemberFeedback,
  onRefreshMembers,
  onUpdateMember,
  onUpdateCategoryAccess,
  onInviteMember,
  onRevokeInvitation,
  onOpenWorkspace,
  capabilities,
  profileLoaded,
  onUpdateProfile,
  theme = "light",
  onToggleTheme,
}: {
  user: User | null;
  profile: UserProfile | null;
  memberships: WorkspaceMembershipSummary[];
  activeMembership: WorkspaceMembershipSummary | null;
  error: string | null;
  invitationError?: PendingInvitationErrorState | null;
  onDismissInvitation?: () => void;
  onRetryInvitation?: () => void;
  refreshing: boolean;
  creatingWorkspace: boolean;
  createError: string | null;
  onClearCreateError: () => void;
  onSelectWorkspace: (workspaceId: string) => void;
  onCreateWorkspace: (
    input: CreateWorkspaceInput,
  ) => Promise<AuthActionResult<CreateWorkspaceResultData>>;
  onRefresh: () => Promise<void>;
  onSignOut: () => Promise<AuthActionResult<null>>;
  onEnterLocalDemo: () => void;
  initialTab?: HubTab;
  savingSettings?: boolean;
  settingsError?: string | null;
  settingsSuccess?: string | null;
  onClearSettingsFeedback?: () => void;
  onSaveSettings?: (
    input: UpdateWorkspaceSettingsInput,
  ) => Promise<AuthActionResult<WorkspaceSummary>>;
  members?: WorkspaceMemberRecord[];
  workspaceCategories?: WorkspaceCategoryOption[];
  invitations?: WorkspaceInvitationRecord[];
  membersLoading?: boolean;
  membersLoadError?: string | null;
  categoriesLoadError?: string | null;
  invitationsLoadError?: string | null;
  updatingMemberId?: string | null;
  memberActionError?: string | null;
  memberActionSuccess?: string | null;
  onClearMemberFeedback?: () => void;
  onRefreshMembers?: () => Promise<void>;
  onUpdateMember?: (input: {
    memberId: string;
    newRole?: WorkspaceRole;
    newStatus?: MembershipStatus;
  }) => Promise<AuthActionResult<UpdateWorkspaceMemberResultData>>;
  onUpdateCategoryAccess?: (input: {
    workspaceId?: string;
    memberId: string;
    categoryScope: CategoryScope;
    includeUncategorized: boolean;
    categoryIds: string[];
  }) => Promise<AuthActionResult<UpdateMemberCategoryAccessResultData>>;
  onInviteMember?: (input: {
    email: string;
    role: WorkspaceRole;
    categoryScope: CategoryScope;
    includeUncategorized: boolean;
    categoryIds: string[];
  }) => Promise<AuthActionResult<CreateWorkspaceInvitationResultData>>;
  onRevokeInvitation?: (invitationId: string) => Promise<AuthActionResult<any>>;
  onOpenWorkspace?: () => void;
  capabilities?: WorkspaceUiCapabilities;
  profileLoaded?: boolean;
  onUpdateProfile?: (input: UpdateOwnProfileInput) => Promise<AuthActionResult<UserProfile>>;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}) {
  const [activeTab, setActiveTab] = useState<HubTab>(initialTab);
  const [createOpen, setCreateOpen] = useState(false);
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const displayName = resolveProfileDisplayName(profile, user);
  const displayEmail = profile?.email || user?.email || "";
  const resolvedAvatarUrl = resolveProfileAvatarUrl(
    profile,
    profileLoaded ?? Boolean(profile),
    user,
  );
  const visibleError = signOutError ?? error;
  const busy = signingOut || refreshing || creatingWorkspace;
  const activeWorkspace = activeMembership?.workspace ?? null;
  const effectiveCapabilities = capabilities ?? getWorkspaceUiCapabilities("cloud", activeMembership);
  const showSettingsTab = Boolean(
    activeMembership && effectiveCapabilities.canViewWorkspaceSettings,
  );
  const showMembersTab = Boolean(
    activeMembership && effectiveCapabilities.canViewWorkspaceMembers,
  );
  const resolvedTab: HubTab =
    activeTab === "settings" && !showSettingsTab
      ? "workspaces"
      : activeTab === "members" && !showMembersTab
        ? "workspaces"
        : activeTab;

  const handleSignOut = async () => {
    setSignOutError(null);
    setSigningOut(true);
    const result = await onSignOut();
    setSigningOut(false);
    if (!result.ok) {
      setSignOutError(result.error);
    }
  };

  const selectTab = (nextTab: HubTab) => {
    onClearSettingsFeedback?.();
    onClearMemberFeedback?.();
    setActiveTab(nextTab);
  };

  return (
    <main className="gate-shell">
      <section className="panel gate-card hub-card" aria-label="Workspace hub">
        <div className="gate-header hub-header">
          <div className="auth-brand">
            <div className="brand-mark" aria-hidden="true">
              S
            </div>
            <div>
              <strong>STOCKROOM</strong>
              <span>Workspace hub</span>
            </div>
          </div>
          <div className="gate-header-actions">
            {(displayName || displayEmail) && (
              <div className="hub-account-bar">
                <UserAvatar
                  name={displayName || displayEmail}
                  avatarUrl={resolvedAvatarUrl}
                  className="hub-account-avatar"
                />
                <div className="hub-account">
                  <strong>{displayName || displayEmail}</strong>
                  {displayName && displayEmail && <span>{displayEmail}</span>}
                </div>
                {onUpdateProfile && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Edit profile"
                    title="Edit profile"
                    disabled={busy}
                    onClick={() => setProfileEditOpen(true)}
                  >
                    <Icon name="edit" />
                  </button>
                )}
              </div>
            )}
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
        </div>

        <div className="gate-body">
          {invitationError && (
            <div className="inline-alert error" role="alert" aria-live="polite">
              <div>
                <strong>Workspace invitation error:</strong> {invitationError.message}
              </div>
              {invitationError.kind === "email_mismatch" && (
                <div>
                  Sign out and sign in with the invited email address to accept this invitation, or
                  dismiss it.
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

          {activeMembership && (
            <section className="hub-selected" aria-label="Selected workspace">
              <div className="hub-selected-top">
                <div>
                  <span className="hub-eyebrow">Active workspace</span>
                  <h1>{activeWorkspace?.businessName || "Stockroom workspace"}</h1>
                </div>
                <div className="hub-selected-right">
                  <div className="hub-badges">
                    <span className="hub-badge">{activeWorkspace?.currency || "GBP"}</span>
                    <span className="hub-badge role">{activeMembership.role}</span>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    icon="arrowRight"
                    onClick={onOpenWorkspace}
                  >
                    Open workspace
                  </Button>
                </div>
              </div>

              <p className="hub-selected-desc">
                {effectiveCapabilities.canViewWorkspaceSettings && activeWorkspace?.businessInfo
                  ? activeWorkspace.businessInfo
                  : "Workspace selected for this authenticated session. Open workspace to load inventory."}
              </p>

              {activeWorkspace?.slug && effectiveCapabilities.canViewWorkspaceSettings && (
                <div className="hub-selected-meta">
                  <span>Slug: {activeWorkspace.slug}</span>
                  <span aria-hidden="true">·</span>
                  <span>Currency: {activeWorkspace.currency}</span>
                  <span aria-hidden="true">·</span>
                  <span>Low-stock alerts: {activeWorkspace.lowStockAlerts ? "On" : "Off"}</span>
                </div>
              )}
            </section>
          )}

          {activeMembership && (showSettingsTab || showMembersTab) && (
            <div className="hub-tabs" role="tablist" aria-label="Workspace hub sections">
              <button
                type="button"
                role="tab"
                aria-selected={resolvedTab === "workspaces"}
                className={resolvedTab === "workspaces" ? "active" : ""}
                onClick={() => selectTab("workspaces")}
              >
                Workspaces ({memberships.length})
              </button>
              {showSettingsTab && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={resolvedTab === "settings"}
                  className={resolvedTab === "settings" ? "active" : ""}
                  onClick={() => selectTab("settings")}
                >
                  Settings
                </button>
              )}
              {showMembersTab && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={resolvedTab === "members"}
                  className={resolvedTab === "members" ? "active" : ""}
                  onClick={() => selectTab("members")}
                >
                  Members{members.length > 0 ? ` (${members.length})` : ""}
                </button>
              )}
            </div>
          )}

          {(!activeMembership || resolvedTab === "workspaces") && (
            <section className="hub-switcher" aria-label="Your workspaces">
              <div className="hub-switcher-head">
                <div>
                  <h2>Your workspaces</h2>
                  <p>
                    {memberships.length === 1
                      ? "You are an active member of 1 workspace."
                      : `Select a workspace to switch between your ${memberships.length} active memberships.`}
                  </p>
                </div>
                <Button
                  variant="primary"
                  icon="plus"
                  disabled={busy}
                  onClick={() => {
                    onClearCreateError();
                    setCreateOpen(true);
                  }}
                >
                  Create workspace
                </Button>
              </div>

              <div className="membership-list" role="radiogroup" aria-label="Available workspaces">
                {memberships.map((membership) => {
                  const isSelected = membership.workspaceId === activeMembership?.workspaceId;
                  const workspace = membership.workspace;
                  const businessName = workspace?.businessName || "Stockroom workspace";
                  const currency = workspace?.currency || "GBP";
                  return (
                    <button
                      key={membership.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      className={`membership-row membership-option${isSelected ? " selected" : ""}`}
                      disabled={busy}
                      onClick={() => onSelectWorkspace(membership.workspaceId)}
                    >
                      <div>
                        <strong>{businessName}</strong>
                        <div className="membership-meta">
                          <span>{membership.role}</span>
                          <span aria-hidden="true">·</span>
                          <span>{currency}</span>
                          {workspace?.slug &&
                            (membership.role === "owner" || membership.role === "admin") && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="membership-slug">{workspace.slug}</span>
                              </>
                            )}
                        </div>
                      </div>
                      <span
                        className={isSelected ? "membership-selected-pill" : "membership-status"}
                      >
                        {isSelected ? "Selected" : "Switch"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {showSettingsTab && activeMembership && resolvedTab === "settings" && (
            <WorkspaceSettingsPanel
              membership={activeMembership}
              saving={savingSettings}
              saveError={settingsError}
              saveSuccess={settingsSuccess}
              onClearFeedback={() => onClearSettingsFeedback?.()}
              onSave={(input) =>
                onSaveSettings?.(input) ?? Promise.resolve(DEFAULT_SETTINGS_RESULT)
              }
            />
          )}

          {showMembersTab && activeMembership && resolvedTab === "members" && (
            <WorkspaceMembersPanel
              membership={activeMembership}
              currentUserId={user?.id ?? null}
              members={members}
              categories={workspaceCategories}
              invitations={invitations}
              loading={membersLoading}
              loadError={membersLoadError}
              categoriesLoadError={categoriesLoadError}
              invitationsLoadError={invitationsLoadError}
              updatingMemberId={updatingMemberId}
              actionError={memberActionError}
              actionSuccess={memberActionSuccess}
              onClearFeedback={() => onClearMemberFeedback?.()}
              onRefresh={() => onRefreshMembers?.() ?? Promise.resolve()}
              onUpdateMember={(input) =>
                onUpdateMember?.(input) ?? Promise.resolve(DEFAULT_MEMBER_RESULT)
              }
              onUpdateCategoryAccess={onUpdateCategoryAccess}
              onInviteMember={onInviteMember}
              onRevokeInvitation={onRevokeInvitation}
            />
          )}

          <div className="gate-actions">
            <Button variant="secondary" icon="logOut" disabled={busy} onClick={handleSignOut}>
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

      {createOpen && (
        <CreateWorkspaceModal
          submitting={creatingWorkspace}
          serverError={createError}
          onClearError={onClearCreateError}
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
