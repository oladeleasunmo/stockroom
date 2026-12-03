import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type {
  AuthActionResult,
  AuthMode,
  CategoryScope,
  CreateWorkspaceInput,
  CreateWorkspaceInvitationInput,
  CreateWorkspaceInvitationResultData,
  CreateWorkspaceResultData,
  MemberCategoryAccessRecord,
  MembershipStatus,
  UpdateMemberCategoryAccessInput,
  UpdateMemberCategoryAccessResultData,
  UpdateWorkspaceMemberInput,
  UpdateWorkspaceMemberResultData,
  UpdateWorkspaceSettingsInput,
  WorkspaceCategoryOption,
  WorkspaceInvitationRecord,
  WorkspaceMemberRecord,
  WorkspaceMembershipSummary,
  WorkspaceRole,
  WorkspaceSummary,
} from "@/types/auth";
import type { StoreData } from "@/types/inventory";

const UNCONFIGURED_ERROR = "Cloud workspaces are not configured for this environment.";
const ACTIVE_WORKSPACE_STORAGE_PREFIX = "stockroom-active-workspace:";
export const PENDING_INVITATION_STORAGE_KEY = "stockroom-pending-invite-token";
const INVITATION_TOKEN_PATTERN = /^[a-zA-Z0-9_-]{1,512}$/;

export const WORKSPACE_CURRENCY_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "GBP", label: "GBP — British pound" },
  { value: "USD", label: "USD — US dollar" },
  { value: "EUR", label: "EUR — Euro" },
];

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function getSessionStorage(): StorageLike | null {
  if (typeof globalThis.sessionStorage === "undefined") return null;
  return globalThis.sessionStorage;
}

function getWorkspaceStorageKey(userId: string): string {
  return `${ACTIVE_WORKSPACE_STORAGE_PREFIX}${userId}`;
}

export function readPersistedWorkspaceId(
  userId: string | null,
  storage: StorageLike | null = getSessionStorage(),
): string | null {
  if (!userId || !storage) return null;
  try {
    const value = storage.getItem(getWorkspaceStorageKey(userId));
    return value && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

export function persistSelectedWorkspaceId(
  userId: string | null,
  workspaceId: string | null,
  storage: StorageLike | null = getSessionStorage(),
): void {
  if (!userId || !storage) return;
  try {
    const key = getWorkspaceStorageKey(userId);
    if (workspaceId && workspaceId.trim()) {
      storage.setItem(key, workspaceId.trim());
    } else {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage write restrictions for UI workspace selection.
  }
}

export function clearPersistedWorkspaceId(
  userId: string | null,
  storage: StorageLike | null = getSessionStorage(),
): void {
  if (!userId || !storage) return;
  try {
    storage.removeItem(getWorkspaceStorageKey(userId));
  } catch {
    // Ignore storage removal restrictions.
  }
}

export function resolveSelectedMembership(
  memberships: WorkspaceMembershipSummary[],
  selectedWorkspaceId: string | null,
): WorkspaceMembershipSummary | null {
  if (memberships.length === 0) return null;
  if (selectedWorkspaceId) {
    const matched = memberships.find(
      (membership) => membership.workspaceId === selectedWorkspaceId,
    );
    if (matched) return matched;
  }
  return memberships[0];
}

export function mergeCreatedMembership(
  existing: WorkspaceMembershipSummary[],
  created: WorkspaceMembershipSummary,
): WorkspaceMembershipSummary[] {
  const index = existing.findIndex((item) => item.workspaceId === created.workspaceId);
  if (index === -1) {
    return [...existing, created];
  }
  return existing.map((item, idx) => (idx === index ? created : item));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWorkspaceRole(value: unknown): value is WorkspaceRole {
  return value === "owner" || value === "admin" || value === "staff" || value === "viewer";
}

function isCategoryScope(value: unknown): value is CategoryScope {
  return value === "all" || value === "restricted";
}

function isMembershipStatus(value: unknown): value is MembershipStatus {
  return value === "active" || value === "suspended";
}

function formatWorkspaceError(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) {
      return message.trim();
    }
  }
  return fallback;
}

export function validateCreateWorkspaceInput(input: CreateWorkspaceInput): {
  businessName: string;
  businessInfo: string;
  currency: string;
  errors: { businessName?: string; businessInfo?: string; currency?: string };
} {
  const businessName = input.businessName.trim();
  const businessInfo = (input.businessInfo ?? "").trim();
  const currency = (input.currency ?? "GBP").trim().toUpperCase();
  const errors: { businessName?: string; businessInfo?: string; currency?: string } = {};

  if (!businessName) {
    errors.businessName = "Enter a business or workspace name.";
  } else if (businessName.length > 120) {
    errors.businessName = "Business name must be 120 characters or fewer.";
  }

  if (businessInfo.length > 1000) {
    errors.businessInfo = "Business information must be 1000 characters or fewer.";
  }

  if (!/^[A-Z0-9-]{2,10}$/.test(currency)) {
    errors.currency = "Currency code must be 2 to 10 uppercase letters or digits.";
  }

  return { businessName, businessInfo, currency, errors };
}

export function parseCreateWorkspaceRpcPayload(
  raw: unknown,
): AuthActionResult<CreateWorkspaceResultData> {
  if (!isRecord(raw)) {
    return { ok: false, error: "Unexpected response while creating workspace." };
  }

  const workspaceId = typeof raw.workspace_id === "string" ? raw.workspace_id : "";
  const memberId = typeof raw.member_id === "string" ? raw.member_id : "";
  const rawWorkspace = raw.workspace;
  const rawMembership = raw.membership;

  if (!workspaceId || !memberId || !isRecord(rawWorkspace) || !isRecord(rawMembership)) {
    return { ok: false, error: "Workspace was created with an incomplete server response." };
  }

  if (
    typeof rawWorkspace.id !== "string" ||
    typeof rawWorkspace.slug !== "string" ||
    typeof rawWorkspace.business_name !== "string" ||
    typeof rawWorkspace.currency !== "string"
  ) {
    return { ok: false, error: "Workspace response is missing required workspace details." };
  }

  if (
    typeof rawMembership.id !== "string" ||
    typeof rawMembership.workspace_id !== "string" ||
    !isWorkspaceRole(rawMembership.role) ||
    !isCategoryScope(rawMembership.category_scope) ||
    !isMembershipStatus(rawMembership.status) ||
    typeof rawMembership.joined_at !== "string"
  ) {
    return { ok: false, error: "Workspace response is missing valid membership details." };
  }

  const workspace: WorkspaceSummary = {
    id: rawWorkspace.id,
    slug: rawWorkspace.slug,
    businessName: rawWorkspace.business_name,
    businessInfo: typeof rawWorkspace.business_info === "string" ? rawWorkspace.business_info : "",
    currency: rawWorkspace.currency,
    lowStockAlerts:
      typeof rawWorkspace.low_stock_alerts === "boolean" ? rawWorkspace.low_stock_alerts : true,
    weeklyDigest:
      typeof rawWorkspace.weekly_digest === "boolean" ? rawWorkspace.weekly_digest : true,
    archivedAt: typeof rawWorkspace.archived_at === "string" ? rawWorkspace.archived_at : null,
  };

  const membership: WorkspaceMembershipSummary = {
    id: rawMembership.id,
    workspaceId: rawMembership.workspace_id,
    role: rawMembership.role,
    categoryScope: rawMembership.category_scope,
    status: rawMembership.status,
    joinedAt: rawMembership.joined_at,
    workspace,
  };

  return {
    ok: true,
    data: {
      workspaceId,
      memberId,
      workspace,
      membership,
    },
  };
}

export function mergeUpdatedWorkspace(
  existing: WorkspaceMembershipSummary[],
  updatedWorkspace: WorkspaceSummary,
): WorkspaceMembershipSummary[] {
  return existing.map((membership) =>
    membership.workspaceId === updatedWorkspace.id
      ? { ...membership, workspace: updatedWorkspace }
      : membership,
  );
}

export function canEditWorkspaceSettings(membership: WorkspaceMembershipSummary | null): boolean {
  if (!membership || membership.status !== "active") return false;
  return membership.role === "owner" || membership.role === "admin";
}

export function canManageWorkspaceMembers(membership: WorkspaceMembershipSummary | null): boolean {
  if (!membership || membership.status !== "active") return false;
  return membership.role === "owner" || membership.role === "admin";
}

export function isRestrictedWorkspaceMember(
  membership: WorkspaceMembershipSummary | null,
): boolean {
  if (!membership || membership.status !== "active") return false;
  return (
    (membership.role === "staff" || membership.role === "viewer") &&
    membership.categoryScope === "restricted"
  );
}

export function readPermission(
  permissions: unknown,
  key: string,
  defaultValue: boolean,
): boolean {
  if (permissions === null || permissions === undefined) {
    return defaultValue;
  }
  if (typeof permissions !== "object" || Array.isArray(permissions)) {
    return false;
  }
  if (!Object.prototype.hasOwnProperty.call(permissions, key)) {
    return defaultValue;
  }
  const value = (permissions as Record<string, unknown>)[key];
  return typeof value === "boolean" ? value : false;
}

export interface WorkspaceUiCapabilities {
  isRestrictedMember: boolean;
  isViewer: boolean;
  canViewDashboardCategories: boolean;
  canManageCategories: boolean;
  canViewWorkspaceSettings: boolean;
  canEditWorkspaceSettings: boolean;
  canViewWorkspaceMembers: boolean;
  canManageWorkspaceMembers: boolean;
  canCreateProducts: boolean;
  canEditProducts: boolean;
  canArchiveProducts: boolean;
  canRecordIncoming: boolean;
  canRecordOutgoing: boolean;
  canRecordStockAdjustment: boolean;
  canAdjustStock: boolean;
}

export const FULL_WORKSPACE_UI_CAPABILITIES: WorkspaceUiCapabilities = {
  isRestrictedMember: false,
  isViewer: false,
  canViewDashboardCategories: true,
  canManageCategories: true,
  canViewWorkspaceSettings: true,
  canEditWorkspaceSettings: true,
  canViewWorkspaceMembers: true,
  canManageWorkspaceMembers: true,
  canCreateProducts: true,
  canEditProducts: true,
  canArchiveProducts: true,
  canRecordIncoming: true,
  canRecordOutgoing: true,
  canRecordStockAdjustment: true,
  canAdjustStock: true,
};

export function getWorkspaceUiCapabilities(
  mode: AuthMode,
  membership: WorkspaceMembershipSummary | null,
): WorkspaceUiCapabilities {
  if (mode === "local-demo") {
    return FULL_WORKSPACE_UI_CAPABILITIES;
  }

  if (!membership || membership.status !== "active") {
    return {
      isRestrictedMember: false,
      isViewer: false,
      canViewDashboardCategories: false,
      canManageCategories: false,
      canViewWorkspaceSettings: false,
      canEditWorkspaceSettings: false,
      canViewWorkspaceMembers: false,
      canManageWorkspaceMembers: false,
      canCreateProducts: false,
      canEditProducts: false,
      canArchiveProducts: false,
      canRecordIncoming: false,
      canRecordOutgoing: false,
      canRecordStockAdjustment: false,
      canAdjustStock: false,
    };
  }

  const isOwnerOrAdmin = membership.role === "owner" || membership.role === "admin";
  if (isOwnerOrAdmin) {
    return FULL_WORKSPACE_UI_CAPABILITIES;
  }

  const isRestrictedMember = isRestrictedWorkspaceMember(membership);
  if (membership.role === "viewer") {
    return {
      isRestrictedMember,
      isViewer: true,
      canViewDashboardCategories: false,
      canManageCategories: false,
      canViewWorkspaceSettings: false,
      canEditWorkspaceSettings: false,
      canViewWorkspaceMembers: false,
      canManageWorkspaceMembers: false,
      canCreateProducts: false,
      canEditProducts: false,
      canArchiveProducts: false,
      canRecordIncoming: false,
      canRecordOutgoing: false,
      canRecordStockAdjustment: false,
      canAdjustStock: false,
    };
  }

  const canRecordIncoming = readPermission(membership.permissions, "can_record_incoming", true);
  const canRecordOutgoing = readPermission(membership.permissions, "can_record_outgoing", true);
  const canRecordStockAdjustment = readPermission(
    membership.permissions,
    "can_record_adjustment",
    true,
  );

  return {
    isRestrictedMember,
    isViewer: false,
    canViewDashboardCategories: true,
    canManageCategories:
      !isRestrictedMember && readPermission(membership.permissions, "can_manage_categories", false),
    canViewWorkspaceSettings: false,
    canEditWorkspaceSettings: false,
    canViewWorkspaceMembers: false,
    canManageWorkspaceMembers: false,
    canCreateProducts: readPermission(membership.permissions, "can_create_products", true),
    canEditProducts: readPermission(membership.permissions, "can_edit_products", true),
    canArchiveProducts: readPermission(membership.permissions, "can_delete_products", true),
    canRecordIncoming,
    canRecordOutgoing,
    canRecordStockAdjustment,
    canAdjustStock: canRecordIncoming || canRecordOutgoing || canRecordStockAdjustment,
  };
}

export function scopeStoreDataByCategoryAccess(
  data: StoreData,
  membership: WorkspaceMembershipSummary | null,
  access: MemberCategoryAccessRecord | null,
): StoreData {
  if (!membership || !isRestrictedWorkspaceMember(membership)) {
    return data;
  }

  if (!access || access.memberId !== membership.id || access.categoryScope !== "restricted") {
    return data;
  }

  const allowedCategoryIds = new Set(access.categoryIds);
  const categories = data.categories.filter((category) => allowedCategoryIds.has(category.id));
  const products = data.products.filter((product) =>
    product.categoryId ? allowedCategoryIds.has(product.categoryId) : access.includeUncategorized,
  );
  const allowedProductIds = new Set(products.map((product) => product.id));
  const movements = data.movements.filter((movement) =>
    allowedProductIds.has(movement.productId),
  );

  return {
    ...data,
    categories,
    products,
    movements,
  };
}

export interface MemberActionPolicy {
  canManageAny: boolean;
  canChangeRole: boolean;
  canChangeStatus: boolean;
  canManageCategoryAccess: boolean;
  allowedRoles: WorkspaceRole[];
  isSelf: boolean;
  isLastActiveOwner: boolean;
  restrictionReason: string | null;
  categoryRestrictionReason: string | null;
}

export function getMemberActionPolicy({
  callerMembership,
  callerUserId,
  targetMember,
  allMembers,
}: {
  callerMembership: WorkspaceMembershipSummary | null;
  callerUserId: string | null;
  targetMember: WorkspaceMemberRecord;
  allMembers: WorkspaceMemberRecord[];
}): MemberActionPolicy {
  const isSelf = Boolean(callerUserId && targetMember.userId === callerUserId);
  const activeOwnerCount = allMembers.filter(
    (member) => member.role === "owner" && member.status === "active",
  ).length;
  const isLastActiveOwner =
    targetMember.role === "owner" && targetMember.status === "active" && activeOwnerCount <= 1;

  if (!canManageWorkspaceMembers(callerMembership) || !callerMembership) {
    return {
      canManageAny: false,
      canChangeRole: false,
      canChangeStatus: false,
      canManageCategoryAccess: false,
      allowedRoles: [],
      isSelf,
      isLastActiveOwner,
      restrictionReason: null,
      categoryRestrictionReason: null,
    };
  }

  if (isSelf) {
    return {
      canManageAny: false,
      canChangeRole: false,
      canChangeStatus: false,
      canManageCategoryAccess: false,
      allowedRoles: [],
      isSelf: true,
      isLastActiveOwner,
      restrictionReason: "You cannot modify your own membership.",
      categoryRestrictionReason: "You cannot modify your own category permissions.",
    };
  }

  if (callerMembership.role === "admin") {
    if (targetMember.role === "owner" || targetMember.role === "admin") {
      return {
        canManageAny: false,
        canChangeRole: false,
        canChangeStatus: false,
        canManageCategoryAccess: false,
        allowedRoles: [],
        isSelf: false,
        isLastActiveOwner,
        restrictionReason: "Admins cannot modify owners or other admins.",
        categoryRestrictionReason: "Owners and admins always have full category access.",
      };
    }

    return {
      canManageAny: true,
      canChangeRole: true,
      canChangeStatus: true,
      canManageCategoryAccess: true,
      allowedRoles: ["staff", "viewer"],
      isSelf: false,
      isLastActiveOwner,
      restrictionReason: null,
      categoryRestrictionReason: null,
    };
  }

  const targetIsManager = targetMember.role === "owner" || targetMember.role === "admin";

  if (isLastActiveOwner) {
    return {
      canManageAny: false,
      canChangeRole: false,
      canChangeStatus: false,
      canManageCategoryAccess: false,
      allowedRoles: [],
      isSelf: false,
      isLastActiveOwner: true,
      restrictionReason: "The last active owner cannot be demoted or suspended.",
      categoryRestrictionReason: "Owners and admins always have full category access.",
    };
  }

  return {
    canManageAny: true,
    canChangeRole: true,
    canChangeStatus: true,
    canManageCategoryAccess: !targetIsManager,
    allowedRoles: ["owner", "admin", "staff", "viewer"],
    isSelf: false,
    isLastActiveOwner: false,
    restrictionReason: null,
    categoryRestrictionReason: targetIsManager
      ? "Owners and admins always have full category access."
      : null,
  };
}

export function validateWorkspaceSettingsInput(input: UpdateWorkspaceSettingsInput): {
  businessName: string;
  businessInfo: string;
  currency: string;
  lowStockAlerts: boolean;
  weeklyDigest: boolean;
  errors: { businessName?: string; businessInfo?: string; currency?: string };
} {
  const base = validateCreateWorkspaceInput({
    businessName: input.businessName,
    businessInfo: input.businessInfo,
    currency: input.currency,
  });

  return {
    ...base,
    lowStockAlerts: Boolean(input.lowStockAlerts),
    weeklyDigest: Boolean(input.weeklyDigest),
  };
}

export function parseWorkspaceSummaryRow(raw: unknown): AuthActionResult<WorkspaceSummary> {
  if (!isRecord(raw)) {
    return { ok: false, error: "Unexpected response while saving workspace settings." };
  }

  if (
    typeof raw.id !== "string" ||
    typeof raw.business_name !== "string" ||
    typeof raw.currency !== "string"
  ) {
    return { ok: false, error: "Workspace response is missing required workspace details." };
  }

  return {
    ok: true,
    data: {
      id: raw.id,
      slug: typeof raw.slug === "string" ? raw.slug : null,
      businessName: raw.business_name,
      businessInfo: typeof raw.business_info === "string" ? raw.business_info : null,
      currency: raw.currency,
      lowStockAlerts: typeof raw.low_stock_alerts === "boolean" ? raw.low_stock_alerts : null,
      weeklyDigest: typeof raw.weekly_digest === "boolean" ? raw.weekly_digest : null,
      archivedAt: typeof raw.archived_at === "string" ? raw.archived_at : null,
    },
  };
}

function parseCategoryIdArray(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string" || !item.trim()) {
      return null;
    }
    const trimmed = item.trim();
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      ids.push(trimmed);
    }
  }
  return ids;
}

export function parseWorkspaceMembersRpcPayload(
  raw: unknown,
): AuthActionResult<WorkspaceMemberRecord[]> {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Unexpected response while loading workspace members." };
  }

  const members: WorkspaceMemberRecord[] = [];
  for (const row of raw) {
    if (!isRecord(row)) continue;
    if (
      typeof row.member_id !== "string" ||
      typeof row.user_id !== "string" ||
      typeof row.full_name !== "string" ||
      !isWorkspaceRole(row.role) ||
      !isMembershipStatus(row.status) ||
      typeof row.joined_at !== "string"
    ) {
      return { ok: false, error: "Workspace member list returned an invalid record." };
    }

    const parsedIds =
      row.category_ids !== undefined ? parseCategoryIdArray(row.category_ids) : null;
    const hasEmbeddedAccess =
      isCategoryScope(row.category_scope) &&
      typeof row.include_uncategorized === "boolean" &&
      parsedIds !== null;

    members.push({
      memberId: row.member_id,
      userId: row.user_id,
      fullName: row.full_name,
      role: row.role,
      status: row.status,
      joinedAt: row.joined_at,
      categoryScope: isCategoryScope(row.category_scope) ? row.category_scope : "all",
      includeUncategorized:
        typeof row.include_uncategorized === "boolean" ? row.include_uncategorized : false,
      categoryIds: parsedIds ?? [],
      categoryAccessLoaded: hasEmbeddedAccess,
    });
  }

  return { ok: true, data: members };
}

export function parseMemberCategoryAccessRpcPayload(
  raw: unknown,
): AuthActionResult<MemberCategoryAccessRecord[]> {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Unexpected response while loading member category permissions." };
  }

  const records: MemberCategoryAccessRecord[] = [];
  for (const row of raw) {
    if (!isRecord(row)) continue;
    const parsedIds = parseCategoryIdArray(row.category_ids);
    if (
      typeof row.member_id !== "string" ||
      !isCategoryScope(row.category_scope) ||
      typeof row.include_uncategorized !== "boolean" ||
      parsedIds === null
    ) {
      return {
        ok: false,
        error: "Member category permissions response returned an invalid record.",
      };
    }

    records.push({
      memberId: row.member_id,
      categoryScope: row.category_scope,
      includeUncategorized: row.include_uncategorized,
      categoryIds: parsedIds,
    });
  }

  return { ok: true, data: records };
}

export function mergeMemberCategoryAccess(
  members: WorkspaceMemberRecord[],
  accessRecords: MemberCategoryAccessRecord[],
): WorkspaceMemberRecord[] {
  const accessByMemberId = new Map<string, MemberCategoryAccessRecord>();
  for (const record of accessRecords) {
    accessByMemberId.set(record.memberId, record);
  }

  return members.map((member) => {
    const access = accessByMemberId.get(member.memberId);
    if (!access) {
      return member;
    }
    return {
      ...member,
      categoryScope: access.categoryScope,
      includeUncategorized: access.includeUncategorized,
      categoryIds: access.categoryIds,
      categoryAccessLoaded: true,
    };
  });
}

export function parseWorkspaceCategoriesRows(
  raw: unknown,
): AuthActionResult<WorkspaceCategoryOption[]> {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Unexpected response while loading workspace categories." };
  }

  const categories: WorkspaceCategoryOption[] = [];
  for (const row of raw) {
    if (!isRecord(row)) continue;
    if (typeof row.id !== "string" || !row.id.trim() || typeof row.name !== "string") {
      return { ok: false, error: "Workspace categories response returned an invalid record." };
    }
    categories.push({
      id: row.id.trim(),
      name: row.name,
      description: typeof row.description === "string" ? row.description : "",
    });
  }

  return { ok: true, data: categories };
}

export function validateUpdateMemberCategoryAccessInput(
  input: UpdateMemberCategoryAccessInput,
): AuthActionResult<UpdateMemberCategoryAccessInput> {
  const workspaceId = input.workspaceId.trim();
  const memberId = input.memberId.trim();

  if (!workspaceId || !memberId) {
    return { ok: false, error: "Select a valid workspace member to update category permissions." };
  }

  if (!isCategoryScope(input.categoryScope)) {
    return { ok: false, error: "Choose either All categories or Selected categories." };
  }

  if (typeof input.includeUncategorized !== "boolean") {
    return { ok: false, error: "Specify whether uncategorized products should be included." };
  }

  if (!Array.isArray(input.categoryIds)) {
    return { ok: false, error: "Selected categories must be provided as a list." };
  }

  const normalizedIds: string[] = [];
  const seen = new Set<string>();
  for (const rawId of input.categoryIds) {
    if (typeof rawId !== "string" || !rawId.trim()) {
      return { ok: false, error: "Category selections cannot include empty entries." };
    }
    const id = rawId.trim();
    if (seen.has(id)) {
      return { ok: false, error: "Duplicate categories are not allowed in category assignments." };
    }
    seen.add(id);
    normalizedIds.push(id);
  }

  return {
    ok: true,
    data: {
      workspaceId,
      memberId,
      categoryScope: input.categoryScope,
      includeUncategorized: input.includeUncategorized,
      categoryIds: input.categoryScope === "restricted" ? normalizedIds : [],
    },
  };
}

export function parseUpdateMemberCategoryAccessRpcPayload(
  raw: unknown,
): AuthActionResult<UpdateMemberCategoryAccessResultData> {
  if (!isRecord(raw) || raw.success !== true || typeof raw.member_id !== "string") {
    return {
      ok: false,
      error: "Unexpected response while saving member category permissions.",
    };
  }

  const parsedIds = parseCategoryIdArray(raw.category_ids);
  if (
    !isCategoryScope(raw.category_scope) ||
    typeof raw.include_uncategorized !== "boolean" ||
    parsedIds === null
  ) {
    return {
      ok: false,
      error: "Category permission update returned incomplete assignment details.",
    };
  }

  return {
    ok: true,
    data: {
      success: true,
      memberId: raw.member_id,
      categoryScope: raw.category_scope,
      includeUncategorized: raw.include_uncategorized,
      categoryIds: parsedIds,
    },
  };
}

export function formatMemberCategoryAccessSummary(
  member: WorkspaceMemberRecord,
  categories: WorkspaceCategoryOption[],
): {
  scopeBadge: string;
  details: string | null;
} | null {
  if (member.role === "owner" || member.role === "admin") {
    return {
      scopeBadge: "Full access",
      details: "All categories and uncategorized products",
    };
  }

  if (!member.categoryAccessLoaded) {
    return null;
  }

  if (member.categoryScope === "all") {
    return {
      scopeBadge: "All categories",
      details: member.includeUncategorized
        ? "Includes uncategorized products"
        : "Excludes uncategorized products",
    };
  }

  const categoryNameById = new Map(categories.map((category) => [category.id, category.name]));
  const assignedNames = member.categoryIds.map(
    (categoryId) => categoryNameById.get(categoryId) ?? "Assigned category",
  );

  let categoryText: string;
  if (assignedNames.length === 0) {
    categoryText = "No categories selected";
  } else if (assignedNames.length <= 3) {
    categoryText = assignedNames.join(", ");
  } else {
    categoryText = `${assignedNames.slice(0, 3).join(", ")} +${assignedNames.length - 3} more`;
  }

  return {
    scopeBadge: assignedNames.length === 0 ? "Selected (0)" : `Selected (${assignedNames.length})`,
    details: `${categoryText} · ${
      member.includeUncategorized ? "Includes uncategorized" : "Excludes uncategorized"
    }`,
  };
}

export function parseUpdateWorkspaceMemberRpcPayload(
  raw: unknown,
): AuthActionResult<UpdateWorkspaceMemberResultData> {
  if (!isRecord(raw) || raw.success !== true || typeof raw.member_id !== "string") {
    return { ok: false, error: "Unexpected response while updating workspace member." };
  }

  return {
    ok: true,
    data: {
      success: true,
      memberId: raw.member_id,
    },
  };
}

export async function updateWorkspaceSettings(
  workspaceId: string,
  input: UpdateWorkspaceSettingsInput,
): Promise<AuthActionResult<WorkspaceSummary>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const trimmedWorkspaceId = workspaceId.trim();
  if (!trimmedWorkspaceId) {
    return { ok: false, error: "Select an active workspace before updating settings." };
  }

  const validated = validateWorkspaceSettingsInput(input);
  const firstError =
    validated.errors.businessName ?? validated.errors.businessInfo ?? validated.errors.currency;
  if (firstError) {
    return { ok: false, error: firstError };
  }

  try {
    const { data, error } = await supabase.rpc("update_workspace_settings", {
      p_workspace_id: trimmedWorkspaceId,
      p_business_name: validated.businessName,
      p_business_info: validated.businessInfo,
      p_currency: validated.currency,
      p_low_stock_alerts: validated.lowStockAlerts,
      p_weekly_digest: validated.weeklyDigest,
    });

    if (error) {
      return {
        ok: false,
        error: formatWorkspaceError(error, "Unable to update workspace settings."),
      };
    }

    return parseWorkspaceSummaryRow(data);
  } catch (err) {
    return {
      ok: false,
      error: formatWorkspaceError(err, "Unable to update workspace settings."),
    };
  }
}

export async function listWorkspaceMembers(
  workspaceId: string,
): Promise<AuthActionResult<WorkspaceMemberRecord[]>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const trimmedWorkspaceId = workspaceId.trim();
  if (!trimmedWorkspaceId) {
    return { ok: false, error: "Select a workspace to load members." };
  }

  try {
    const { data, error } = await supabase.rpc("list_workspace_members", {
      p_workspace_id: trimmedWorkspaceId,
    });

    if (error) {
      return {
        ok: false,
        error: formatWorkspaceError(error, "Unable to load workspace members."),
      };
    }

    return parseWorkspaceMembersRpcPayload(data);
  } catch (err) {
    return {
      ok: false,
      error: formatWorkspaceError(err, "Unable to load workspace members."),
    };
  }
}

export async function listWorkspaceMemberCategoryAccess(
  workspaceId: string,
): Promise<AuthActionResult<MemberCategoryAccessRecord[]>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const trimmedWorkspaceId = workspaceId.trim();
  if (!trimmedWorkspaceId) {
    return { ok: false, error: "Select a workspace to load category permissions." };
  }

  try {
    const { data, error } = await supabase.rpc("list_workspace_member_category_access", {
      p_workspace_id: trimmedWorkspaceId,
    });

    if (error) {
      return {
        ok: false,
        error: formatWorkspaceError(error, "Unable to load member category permissions."),
      };
    }

    return parseMemberCategoryAccessRpcPayload(data);
  } catch (err) {
    return {
      ok: false,
      error: formatWorkspaceError(err, "Unable to load member category permissions."),
    };
  }
}

export async function listWorkspaceCategories(
  workspaceId: string,
): Promise<AuthActionResult<WorkspaceCategoryOption[]>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const trimmedWorkspaceId = workspaceId.trim();
  if (!trimmedWorkspaceId) {
    return { ok: false, error: "Select a workspace to load categories." };
  }

  try {
    const { data, error } = await supabase
      .from("categories")
      .select("id, name, description")
      .eq("workspace_id", trimmedWorkspaceId)
      .order("name", { ascending: true });

    if (error) {
      return {
        ok: false,
        error: formatWorkspaceError(error, "Unable to load workspace categories."),
      };
    }

    return parseWorkspaceCategoriesRows(data);
  } catch (err) {
    return {
      ok: false,
      error: formatWorkspaceError(err, "Unable to load workspace categories."),
    };
  }
}

export async function updateMemberCategoryAccess(
  input: UpdateMemberCategoryAccessInput,
): Promise<AuthActionResult<UpdateMemberCategoryAccessResultData>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const validated = validateUpdateMemberCategoryAccessInput(input);
  if (!validated.ok) {
    return validated;
  }

  try {
    const { data, error } = await supabase.rpc("update_member_category_access", {
      p_workspace_id: validated.data.workspaceId,
      p_member_id: validated.data.memberId,
      p_category_scope: validated.data.categoryScope,
      p_include_uncategorized: validated.data.includeUncategorized,
      p_category_ids: validated.data.categoryIds,
    });

    if (error) {
      return {
        ok: false,
        error: formatWorkspaceError(error, "Unable to update member category permissions."),
      };
    }

    return parseUpdateMemberCategoryAccessRpcPayload(data);
  } catch (err) {
    return {
      ok: false,
      error: formatWorkspaceError(err, "Unable to update member category permissions."),
    };
  }
}

export async function updateWorkspaceMember(
  input: UpdateWorkspaceMemberInput,
): Promise<AuthActionResult<UpdateWorkspaceMemberResultData>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const workspaceId = input.workspaceId.trim();
  const memberId = input.memberId.trim();
  if (!workspaceId || !memberId) {
    return { ok: false, error: "Select a valid workspace member to update." };
  }

  if (input.newRole === undefined && input.newStatus === undefined) {
    return { ok: false, error: "Specify a role or status update." };
  }

  if (input.newRole !== undefined && !isWorkspaceRole(input.newRole)) {
    return { ok: false, error: "Invalid workspace role specified." };
  }

  if (input.newStatus !== undefined && !isMembershipStatus(input.newStatus)) {
    return { ok: false, error: "Invalid membership status specified." };
  }

  try {
    const { data, error } = await supabase.rpc("update_workspace_member", {
      p_workspace_id: workspaceId,
      p_member_id: memberId,
      p_new_role: input.newRole ?? null,
      p_new_status: input.newStatus ?? null,
    });

    if (error) {
      return {
        ok: false,
        error: formatWorkspaceError(error, "Unable to update workspace member."),
      };
    }

    return parseUpdateWorkspaceMemberRpcPayload(data);
  } catch (err) {
    return {
      ok: false,
      error: formatWorkspaceError(err, "Unable to update workspace member."),
    };
  }
}

export async function createWorkspace(
  input: CreateWorkspaceInput,
): Promise<AuthActionResult<CreateWorkspaceResultData>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const { businessName, businessInfo, currency, errors } = validateCreateWorkspaceInput(input);
  const firstError = errors.businessName ?? errors.businessInfo ?? errors.currency;
  if (firstError) {
    return { ok: false, error: firstError };
  }

  try {
    const { data, error } = await supabase.rpc("create_workspace", {
      p_business_name: businessName,
      p_business_info: businessInfo,
      p_currency: currency,
    });

    if (error) {
      return {
        ok: false,
        error: formatWorkspaceError(error, "Unable to create workspace. Please try again."),
      };
    }

    return parseCreateWorkspaceRpcPayload(data);
  } catch (err) {
    return {
      ok: false,
      error: formatWorkspaceError(err, "Unable to create workspace. Please try again."),
    };
  }
}

export async function listWorkspaceInvitations(
  workspaceId: string,
): Promise<AuthActionResult<WorkspaceInvitationRecord[]>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const cleanWorkspaceId = workspaceId.trim();
  if (!cleanWorkspaceId) {
    return { ok: false, error: "Select a valid workspace to view invitations." };
  }

  try {
    const { data, error } = await supabase.rpc("list_workspace_invitations", {
      p_workspace_id: cleanWorkspaceId,
    });

    if (error) {
      return {
        ok: false,
        error: formatWorkspaceError(error, "Unable to load workspace invitations."),
      };
    }

    if (!Array.isArray(data)) {
      return { ok: true, data: [] };
    }

    const invitations: WorkspaceInvitationRecord[] = data.map((row: any) => ({
      invitationId: String(row.invitation_id ?? ""),
      workspaceId: String(row.workspace_id ?? cleanWorkspaceId),
      email: String(row.email ?? ""),
      role: isWorkspaceRole(row.role) ? row.role : "staff",
      categoryScope: isCategoryScope(row.category_scope) ? row.category_scope : "all",
      includeUncategorized: Boolean(row.include_uncategorized),
      categoryIds: Array.isArray(row.category_ids) ? row.category_ids.map(String) : [],
      status: ["pending", "accepted", "expired", "revoked"].includes(row.status) ? row.status : "pending",
      expiresAt: String(row.expires_at ?? ""),
      createdAt: String(row.created_at ?? ""),
      invitedByName: String(row.invited_by_name ?? "Workspace Member"),
    }));

    return { ok: true, data: invitations };
  } catch (err) {
    return {
      ok: false,
      error: formatWorkspaceError(err, "Unable to load workspace invitations."),
    };
  }
}

export async function createWorkspaceInvitation(
  input: CreateWorkspaceInvitationInput,
): Promise<AuthActionResult<CreateWorkspaceInvitationResultData>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const workspaceId = input.workspaceId.trim();
  const email = input.email.trim().toLowerCase();
  if (!workspaceId) {
    return { ok: false, error: "Select a valid workspace." };
  }
  if (!email || !email.includes("@")) {
    return { ok: false, error: "Enter a valid email address for the invitation." };
  }
  if (!isWorkspaceRole(input.role)) {
    return { ok: false, error: "Select a valid role for the invitation." };
  }
  if (!isCategoryScope(input.categoryScope)) {
    return { ok: false, error: "Select a valid category permission scope." };
  }

  try {
    const { data, error } = await supabase.rpc("create_workspace_invitation", {
      p_workspace_id: workspaceId,
      p_email: email,
      p_role: input.role,
      p_category_scope: input.categoryScope,
      p_include_uncategorized: input.includeUncategorized,
      p_category_ids: input.categoryScope === "restricted" ? input.categoryIds : [],
    });

    if (error) {
      return {
        ok: false,
        error: formatWorkspaceError(error, "Unable to create invitation. Please verify details."),
      };
    }

    if (!isRecord(data)) {
      return { ok: false, error: "Invalid response received from invitation creation." };
    }

    return {
      ok: true,
      data: {
        invitationId: String(data.invitation_id ?? ""),
        token: String(data.token ?? ""),
        email: String(data.email ?? email),
        role: isWorkspaceRole(data.role) ? data.role : input.role,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: formatWorkspaceError(err, "Unable to create invitation. Please try again."),
    };
  }
}

export async function revokeWorkspaceInvitation(
  workspaceId: string,
  invitationId: string,
): Promise<AuthActionResult<{ success: boolean; invitationId: string }>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const cleanWorkspaceId = workspaceId.trim();
  const cleanInvitationId = invitationId.trim();
  if (!cleanWorkspaceId || !cleanInvitationId) {
    return { ok: false, error: "Invalid invitation reference." };
  }

  try {
    const { data, error } = await supabase.rpc("revoke_workspace_invitation", {
      p_workspace_id: cleanWorkspaceId,
      p_invitation_id: cleanInvitationId,
    });

    if (error) {
      return {
        ok: false,
        error: formatWorkspaceError(error, "Unable to revoke invitation."),
      };
    }

    if (!isRecord(data) || !data.success) {
      return { ok: false, error: "Failed to revoke invitation." };
    }

    return {
      ok: true,
      data: {
        success: true,
        invitationId: cleanInvitationId,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: formatWorkspaceError(err, "Unable to revoke invitation."),
    };
  }
}

export async function acceptWorkspaceInvitation(
  token: string,
): Promise<AuthActionResult<{ workspaceId: string; memberId: string; role: WorkspaceRole }>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const cleanToken = token.trim();
  if (!cleanToken) {
    return { ok: false, error: "Invalid invitation token." };
  }

  try {
    const { data, error } = await supabase.rpc("accept_workspace_invitation", {
      p_token: cleanToken,
    });

    if (error) {
      return {
        ok: false,
        error: formatWorkspaceError(error, "Unable to accept invitation. The link may have expired or was revoked."),
      };
    }

    if (!isRecord(data) || !data.success) {
      return { ok: false, error: "Failed to accept invitation." };
    }

    return {
      ok: true,
      data: {
        workspaceId: String(data.workspace_id ?? ""),
        memberId: String(data.member_id ?? ""),
        role: isWorkspaceRole(data.role) ? data.role : "staff",
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: formatWorkspaceError(err, "Unable to accept invitation. Please try again."),
    };
  }
}

export type InvitationAcceptanceErrorKind =
  | "email_mismatch"
  | "unconfirmed_email"
  | "terminal"
  | "transient";

export interface PendingInvitationErrorState {
  message: string;
  kind: InvitationAcceptanceErrorKind;
}

function getLocalStorage(): StorageLike | null {
  if (typeof globalThis.localStorage === "undefined") return null;
  return globalThis.localStorage;
}

export function isValidInvitationToken(token: string | null | undefined): token is string {
  if (typeof token !== "string") return false;
  const trimmed = token.trim();
  return INVITATION_TOKEN_PATTERN.test(trimmed);
}

export function extractInvitationTokenFromLocation(loc: {
  search?: string;
  hash?: string;
}): string | null {
  if (loc.search) {
    const queryParams = new URLSearchParams(loc.search);
    const queryToken = queryParams.get("accept_invite")?.trim();
    if (isValidInvitationToken(queryToken)) {
      return queryToken;
    }
  }

  if (loc.hash) {
    const fragment = loc.hash.startsWith("#") ? loc.hash.slice(1) : loc.hash;
    if (fragment) {
      const hashParams = new URLSearchParams(fragment);
      const hashToken = hashParams.get("accept-invite")?.trim();
      if (isValidInvitationToken(hashToken)) {
        return hashToken;
      }

      const match = fragment.match(/(?:^|&)accept-invite=([a-zA-Z0-9_-]+)/);
      if (match && isValidInvitationToken(match[1])) {
        return match[1].trim();
      }
    }
  }

  return null;
}

export function buildLocationWithoutInvitationToken(loc: {
  pathname?: string;
  search?: string;
  hash?: string;
}): string {
  const pathname = loc.pathname || "/";
  const searchParams = new URLSearchParams(loc.search || "");
  searchParams.delete("accept_invite");
  const nextSearch = searchParams.toString();

  let nextHash = loc.hash || "";
  if (nextHash) {
    const fragment = nextHash.startsWith("#") ? nextHash.slice(1) : nextHash;
    if (fragment.includes("accept-invite=")) {
      const hashParams = new URLSearchParams(fragment);
      if (hashParams.has("accept-invite")) {
        hashParams.delete("accept-invite");
        const remaining = hashParams.toString();
        nextHash = remaining ? `#${remaining}` : "";
      } else {
        const cleaned = fragment
          .replace(/(?:^|&)accept-invite=[a-zA-Z0-9_-]*/g, "")
          .replace(/^&+/, "");
        nextHash = cleaned ? `#${cleaned}` : "";
      }
    }
  }

  return `${pathname}${nextSearch ? `?${nextSearch}` : ""}${nextHash}`;
}

export function readPendingInvitationToken(
  storage: StorageLike | null = getLocalStorage(),
): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PENDING_INVITATION_STORAGE_KEY);
    if (!raw) return null;
    const trimmed = raw.trim();
    return isValidInvitationToken(trimmed) ? trimmed : null;
  } catch {
    return null;
  }
}

export function persistPendingInvitationToken(
  token: string,
  storage: StorageLike | null = getLocalStorage(),
): void {
  if (!storage || !isValidInvitationToken(token)) return;
  try {
    storage.setItem(PENDING_INVITATION_STORAGE_KEY, token.trim());
  } catch {
    // Ignore storage write restrictions.
  }
}

export function clearPendingInvitationToken(
  storage: StorageLike | null = getLocalStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(PENDING_INVITATION_STORAGE_KEY);
  } catch {
    // Ignore storage removal restrictions.
  }
}

export function capturePendingInvitationFromUrl(
  storage: StorageLike | null = getLocalStorage(),
): { token: string | null; capturedFromUrl: boolean } {
  if (typeof window === "undefined") {
    return { token: readPendingInvitationToken(storage), capturedFromUrl: false };
  }

  const urlToken = extractInvitationTokenFromLocation({
    search: window.location.search,
    hash: window.location.hash,
  });

  if (urlToken) {
    persistPendingInvitationToken(urlToken, storage);
    const cleanedUrl = buildLocationWithoutInvitationToken({
      pathname: window.location.pathname,
      search: window.location.search,
      hash: window.location.hash,
    });
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (cleanedUrl !== currentUrl) {
      try {
        if (window.history?.replaceState) {
          window.history.replaceState(null, "", cleanedUrl);
        } else if (window.location.hash.includes("accept-invite=")) {
          window.location.hash = "";
        }
      } catch {
        // Ignore history restrictions.
      }
    }
    return { token: urlToken, capturedFromUrl: true };
  }

  return { token: readPendingInvitationToken(storage), capturedFromUrl: false };
}

export function buildInvitationAcceptanceUrl(
  token: string,
  origin: string,
  pathname: string,
): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const cleanPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const params = new URLSearchParams({ accept_invite: token.trim() });
  return `${cleanOrigin}${cleanPath}?${params.toString()}`;
}

export function buildEmailConfirmationRedirectUrl(
  pendingInviteToken: string | null | undefined,
  origin?: string,
  pathname?: string,
): string | undefined {
  const resolvedOrigin =
    origin ?? (typeof window !== "undefined" ? window.location.origin : undefined);
  const resolvedPathname =
    pathname ?? (typeof window !== "undefined" ? window.location.pathname : undefined);
  if (!resolvedOrigin || !resolvedPathname) return undefined;

  if (isValidInvitationToken(pendingInviteToken)) {
    return buildInvitationAcceptanceUrl(pendingInviteToken, resolvedOrigin, resolvedPathname);
  }

  return `${resolvedOrigin}${resolvedPathname}`;
}

export function classifyInvitationAcceptanceError(
  message: string,
): InvitationAcceptanceErrorKind {
  const lower = message.toLowerCase();
  if (lower.includes("email mismatch")) {
    return "email_mismatch";
  }
  if (lower.includes("email verification is required")) {
    return "unconfirmed_email";
  }
  if (
    lower.includes("invalid, expired, or already accepted invitation token") ||
    lower.includes("already an owner of this workspace") ||
    lower.includes("already an active member of this workspace") ||
    lower.includes("membership in this workspace is currently suspended") ||
    lower.includes("no longer accepts new members") ||
    lower.includes("invalid invitation token")
  ) {
    return "terminal";
  }
  return "transient";
}


