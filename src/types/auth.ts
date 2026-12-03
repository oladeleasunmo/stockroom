import type { Session, User } from "@supabase/supabase-js";

export type AuthStatus = "initializing" | "unauthenticated" | "authenticated" | "unavailable";

export type AuthMode = "cloud" | "local-demo";

export type WorkspaceRole = "owner" | "admin" | "staff" | "viewer";

export type MembershipStatus = "active" | "suspended";

export type CategoryScope = "all" | "restricted";

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateOwnProfileInput {
  fullName: string;
  avatarUrl?: string | null;
  avatarFile?: File | null;
  previousAvatarUrl?: string | null;
}

export interface WorkspaceSummary {
  id: string;
  slug: string | null;
  businessName: string;
  businessInfo: string | null;
  currency: string;
  lowStockAlerts: boolean | null;
  weeklyDigest: boolean | null;
  archivedAt: string | null;
}

export interface WorkspaceMembershipSummary {
  id: string;
  workspaceId: string;
  role: WorkspaceRole;
  categoryScope: CategoryScope;
  permissions?: unknown;
  status: MembershipStatus;
  joinedAt: string;
  workspace: WorkspaceSummary | null;
}

export type AuthActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string };

export interface SignUpResultData {
  user: User | null;
  session: Session | null;
  needsEmailConfirmation: boolean;
}

export interface SignInResultData {
  user: User | null;
  session: Session | null;
}

export interface CreateWorkspaceInput {
  businessName: string;
  businessInfo?: string;
  currency?: string;
}

export interface CreateWorkspaceResultData {
  workspaceId: string;
  memberId: string;
  workspace: WorkspaceSummary;
  membership: WorkspaceMembershipSummary;
}

export interface UpdateWorkspaceSettingsInput {
  businessName: string;
  businessInfo: string;
  currency: string;
  lowStockAlerts: boolean;
  weeklyDigest: boolean;
}

export interface WorkspaceCategoryOption {
  id: string;
  name: string;
  description: string;
}

export interface MemberCategoryAccessRecord {
  memberId: string;
  categoryScope: CategoryScope;
  includeUncategorized: boolean;
  categoryIds: string[];
}

export interface WorkspaceMemberRecord {
  memberId: string;
  userId: string;
  fullName: string;
  role: WorkspaceRole;
  status: MembershipStatus;
  joinedAt: string;
  categoryScope: CategoryScope;
  includeUncategorized: boolean;
  categoryIds: string[];
  categoryAccessLoaded: boolean;
}

export interface UpdateWorkspaceMemberInput {
  workspaceId: string;
  memberId: string;
  newRole?: WorkspaceRole;
  newStatus?: MembershipStatus;
}

export interface UpdateWorkspaceMemberResultData {
  success: boolean;
  memberId: string;
}

export interface UpdateMemberCategoryAccessInput {
  workspaceId: string;
  memberId: string;
  categoryScope: CategoryScope;
  includeUncategorized: boolean;
  categoryIds: string[];
}

export interface UpdateMemberCategoryAccessResultData {
  success: boolean;
  memberId: string;
  categoryScope: CategoryScope;
  includeUncategorized: boolean;
  categoryIds: string[];
}

export interface WorkspaceInvitationRecord {
  invitationId: string;
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  categoryScope: CategoryScope;
  includeUncategorized: boolean;
  categoryIds: string[];
  status: "pending" | "accepted" | "expired" | "revoked";
  expiresAt: string;
  createdAt: string;
  invitedByName: string;
}

export interface CreateWorkspaceInvitationInput {
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  categoryScope: CategoryScope;
  includeUncategorized: boolean;
  categoryIds: string[];
}

export interface CreateWorkspaceInvitationResultData {
  invitationId: string;
  token: string;
  email: string;
  role: WorkspaceRole;
}

export interface AuthSessionState {
  status: AuthStatus;
  mode: AuthMode;
  isConfigured: boolean;
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  memberships: WorkspaceMembershipSummary[];
  profileLoaded: boolean;
  membershipsLoaded: boolean;
  loadingAccountData: boolean;
  passwordRecoveryPending: boolean;
  passwordRecoveryComplete: boolean;
  error: string | null;
}

