import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { date as formatDate } from "@/lib/format";
import {
  buildInvitationAcceptanceUrl,
  canManageWorkspaceMembers,
  formatMemberCategoryAccessSummary,
  getMemberActionPolicy,
} from "@/lib/workspaces";
import type {
  AuthActionResult,
  CategoryScope,
  CreateWorkspaceInvitationResultData,
  MembershipStatus,
  UpdateMemberCategoryAccessResultData,
  UpdateWorkspaceMemberResultData,
  WorkspaceCategoryOption,
  WorkspaceInvitationRecord,
  WorkspaceMemberRecord,
  WorkspaceMembershipSummary,
  WorkspaceRole,
} from "@/types/auth";

const ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: "Owner",
  admin: "Admin",
  staff: "Staff",
  viewer: "Viewer",
};

const DEFAULT_CATEGORY_RESULT: AuthActionResult<UpdateMemberCategoryAccessResultData> = {
  ok: false,
  error: "Category permission management is unavailable.",
};

const DEFAULT_INVITE_RESULT: AuthActionResult<CreateWorkspaceInvitationResultData> = {
  ok: false,
  error: "Invitation management is unavailable.",
};

type PendingMemberAction =
  | {
      kind: "role";
      member: WorkspaceMemberRecord;
      nextRole: WorkspaceRole;
    }
  | {
      kind: "status";
      member: WorkspaceMemberRecord;
      nextStatus: MembershipStatus;
    }
  | {
      kind: "revoke_invite";
      invitation: WorkspaceInvitationRecord;
    };

interface CategoryAccessEditorState {
  workspaceId: string;
  member: WorkspaceMemberRecord;
}

export function WorkspaceMembersPanel({
  membership,
  currentUserId,
  members,
  categories = [],
  invitations = [],
  loading,
  loadError,
  categoriesLoadError = null,
  invitationsLoadError = null,
  updatingMemberId,
  actionError,
  actionSuccess,
  onClearFeedback,
  onRefresh,
  onUpdateMember,
  onUpdateCategoryAccess,
  onInviteMember,
  onRevokeInvitation,
}: {
  membership: WorkspaceMembershipSummary;
  currentUserId: string | null;
  members: WorkspaceMemberRecord[];
  categories?: WorkspaceCategoryOption[];
  invitations?: WorkspaceInvitationRecord[];
  loading: boolean;
  loadError: string | null;
  categoriesLoadError?: string | null;
  invitationsLoadError?: string | null;
  updatingMemberId: string | null;
  actionError: string | null;
  actionSuccess: string | null;
  onClearFeedback: () => void;
  onRefresh: () => Promise<void>;
  onUpdateMember: (input: {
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
}) {
  const [pendingAction, setPendingAction] = useState<PendingMemberAction | null>(null);
  const [categoryEditor, setCategoryEditor] = useState<CategoryAccessEditorState | null>(null);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>("staff");
  const [inviteScope, setInviteScope] = useState<CategoryScope>("all");
  const [inviteIncludeUncategorized, setInviteIncludeUncategorized] = useState(false);
  const [inviteCategoryIds, setInviteCategoryIds] = useState<string[]>([]);
  const [inviteModalError, setInviteModalError] = useState<string | null>(null);
  const [submittingInvite, setSubmittingInvite] = useState(false);
  const [lastCreatedToken, setLastCreatedToken] = useState<string | null>(null);

  const [draftScope, setDraftScope] = useState<CategoryScope>("all");
  const [draftIncludeUncategorized, setDraftIncludeUncategorized] = useState(false);
  const [draftCategoryIds, setDraftCategoryIds] = useState<string[]>([]);
  const [categoryModalError, setCategoryModalError] = useState<string | null>(null);

  const canManageAny = canManageWorkspaceMembers(membership);
  const isMutating = updatingMemberId !== null || submittingInvite;
  const availableCategoryIds = useMemo(
    () => new Set(categories.map((category) => category.id)),
    [categories],
  );

  useEffect(() => {
    setPendingAction(null);
    setCategoryEditor(null);
    setInviteModalOpen(false);
    setCategoryModalError(null);
    setInviteModalError(null);
    setLastCreatedToken(null);
  }, [membership.workspaceId]);

  const openCategoryEditor = (member: WorkspaceMemberRecord) => {
    onClearFeedback();
    setCategoryModalError(null);
    setDraftScope(member.categoryScope);
    setDraftIncludeUncategorized(member.includeUncategorized);
    setDraftCategoryIds(member.categoryIds.filter((id) => availableCategoryIds.has(id)));
    setCategoryEditor({
      workspaceId: membership.workspaceId,
      member,
    });
  };

  const closeCategoryEditor = () => {
    if (isMutating) return;
    setCategoryEditor(null);
    setCategoryModalError(null);
  };

  const toggleCategorySelection = (categoryId: string) => {
    setCategoryModalError(null);
    setDraftCategoryIds((current) =>
      current.includes(categoryId)
        ? current.filter((id) => id !== categoryId)
        : [...current, categoryId],
    );
  };

  const toggleInviteCategorySelection = (categoryId: string) => {
    setInviteModalError(null);
    setInviteCategoryIds((current) =>
      current.includes(categoryId)
        ? current.filter((id) => id !== categoryId)
        : [...current, categoryId],
    );
  };

  const confirmAction = async () => {
    if (!pendingAction || isMutating) return;
    const action = pendingAction;

    if (action.kind === "role") {
      await onUpdateMember({
        memberId: action.member.memberId,
        newRole: action.nextRole,
      });
    } else if (action.kind === "status") {
      await onUpdateMember({
        memberId: action.member.memberId,
        newStatus: action.nextStatus,
      });
    } else if (action.kind === "revoke_invite" && onRevokeInvitation) {
      await onRevokeInvitation(action.invitation.invitationId);
    }

    setPendingAction(null);
  };

  const saveCategoryAccess = async () => {
    if (!categoryEditor || isMutating) return;

    if (categoryEditor.workspaceId !== membership.workspaceId) {
      setCategoryModalError(
        "The active workspace changed. Close this dialog and reopen permissions for the current workspace.",
      );
      return;
    }

    if (draftScope === "restricted" && categoriesLoadError) {
      setCategoryModalError(
        "Workspace categories could not be loaded. Refresh members before saving selected categories.",
      );
      return;
    }

    setCategoryModalError(null);
    const validSelectedIds =
      draftScope === "restricted"
        ? categories
            .map((category) => category.id)
            .filter((categoryId) => draftCategoryIds.includes(categoryId))
        : [];

    const result = await (onUpdateCategoryAccess?.({
      workspaceId: categoryEditor.workspaceId,
      memberId: categoryEditor.member.memberId,
      categoryScope: draftScope,
      includeUncategorized: draftIncludeUncategorized,
      categoryIds: validSelectedIds,
    }) ?? Promise.resolve(DEFAULT_CATEGORY_RESULT));

    if (!result.ok) {
      setCategoryModalError(result.error);
      return;
    }

    setCategoryEditor(null);
    setCategoryModalError(null);
  };

  const submitInvitation = async () => {
    if (!onInviteMember || isMutating) return;
    const email = inviteEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      setInviteModalError("Enter a valid email address for the invitee.");
      return;
    }

    setSubmittingInvite(true);
    setInviteModalError(null);
    onClearFeedback();

    const validCategoryIds =
      inviteScope === "restricted"
        ? categories.map((c) => c.id).filter((id) => inviteCategoryIds.includes(id))
        : [];

    const result = await onInviteMember({
      email,
      role: inviteRole,
      categoryScope: inviteScope,
      includeUncategorized: inviteIncludeUncategorized,
      categoryIds: validCategoryIds,
    });

    setSubmittingInvite(false);

    if (!result.ok) {
      setInviteModalError(result.error);
      return;
    }

    setLastCreatedToken(result.data.token);
    setInviteEmail("");
    setInviteRole("staff");
    setInviteScope("all");
    setInviteIncludeUncategorized(false);
    setInviteCategoryIds([]);
  };

  const selectedValidCount = useMemo(
    () => draftCategoryIds.filter((id) => availableCategoryIds.has(id)).length,
    [availableCategoryIds, draftCategoryIds],
  );

  const inviteSelectedValidCount = useMemo(
    () => inviteCategoryIds.filter((id) => availableCategoryIds.has(id)).length,
    [availableCategoryIds, inviteCategoryIds],
  );

  const pendingInvitations = useMemo(
    () => invitations.filter((i) => i.status === "pending"),
    [invitations],
  );

  return (
    <section className="hub-section" aria-label="Workspace members">
      <div className="hub-section-head">
        <div>
          <h2>Workspace members & invitations</h2>
          <p>
            {members.length === 1
              ? "1 active member belongs to this workspace."
              : `${members.length} active members belong to this workspace.`}{" "}
            {!canManageAny &&
              "Only active workspace owners and admins can manage members and invitations."}
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          {canManageAny && (
            <Button
              type="button"
              variant="primary"
              disabled={loading || isMutating}
              onClick={() => {
                onClearFeedback();
                setLastCreatedToken(null);
                setInviteModalError(null);
                setInviteEmail("");
                setInviteModalOpen(true);
              }}
            >
              Invite member
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            icon="refresh"
            disabled={loading || isMutating}
            onClick={() => {
              onClearFeedback();
              void onRefresh();
            }}
          >
            {loading ? "Refreshing…" : "Refresh"}
          </Button>
        </div>
      </div>

      {actionError && (
        <div className="inline-alert error" role="alert" aria-live="polite">
          {actionError}
        </div>
      )}

      {actionSuccess && (
        <div className="inline-alert success" role="status" aria-live="polite">
          {actionSuccess}
        </div>
      )}

      {loadError && (
        <div className="inline-alert error" role="alert" aria-live="polite">
          {loadError}
        </div>
      )}

      {canManageAny && categoriesLoadError && (
        <div className="inline-alert error" role="alert" aria-live="polite">
          {categoriesLoadError}
        </div>
      )}

      {canManageAny && invitationsLoadError && (
        <div className="inline-alert error" role="alert" aria-live="polite">
          {invitationsLoadError}
        </div>
      )}

      {/* Pending Invitations Section */}
      {canManageAny && pendingInvitations.length > 0 && (
        <div style={{ marginTop: "16px", marginBottom: "24px" }}>
          <h3 style={{ fontSize: "15px", fontWeight: 600, marginBottom: "12px" }}>
            Pending invitations ({pendingInvitations.length})
          </h3>
          <ul className="membership-list hub-member-list" aria-label="Pending invitations">
            {pendingInvitations.map((invite) => (
              <li key={invite.invitationId} className="hub-member-row">
                <div className="hub-member-info">
                  <div className="hub-member-title">
                    <strong>{invite.email}</strong>
                    <span className="subtle-tag">Pending</span>
                  </div>
                  <div className="hub-member-meta">
                    <span className="hub-badge role">{ROLE_LABELS[invite.role]}</span>
                    <span className="status out-of-stock">
                      <i aria-hidden="true" />
                      Expires {formatDate(invite.expiresAt)}
                    </span>
                    <span className="hub-member-joined">Invited by {invite.invitedByName}</span>
                  </div>
                </div>
                <div className="hub-member-controls">
                  <Button
                    type="button"
                    variant="danger"
                    disabled={isMutating}
                    onClick={() => {
                      onClearFeedback();
                      setPendingAction({
                        kind: "revoke_invite",
                        invitation: invite,
                      });
                    }}
                  >
                    Revoke
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {loading && members.length === 0 ? (
        <div className="hub-members-empty">Loading workspace members…</div>
      ) : members.length === 0 ? (
        <div className="hub-members-empty">
          No workspace members were returned for this workspace.
        </div>
      ) : (
        <ul className="membership-list hub-member-list" aria-label="Member directory">
          {members.map((member) => {
            const policy = getMemberActionPolicy({
              callerMembership: membership,
              callerUserId: currentUserId,
              targetMember: member,
              allMembers: members,
            });
            const rowUpdating = updatingMemberId === member.memberId;
            const accessSummary = formatMemberCategoryAccessSummary(member, categories);

            return (
              <li key={member.memberId} className="hub-member-row">
                <div className="hub-member-info">
                  <div className="hub-member-title">
                    <strong>{member.fullName}</strong>
                    {policy.isSelf && <span className="subtle-tag">You</span>}
                  </div>
                  <div className="hub-member-meta">
                    <span className="hub-badge role">{ROLE_LABELS[member.role]}</span>
                    <span
                      className={`status ${
                        member.status === "active" ? "in-stock" : "out-of-stock"
                      }`}
                    >
                      <i aria-hidden="true" />
                      {member.status === "active" ? "Active" : "Suspended"}
                    </span>
                    <span className="hub-member-joined">Joined {formatDate(member.joinedAt)}</span>
                  </div>
                  {accessSummary && (
                    <div className="hub-member-access-summary">
                      <span className="hub-member-scope-badge">{accessSummary.scopeBadge}</span>
                      {accessSummary.details && (
                        <span className="hub-member-access-detail">{accessSummary.details}</span>
                      )}
                    </div>
                  )}
                </div>

                {canManageAny && (
                  <div className="hub-member-controls">
                    {policy.canManageAny ? (
                      <>
                        {policy.canManageCategoryAccess && (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={
                              isMutating ||
                              loading ||
                              !member.categoryAccessLoaded ||
                              Boolean(loadError)
                            }
                            onClick={() => openCategoryEditor(member)}
                          >
                            {rowUpdating && categoryEditor?.member.memberId === member.memberId
                              ? "Saving…"
                              : "Category access"}
                          </Button>
                        )}

                        <select
                          aria-label={`Role for ${member.fullName}`}
                          value={member.role}
                          disabled={isMutating || loading}
                          onChange={(event) => {
                            const nextRole = event.target.value as WorkspaceRole;
                            if (nextRole === member.role) return;
                            onClearFeedback();
                            setPendingAction({
                              kind: "role",
                              member,
                              nextRole,
                            });
                          }}
                        >
                          {policy.allowedRoles.map((roleOption) => (
                            <option key={roleOption} value={roleOption}>
                              {ROLE_LABELS[roleOption]}
                            </option>
                          ))}
                        </select>

                        {member.status === "active" ? (
                          <Button
                            type="button"
                            variant="danger"
                            disabled={isMutating || loading}
                            onClick={() => {
                              onClearFeedback();
                              setPendingAction({
                                kind: "status",
                                member,
                                nextStatus: "suspended",
                              });
                            }}
                          >
                            {rowUpdating && !categoryEditor ? "Updating…" : "Suspend"}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={isMutating || loading}
                            onClick={() => {
                              onClearFeedback();
                              setPendingAction({
                                kind: "status",
                                member,
                                nextStatus: "active",
                              });
                            }}
                          >
                            {rowUpdating && !categoryEditor ? "Updating…" : "Reactivate"}
                          </Button>
                        )}
                      </>
                    ) : (
                      policy.restrictionReason && (
                        <span className="hub-member-note">{policy.restrictionReason}</span>
                      )
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Invite Member Modal */}
      {inviteModalOpen && (
        <Modal
          title="Invite new team member"
          subtitle={membership.workspace?.businessName ?? "Workspace"}
          onClose={() => {
            if (!submittingInvite) setInviteModalOpen(false);
          }}
        >
          <div className="modal-body-stack">
            {inviteModalError && (
              <div className="inline-alert error" role="alert" aria-live="polite">
                {inviteModalError}
              </div>
            )}

            {lastCreatedToken ? (
              <div className="modal-body-stack" style={{ gap: "12px" }}>
                <div className="inline-alert success" role="status">
                  Invitation created successfully! Share this secure acceptance link with the invitee:
                </div>
                <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                  <input
                    type="text"
                    readOnly
                    value={buildInvitationAcceptanceUrl(
                      lastCreatedToken,
                      window.location.origin,
                      window.location.pathname,
                    )}
                    style={{ flex: 1, padding: "8px 12px", borderRadius: "6px", border: "1px solid var(--border-color)" }}
                  />
                  <Button
                    type="button"
                    variant="primary"
                    onClick={() => {
                      const link = buildInvitationAcceptanceUrl(
                        lastCreatedToken,
                        window.location.origin,
                        window.location.pathname,
                      );
                      void navigator.clipboard.writeText(link);
                      onClearFeedback();
                    }}
                  >
                    Copy link
                  </Button>
                </div>
                <p className="modal-copy" style={{ fontSize: "13px", color: "var(--text-muted)" }}>
                  The invitee can open this link to sign up, verify their email, or sign in with their invited email address to join the workspace.
                </p>
              </div>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="invite-email">Invitee email address</label>
                  <input
                    id="invite-email"
                    type="email"
                    placeholder="colleague@example.com"
                    value={inviteEmail}
                    disabled={submittingInvite}
                    onChange={(e) => {
                      setInviteModalError(null);
                      setInviteEmail(e.target.value);
                    }}
                  />
                </div>

                <div className="field">
                  <label htmlFor="invite-role">Workspace role</label>
                  <select
                    id="invite-role"
                    value={inviteRole}
                    disabled={submittingInvite}
                    onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
                  >
                    <option value="admin">Admin (Manage settings & members)</option>
                    <option value="staff">Staff (Inventory operations)</option>
                    <option value="viewer">Viewer (Read-only access)</option>
                  </select>
                </div>

                <div className="import-modes" role="radiogroup" aria-label="Category access scope">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={inviteScope === "all"}
                    className={`import-mode-card${inviteScope === "all" ? " selected" : ""}`}
                    disabled={submittingInvite}
                    onClick={() => {
                      setInviteModalError(null);
                      setInviteScope("all");
                    }}
                  >
                    <div className="import-mode-head">
                      <strong>All categories</strong>
                      <span className="subtle-tag">
                        {inviteScope === "all" ? "Selected" : "Full catalog"}
                      </span>
                    </div>
                    <p>Allow access to every existing and future category in this workspace.</p>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={inviteScope === "restricted"}
                    className={`import-mode-card${inviteScope === "restricted" ? " selected" : ""}`}
                    disabled={submittingInvite}
                    onClick={() => {
                      setInviteModalError(null);
                      setInviteScope("restricted");
                    }}
                  >
                    <div className="import-mode-head">
                      <strong>Selected categories</strong>
                      <span className="subtle-tag">
                        {inviteScope === "restricted" ? `${inviteSelectedValidCount} selected` : "Restricted"}
                      </span>
                    </div>
                    <p>Limit access strictly to specific workspace categories.</p>
                  </button>
                </div>

                {inviteScope === "restricted" && (
                  <div className="hub-category-panel">
                    <div className="hub-category-toolbar">
                      <span>
                        Assigned categories ({inviteSelectedValidCount} of {categories.length})
                      </span>
                    </div>
                    {categories.length === 0 ? (
                      <div className="hub-category-empty">
                        No categories created yet in this workspace.
                      </div>
                    ) : (
                      <div
                        className="hub-category-checklist"
                        role="group"
                        aria-label="Workspace categories"
                      >
                        {categories.map((category) => {
                          const checked = inviteCategoryIds.includes(category.id);
                          return (
                            <label
                              key={category.id}
                              className={`hub-category-option${checked ? " checked" : ""}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={submittingInvite}
                                onChange={() => toggleInviteCategorySelection(category.id)}
                              />
                              <span>
                                <strong>{category.name}</strong>
                                {category.description && <small>{category.description}</small>}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <div className="toggles hub-toggles">
                  <label>
                    <span>
                      <strong>Include uncategorized products</strong>
                      <small>Allow viewing products and stock movements without a category.</small>
                    </span>
                    <input
                      type="checkbox"
                      checked={inviteIncludeUncategorized}
                      disabled={submittingInvite}
                      onChange={(e) => setInviteIncludeUncategorized(e.target.checked)}
                    />
                  </label>
                </div>
              </>
            )}
          </div>

          <footer className="modal-actions">
            <span />
            <Button
              type="button"
              variant="secondary"
              disabled={submittingInvite}
              onClick={() => setInviteModalOpen(false)}
            >
              {lastCreatedToken ? "Close" : "Cancel"}
            </Button>
            {!lastCreatedToken && (
              <Button
                type="button"
                variant="primary"
                disabled={submittingInvite || !inviteEmail.trim()}
                onClick={() => void submitInvitation()}
              >
                {submittingInvite ? "Sending invite…" : "Send invitation"}
              </Button>
            )}
          </footer>
        </Modal>
      )}

      {pendingAction && (
        <Modal
          title={
            pendingAction.kind === "role"
              ? "Confirm role change"
              : pendingAction.kind === "status"
                ? pendingAction.nextStatus === "suspended"
                  ? "Suspend member"
                  : "Reactivate member"
                : "Revoke invitation"
          }
          subtitle={
            pendingAction.kind === "revoke_invite"
              ? pendingAction.invitation.email
              : pendingAction.member.fullName
          }
          onClose={() => {
            if (!isMutating) setPendingAction(null);
          }}
        >
          <div className="modal-body-stack">
            {pendingAction.kind === "role" ? (
              <p className="modal-copy">
                Change <strong>{pendingAction.member.fullName}</strong>&apos;s workspace role from{" "}
                <strong>{ROLE_LABELS[pendingAction.member.role]}</strong> to{" "}
                <strong>{ROLE_LABELS[pendingAction.nextRole]}</strong>?
              </p>
            ) : pendingAction.kind === "status" ? (
              pendingAction.nextStatus === "suspended" ? (
                <p className="modal-copy">
                  Suspend <strong>{pendingAction.member.fullName}</strong>&apos;s access to this workspace?
                </p>
              ) : (
                <p className="modal-copy">
                  Reactivate <strong>{pendingAction.member.fullName}</strong>&apos;s workspace membership?
                </p>
              )
            ) : (
              <p className="modal-copy">
                Revoke pending invitation for <strong>{pendingAction.invitation.email}</strong>? They will no longer be able to join using this invitation link.
              </p>
            )}
          </div>
          <footer className="modal-actions">
            <span />
            <Button
              type="button"
              variant="secondary"
              disabled={isMutating}
              onClick={() => setPendingAction(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={
                (pendingAction.kind === "status" && pendingAction.nextStatus === "suspended") ||
                pendingAction.kind === "revoke_invite"
                  ? "danger"
                  : "primary"
              }
              disabled={isMutating}
              onClick={() => void confirmAction()}
            >
              {isMutating
                ? "Applying…"
                : pendingAction.kind === "revoke_invite"
                  ? "Revoke invitation"
                  : "Confirm"}
            </Button>
          </footer>
        </Modal>
      )}

      {categoryEditor && (
        <Modal
          title="Category permissions"
          subtitle={`${categoryEditor.member.fullName} · ${ROLE_LABELS[categoryEditor.member.role]}`}
          onClose={closeCategoryEditor}
        >
          <div className="modal-body-stack">
            {categoryModalError && (
              <div className="inline-alert error" role="alert" aria-live="polite">
                {categoryModalError}
              </div>
            )}

            <div className="import-modes" role="radiogroup" aria-label="Category access scope">
              <button
                type="button"
                role="radio"
                aria-checked={draftScope === "all"}
                className={`import-mode-card${draftScope === "all" ? " selected" : ""}`}
                disabled={isMutating}
                onClick={() => {
                  setCategoryModalError(null);
                  setDraftScope("all");
                }}
              >
                <div className="import-mode-head">
                  <strong>All categories</strong>
                  <span className="subtle-tag">
                    {draftScope === "all" ? "Selected" : "Full catalog"}
                  </span>
                </div>
                <p>Allow access to every existing and future category in this workspace.</p>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={draftScope === "restricted"}
                className={`import-mode-card${draftScope === "restricted" ? " selected" : ""}`}
                disabled={isMutating}
                onClick={() => {
                  setCategoryModalError(null);
                  setDraftScope("restricted");
                }}
              >
                <div className="import-mode-head">
                  <strong>Selected categories</strong>
                  <span className="subtle-tag">
                    {draftScope === "restricted" ? `${selectedValidCount} selected` : "Restricted"}
                  </span>
                </div>
                <p>Limit access strictly to the specific workspace categories chosen below.</p>
              </button>
            </div>

            {draftScope === "restricted" && (
              <div className="hub-category-panel">
                <div className="hub-category-toolbar">
                  <span>
                    Assigned categories ({selectedValidCount} of {categories.length})
                  </span>
                  {categories.length > 0 && !categoriesLoadError && (
                    <div className="hub-category-toolbar-actions">
                      <button
                        type="button"
                        className="hub-text-action"
                        disabled={isMutating || selectedValidCount === categories.length}
                        onClick={() => {
                          setCategoryModalError(null);
                          setDraftCategoryIds(categories.map((category) => category.id));
                        }}
                      >
                        Select all
                      </button>
                      <button
                        type="button"
                        className="hub-text-action"
                        disabled={isMutating || selectedValidCount === 0}
                        onClick={() => {
                          setCategoryModalError(null);
                          setDraftCategoryIds([]);
                        }}
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>

                {categoriesLoadError ? (
                  <div className="inline-alert error" role="alert">
                    {categoriesLoadError}
                  </div>
                ) : categories.length === 0 ? (
                  <div className="hub-category-empty">
                    No categories have been created in this workspace yet. Saving with no selected
                    categories grants access only if uncategorized products are enabled below.
                  </div>
                ) : (
                  <>
                    <div
                      className="hub-category-checklist"
                      role="group"
                      aria-label="Workspace categories"
                    >
                      {categories.map((category) => {
                        const checked = draftCategoryIds.includes(category.id);
                        return (
                          <label
                            key={category.id}
                            className={`hub-category-option${checked ? " checked" : ""}`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={isMutating}
                              onChange={() => toggleCategorySelection(category.id)}
                            />
                            <span>
                              <strong>{category.name}</strong>
                              {category.description && <small>{category.description}</small>}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    {selectedValidCount === 0 && (
                      <p className="hub-category-hint">
                        No categories selected. This member will not see categorized products until
                        at least one category is assigned.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="toggles hub-toggles">
              <label>
                <span>
                  <strong>Include uncategorized products</strong>
                  <small>
                    Allow viewing products and stock movements that do not belong to any category.
                  </small>
                </span>
                <input
                  type="checkbox"
                  name="includeUncategorized"
                  checked={draftIncludeUncategorized}
                  disabled={isMutating}
                  onChange={(event) => {
                    setCategoryModalError(null);
                    setDraftIncludeUncategorized(event.target.checked);
                  }}
                />
              </label>
            </div>
          </div>

          <footer className="modal-actions">
            <span />
            <Button
              type="button"
              variant="secondary"
              disabled={isMutating}
              onClick={closeCategoryEditor}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={isMutating || (draftScope === "restricted" && Boolean(categoriesLoadError))}
              onClick={() => void saveCategoryAccess()}
            >
              {isMutating ? "Saving…" : "Save permissions"}
            </Button>
          </footer>
        </Modal>
      )}
    </section>
  );
}
