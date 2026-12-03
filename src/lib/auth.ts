import type { AuthChangeEvent, Session, User } from "@supabase/supabase-js";
import {
  isSupabaseConfigured,
  PASSWORD_RECOVERY_STORAGE_KEY,
  supabase,
} from "@/lib/supabase";
import type {
  AuthActionResult,
  CategoryScope,
  MembershipStatus,
  SignInResultData,
  SignUpResultData,
  UpdateOwnProfileInput,
  UserProfile,
  WorkspaceMembershipSummary,
  WorkspaceRole,
  WorkspaceSummary,
} from "@/types/auth";

export { PASSWORD_RECOVERY_STORAGE_KEY };

const UNCONFIGURED_ERROR = "Cloud authentication is not configured for this workspace.";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function getRecoveryStorage(): StorageLike | null {
  if (typeof globalThis.sessionStorage === "undefined") return null;
  return globalThis.sessionStorage;
}

export function persistPendingPasswordRecovery(
  userId: string | null,
  storage: StorageLike | null = getRecoveryStorage(),
): void {
  if (!storage) return;
  try {
    if (userId && userId.trim()) {
      storage.setItem(PASSWORD_RECOVERY_STORAGE_KEY, userId.trim());
    } else {
      storage.removeItem(PASSWORD_RECOVERY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage write restrictions.
  }
}

export function readPendingPasswordRecovery(
  storage: StorageLike | null = getRecoveryStorage(),
): string | null {
  if (!storage) return null;
  try {
    const value = storage.getItem(PASSWORD_RECOVERY_STORAGE_KEY);
    return value && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

export function clearPendingPasswordRecovery(
  storage: StorageLike | null = getRecoveryStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(PASSWORD_RECOVERY_STORAGE_KEY);
  } catch {
    // Ignore storage removal restrictions.
  }
}

const AUTH_CALLBACK_ERROR_KEYS = ["error", "error_code", "error_description"] as const;

export function extractAuthCallbackErrorFromLocation(loc: {
  search?: string;
  hash?: string;
}): string | null {
  const searchParams = new URLSearchParams(loc.search ?? "");
  const rawHash = loc.hash ?? "";
  const fragment = rawHash.startsWith("#") ? rawHash.slice(1) : rawHash;
  const hashHasParams = fragment.includes("=") && !fragment.startsWith("accept-invite=");
  const hashParams = new URLSearchParams(hashHasParams ? fragment : "");

  const error = searchParams.get("error") ?? hashParams.get("error");
  const errorCode = searchParams.get("error_code") ?? hashParams.get("error_code");
  const errorDescription =
    searchParams.get("error_description") ?? hashParams.get("error_description");

  if (!error && !errorCode && !errorDescription) {
    return null;
  }

  const normalizedCode = (errorCode ?? "").trim().toLowerCase();
  const normalizedDesc = (errorDescription ?? "").replace(/\+/g, " ").trim();
  const lowerDesc = normalizedDesc.toLowerCase();

  if (
    normalizedCode === "otp_expired" ||
    normalizedCode === "otp_disabled" ||
    lowerDesc.includes("expired") ||
    lowerDesc.includes("invalid")
  ) {
    return "This password reset or verification link is invalid or has expired. Please request a new link.";
  }

  if (normalizedDesc) {
    return normalizedDesc;
  }

  return "Authentication link could not be verified. Please request a new link and try again.";
}

export function buildLocationWithoutAuthError(loc: {
  pathname?: string;
  search?: string;
  hash?: string;
}): string {
  const pathname = loc.pathname || "/";
  const searchParams = new URLSearchParams(loc.search ?? "");
  for (const key of AUTH_CALLBACK_ERROR_KEYS) {
    searchParams.delete(key);
  }
  const nextSearch = searchParams.toString();

  const rawHash = loc.hash ?? "";
  let nextHash = "";
  if (rawHash && rawHash.length > 1) {
    const fragment = rawHash.startsWith("#") ? rawHash.slice(1) : rawHash;
    if (fragment.includes("=") && !fragment.startsWith("accept-invite=")) {
      const hashParams = new URLSearchParams(fragment);
      for (const key of AUTH_CALLBACK_ERROR_KEYS) {
        hashParams.delete(key);
      }
      const cleanedFragment = hashParams.toString();
      nextHash = cleanedFragment ? `#${cleanedFragment}` : "";
    } else {
      nextHash = rawHash;
    }
  }

  return `${pathname}${nextSearch ? `?${nextSearch}` : ""}${nextHash}`;
}

function formatAuthError(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim()) {
      return msg.trim();
    }
  }
  return fallback;
}

export function isSessionInvalidError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("jwt expired") ||
    lower.includes("invalid jwt") ||
    lower.includes("session_not_found") ||
    lower.includes("refresh_token_not_found") ||
    lower.includes("invalid refresh token") ||
    lower.includes("auth session missing") ||
    lower.includes("session from session_id") ||
    lower.includes("token has expired") ||
    lower.includes("otp_expired") ||
    lower.includes("user from sub claim in jwt does not exist") ||
    (lower.includes("recovery") && (lower.includes("expired") || lower.includes("invalid")))
  );
}

export function isAuthAvailable(): boolean {
  return isSupabaseConfigured && supabase !== null;
}

export async function getCurrentSession(): Promise<AuthActionResult<Session | null>> {
  if (!supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      return { ok: false, error: formatAuthError(error, "Unable to restore session.") };
    }
    return { ok: true, data: data.session ?? null };
  } catch (err) {
    return { ok: false, error: formatAuthError(err, "Unable to restore session.") };
  }
}

export async function getVerifiedUser(): Promise<AuthActionResult<User | null>> {
  if (!supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error) {
      return { ok: false, error: formatAuthError(error, "Unable to verify session.") };
    }
    return { ok: true, data: data.user ?? null };
  } catch (err) {
    return { ok: false, error: formatAuthError(err, "Unable to verify session.") };
  }
}

export function subscribeToAuthState(
  callback: (event: AuthChangeEvent, session: Session | null) => void,
): () => void {
  if (!supabase) {
    return () => {};
  }
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });
  return () => {
    data.subscription.unsubscribe();
  };
}

export async function signInWithEmail(
  email: string,
  password: string,
): Promise<AuthActionResult<SignInResultData>> {
  if (!supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }
  const trimmedEmail = email.trim();
  if (!trimmedEmail || !password) {
    return { ok: false, error: "Enter your email address and password." };
  }
  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: trimmedEmail,
      password,
    });
    if (error) {
      return { ok: false, error: formatAuthError(error, "Sign-in failed.") };
    }
    return {
      ok: true,
      data: {
        user: data.user ?? null,
        session: data.session ?? null,
      },
    };
  } catch (err) {
    return { ok: false, error: formatAuthError(err, "Sign-in failed.") };
  }
}

export async function signUpWithEmail(input: {
  email: string;
  password: string;
  fullName?: string;
  emailRedirectTo?: string;
}): Promise<AuthActionResult<SignUpResultData>> {
  if (!supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }
  const trimmedEmail = input.email.trim();
  const trimmedName = input.fullName?.trim() ?? "";
  if (!trimmedEmail || !input.password) {
    return { ok: false, error: "Enter your email address and a password." };
  }
  try {
    const { data, error } = await supabase.auth.signUp({
      email: trimmedEmail,
      password: input.password,
      options: {
        data: trimmedName ? { full_name: trimmedName } : undefined,
        emailRedirectTo: input.emailRedirectTo,
      },
    });
    if (error) {
      return { ok: false, error: formatAuthError(error, "Account registration failed.") };
    }
    return {
      ok: true,
      data: {
        user: data.user ?? null,
        session: data.session ?? null,
        needsEmailConfirmation: Boolean(data.user && !data.session),
      },
    };
  } catch (err) {
    return { ok: false, error: formatAuthError(err, "Account registration failed.") };
  }
}

export async function signOutFromCloud(): Promise<AuthActionResult<null>> {
  if (!supabase) {
    return { ok: true, data: null };
  }
  try {
    const { error } = await supabase.auth.signOut();
    if (error) {
      return { ok: false, error: formatAuthError(error, "Sign-out failed.") };
    }
    return { ok: true, data: null };
  } catch (err) {
    return { ok: false, error: formatAuthError(err, "Sign-out failed.") };
  }
}

export async function requestPasswordReset(
  email: string,
  redirectTo?: string,
): Promise<AuthActionResult<null>> {
  if (!supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }
  const trimmedEmail = email.trim();
  if (!trimmedEmail) {
    return { ok: false, error: "Enter your email address." };
  }
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(
      trimmedEmail,
      redirectTo ? { redirectTo } : undefined,
    );
    if (error) {
      return { ok: false, error: formatAuthError(error, "Unable to send password reset email.") };
    }
    return { ok: true, data: null };
  } catch (err) {
    return { ok: false, error: formatAuthError(err, "Unable to send password reset email.") };
  }
}

export async function updateUserPassword(
  password: string,
): Promise<AuthActionResult<User | null>> {
  if (!supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }
  if (!password || password.length < 6) {
    return { ok: false, error: "Use at least 6 characters for your new password." };
  }
  try {
    const { data, error } = await supabase.auth.updateUser({ password });
    if (error) {
      return { ok: false, error: formatAuthError(error, "Unable to update password.") };
    }
    return { ok: true, data: data.user ?? null };
  } catch (err) {
    return { ok: false, error: formatAuthError(err, "Unable to update password.") };
  }
}

export async function fetchOwnProfile(
  userId: string,
): Promise<AuthActionResult<UserProfile | null>> {
  if (!supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, email, full_name, avatar_url, created_at, updated_at")
      .eq("id", userId)
      .maybeSingle();

    if (error) {
      return { ok: false, error: formatAuthError(error, "Unable to load user profile.") };
    }
    if (!data) {
      return { ok: true, data: null };
    }

    return {
      ok: true,
      data: {
        id: data.id,
        email: data.email,
        fullName: data.full_name,
        avatarUrl: data.avatar_url ?? null,
        createdAt: data.created_at,
        updatedAt: data.updated_at,
      },
    };
  } catch (err) {
    return { ok: false, error: formatAuthError(err, "Unable to load user profile.") };
  }
}

export const PROFILE_FULL_NAME_MAX_LENGTH = 120;
export const PROFILE_AVATAR_URL_MAX_LENGTH = 2048;
export const AVATAR_STORAGE_BUCKET = "avatars";
export const AVATAR_MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024; // 2 MiB
export const AVATAR_ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type AllowedAvatarMimeType = (typeof AVATAR_ALLOWED_MIME_TYPES)[number];

const AVATAR_EXTENSION_BY_MIME: Record<AllowedAvatarMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function isTemporarySignedStorageUrl(value: string | null | undefined): boolean {
  if (typeof value !== "string") return false;
  try {
    const parsed = new URL(value.trim());
    return /\/storage\/v1\/object\/sign\//i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function isValidHttpAvatarUrl(value: string | null | undefined): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > PROFILE_AVATAR_URL_MAX_LENGTH) return false;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (isTemporarySignedStorageUrl(trimmed)) {
      return false;
    }
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

export function validateAvatarFile(
  file: { name?: string; type?: string; size?: number } | null | undefined,
): AuthActionResult<{ mimeType: AllowedAvatarMimeType; extension: string }> {
  if (!file) {
    return { ok: false, error: "Select an image file to upload." };
  }

  const normalizedMime = typeof file.type === "string" ? file.type.trim().toLowerCase() : "";
  if (!AVATAR_ALLOWED_MIME_TYPES.includes(normalizedMime as AllowedAvatarMimeType)) {
    return { ok: false, error: "Choose a JPEG, PNG, or WebP image." };
  }

  const size = typeof file.size === "number" ? file.size : NaN;
  if (!Number.isFinite(size) || size <= 0) {
    return { ok: false, error: "The selected image file is empty." };
  }
  if (size > AVATAR_MAX_FILE_SIZE_BYTES) {
    return { ok: false, error: "Image must be 2 MiB or smaller." };
  }

  const mimeType = normalizedMime as AllowedAvatarMimeType;
  return {
    ok: true,
    data: {
      mimeType,
      extension: AVATAR_EXTENSION_BY_MIME[mimeType],
    },
  };
}

export function buildAvatarStoragePath(
  userId: string,
  mimeType: AllowedAvatarMimeType,
  uniqueToken?: string,
): string {
  const trimmedUserId = userId.trim();
  if (
    !trimmedUserId ||
    trimmedUserId.includes("/") ||
    trimmedUserId.includes("\\") ||
    trimmedUserId.includes("..")
  ) {
    throw new Error("Invalid user folder for avatar upload.");
  }

  const extension = AVATAR_EXTENSION_BY_MIME[mimeType];
  const rawToken =
    typeof uniqueToken === "string" && uniqueToken.trim()
      ? uniqueToken.trim()
      : typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const safeToken = rawToken.replace(/[^a-zA-Z0-9_-]/g, "") || Date.now().toString(36);
  const stamp = Date.now().toString(36);

  return `${trimmedUserId}/avatar-${stamp}-${safeToken}.${extension}`;
}

export function extractOwnAvatarStoragePath(
  avatarUrl: string | null | undefined,
  userId: string,
): string | null {
  const trimmedUserId = userId.trim();
  if (!trimmedUserId || !isValidHttpAvatarUrl(avatarUrl)) {
    return null;
  }
  try {
    const parsed = new URL(avatarUrl!.trim());
    const marker = `/storage/v1/object/public/${AVATAR_STORAGE_BUCKET}/`;
    const markerIdx = parsed.pathname.indexOf(marker);
    if (markerIdx === -1) return null;

    const relativePath = decodeURIComponent(parsed.pathname.slice(markerIdx + marker.length));
    const segments = relativePath.split("/").filter(Boolean);
    if (segments.length !== 2) return null;
    if (segments[0] !== trimmedUserId) return null;
    if (!segments[1] || segments[1] === "." || segments[1] === ".." || segments[1].includes("..")) {
      return null;
    }
    return `${segments[0]}/${segments[1]}`;
  } catch {
    return null;
  }
}

export function validateProfileUpdateInput(input: UpdateOwnProfileInput):
  | {
      ok: true;
      data: { fullName: string; avatarUrl?: string | null };
    }
  | {
      ok: false;
      error: string;
      fieldErrors: { fullName?: string; avatarUrl?: string };
    } {
  const fieldErrors: { fullName?: string; avatarUrl?: string } = {};
  const trimmedName = typeof input.fullName === "string" ? input.fullName.trim() : "";

  if (!trimmedName) {
    fieldErrors.fullName = "Enter your full name.";
  } else if (trimmedName.length > PROFILE_FULL_NAME_MAX_LENGTH) {
    fieldErrors.fullName = `Full name must be ${PROFILE_FULL_NAME_MAX_LENGTH} characters or fewer.`;
  }

  let normalizedAvatar: string | null | undefined = undefined;
  if (input.avatarUrl !== undefined) {
    if (input.avatarUrl === null) {
      normalizedAvatar = null;
    } else if (typeof input.avatarUrl !== "string") {
      fieldErrors.avatarUrl = "Enter a valid http:// or https:// image URL.";
    } else {
      const trimmedAvatar = input.avatarUrl.trim();
      if (!trimmedAvatar) {
        normalizedAvatar = null;
      } else if (trimmedAvatar.length > PROFILE_AVATAR_URL_MAX_LENGTH) {
        fieldErrors.avatarUrl = `Avatar URL must be ${PROFILE_AVATAR_URL_MAX_LENGTH} characters or fewer.`;
      } else if (isTemporarySignedStorageUrl(trimmedAvatar)) {
        fieldErrors.avatarUrl = "Temporary signed URLs cannot be saved as profile avatars.";
      } else if (!isValidHttpAvatarUrl(trimmedAvatar)) {
        fieldErrors.avatarUrl = "Enter a valid http:// or https:// image URL.";
      } else {
        normalizedAvatar = trimmedAvatar;
      }
    }
  }

  const firstError = fieldErrors.fullName ?? fieldErrors.avatarUrl;
  if (firstError) {
    return { ok: false, error: firstError, fieldErrors };
  }

  return {
    ok: true,
    data: {
      fullName: trimmedName,
      avatarUrl: normalizedAvatar,
    },
  };
}

export function resolveProfileDisplayName(
  profile: Pick<UserProfile, "fullName"> | null | undefined,
  user: Pick<User, "user_metadata"> | null | undefined,
): string {
  const metadataName =
    typeof user?.user_metadata?.full_name === "string" ? user.user_metadata.full_name.trim() : "";
  return profile?.fullName?.trim() || metadataName;
}

export function resolveProfileAvatarUrl(
  profile: Pick<UserProfile, "avatarUrl"> | null | undefined,
  profileLoaded: boolean,
  user: Pick<User, "user_metadata"> | null | undefined,
): string | null {
  if (profile) {
    return typeof profile.avatarUrl === "string" && isValidHttpAvatarUrl(profile.avatarUrl)
      ? profile.avatarUrl.trim()
      : null;
  }
  if (profileLoaded) {
    return null;
  }
  const metadataAvatar =
    typeof user?.user_metadata?.avatar_url === "string" ? user.user_metadata.avatar_url.trim() : "";
  return isValidHttpAvatarUrl(metadataAvatar) ? metadataAvatar : null;
}

type ProfileUpdateQueryClient = Pick<NonNullable<typeof supabase>, "from">;

export interface AvatarStorageBucketApi {
  upload: (
    path: string,
    fileBody: File | Blob,
    fileOptions?: { contentType?: string; upsert?: boolean; cacheControl?: string },
  ) => Promise<{ data: { path?: string } | null; error: unknown }>;
  getPublicUrl: (path: string) => { data: { publicUrl: string } };
  remove: (paths: string[]) => Promise<{ data: unknown; error: unknown }>;
}

export interface ProfileStorageAndQueryClient extends ProfileUpdateQueryClient {
  storage: {
    from: (bucketId: string) => AvatarStorageBucketApi;
  };
}

export async function uploadProfileAvatar(
  userId: string,
  file: File,
  client: Pick<ProfileStorageAndQueryClient, "storage"> | null = supabase,
): Promise<AuthActionResult<{ path: string; publicUrl: string }>> {
  if (!client) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }
  const trimmedUserId = userId.trim();
  if (!trimmedUserId) {
    return { ok: false, error: "Sign in to upload a profile avatar." };
  }

  const fileCheck = validateAvatarFile(file);
  if (!fileCheck.ok) {
    return { ok: false, error: fileCheck.error };
  }

  let objectPath: string;
  try {
    objectPath = buildAvatarStoragePath(trimmedUserId, fileCheck.data.mimeType);
  } catch (err) {
    return { ok: false, error: formatAuthError(err, "Invalid avatar upload destination.") };
  }

  // Strictly enforce own-folder confinement: <auth.uid()>/<unique-filename>
  const pathParts = objectPath.split("/");
  if (pathParts.length !== 2 || pathParts[0] !== trimmedUserId) {
    return { ok: false, error: "Invalid avatar upload destination." };
  }

  const bucket = client.storage.from(AVATAR_STORAGE_BUCKET);

  try {
    const { error: uploadError } = await bucket.upload(objectPath, file, {
      contentType: fileCheck.data.mimeType,
      upsert: false,
      cacheControl: "3600",
    });

    if (uploadError) {
      return {
        ok: false,
        error: formatAuthError(uploadError, "Unable to upload avatar image."),
      };
    }

    const { data: publicUrlData } = bucket.getPublicUrl(objectPath);
    const publicUrl =
      typeof publicUrlData?.publicUrl === "string" ? publicUrlData.publicUrl.trim() : "";

    if (!isValidHttpAvatarUrl(publicUrl) || isTemporarySignedStorageUrl(publicUrl)) {
      try {
        await bucket.remove([objectPath]);
      } catch {
        // Best-effort cleanup if URL validation fails.
      }
      return {
        ok: false,
        error: "Storage returned an invalid public avatar URL.",
      };
    }

    return {
      ok: true,
      data: {
        path: objectPath,
        publicUrl,
      },
    };
  } catch (err) {
    return { ok: false, error: formatAuthError(err, "Unable to upload avatar image.") };
  }
}

export async function updateOwnProfile(
  userId: string,
  input: UpdateOwnProfileInput,
  client: ProfileUpdateQueryClient | null = supabase,
): Promise<AuthActionResult<UserProfile>> {
  if (!client) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }
  const trimmedUserId = userId.trim();
  if (!trimmedUserId) {
    return { ok: false, error: "Sign in to update your profile." };
  }

  const validated = validateProfileUpdateInput(input);
  if (!validated.ok) {
    return { ok: false, error: validated.error };
  }

  // Strictly update only the columns permitted by migration 20261205000002.
  const payload: { full_name: string; avatar_url?: string | null } = {
    full_name: validated.data.fullName,
  };
  if (validated.data.avatarUrl !== undefined) {
    payload.avatar_url = validated.data.avatarUrl;
  }

  try {
    const { data, error } = await client
      .from("profiles")
      .update(payload)
      .eq("id", trimmedUserId)
      .select("id, email, full_name, avatar_url, created_at, updated_at")
      .single();

    if (error) {
      const code =
        typeof error === "object" && "code" in error
          ? String((error as { code?: unknown }).code ?? "")
          : "";
      if (code === "PGRST116") {
        return {
          ok: false,
          error: "Unable to locate your profile record. Refresh your session and try again.",
        };
      }
      return { ok: false, error: formatAuthError(error, "Unable to update your profile.") };
    }

    if (!data) {
      return { ok: false, error: "Unable to update your profile." };
    }

    return {
      ok: true,
      data: {
        id: data.id,
        email: data.email,
        fullName: data.full_name,
        avatarUrl: data.avatar_url ?? null,
        createdAt: data.created_at,
        updatedAt: data.updated_at,
      },
    };
  } catch (err) {
    return { ok: false, error: formatAuthError(err, "Unable to update your profile.") };
  }
}

export async function saveOwnProfileWithAvatar(
  userId: string,
  input: UpdateOwnProfileInput,
  client: ProfileStorageAndQueryClient | null = supabase,
): Promise<AuthActionResult<UserProfile>> {
  if (!client) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }
  const trimmedUserId = userId.trim();
  if (!trimmedUserId) {
    return { ok: false, error: "Sign in to update your profile." };
  }

  // Validate name (and optional URL if no device file is selected) before touching Storage.
  const preCheck = validateProfileUpdateInput({
    fullName: input.fullName,
    avatarUrl: input.avatarFile ? undefined : input.avatarUrl,
  });
  if (!preCheck.ok) {
    return { ok: false, error: preCheck.error };
  }

  let uploadedPath: string | null = null;
  let nextAvatarUrl = preCheck.data.avatarUrl;

  if (input.avatarFile) {
    const uploadResult = await uploadProfileAvatar(trimmedUserId, input.avatarFile, client);
    if (!uploadResult.ok) {
      return { ok: false, error: uploadResult.error };
    }
    uploadedPath = uploadResult.data.path;
    nextAvatarUrl = uploadResult.data.publicUrl;
  }

  const profileResult = await updateOwnProfile(
    trimmedUserId,
    {
      fullName: preCheck.data.fullName,
      avatarUrl: nextAvatarUrl,
    },
    client,
  );

  if (!profileResult.ok) {
    // Prevent orphaned files if upload succeeded but saving public.profiles failed.
    if (uploadedPath) {
      try {
        await client.storage.from(AVATAR_STORAGE_BUCKET).remove([uploadedPath]);
      } catch {
        // Ignore cleanup failures so the primary profile update error is surfaced.
      }
    }
    return profileResult;
  }

  // Clean up previous self-owned storage avatar only after the new profile record has saved.
  const previousPath = extractOwnAvatarStoragePath(input.previousAvatarUrl, trimmedUserId);
  if (
    previousPath &&
    previousPath !== uploadedPath &&
    nextAvatarUrl !== input.previousAvatarUrl
  ) {
    try {
      await client.storage.from(AVATAR_STORAGE_BUCKET).remove([previousPath]);
    } catch {
      // Ignore cleanup errors after successful profile persistence.
    }
  }

  return profileResult;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseUserWorkspaceMembershipsRpcPayload(
  raw: unknown,
): AuthActionResult<WorkspaceMembershipSummary[]> {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Unexpected response while loading workspace memberships." };
  }

  const memberships: WorkspaceMembershipSummary[] = [];
  for (const row of raw) {
    if (
      !isRecord(row) ||
      typeof row.membership_id !== "string" ||
      !row.membership_id.trim() ||
      typeof row.workspace_id !== "string" ||
      !row.workspace_id.trim() ||
      !isWorkspaceRole(row.role) ||
      !isCategoryScope(row.category_scope) ||
      !isMembershipStatus(row.status) ||
      typeof row.joined_at !== "string" ||
      !row.joined_at.trim() ||
      typeof row.business_name !== "string" ||
      typeof row.currency !== "string"
    ) {
      return { ok: false, error: "Workspace membership response returned an invalid record." };
    }

    const archivedAt = typeof row.archived_at === "string" ? row.archived_at : null;
    if (archivedAt || row.status !== "active") {
      continue;
    }

    const workspace: WorkspaceSummary = {
      id: row.workspace_id,
      slug: typeof row.slug === "string" ? row.slug : null,
      businessName: row.business_name,
      businessInfo: typeof row.business_info === "string" ? row.business_info : null,
      currency: row.currency,
      lowStockAlerts: typeof row.low_stock_alerts === "boolean" ? row.low_stock_alerts : null,
      weeklyDigest: typeof row.weekly_digest === "boolean" ? row.weekly_digest : null,
      archivedAt,
    };

    memberships.push({
      id: row.membership_id,
      workspaceId: row.workspace_id,
      role: row.role,
      categoryScope: row.category_scope,
      permissions: "permissions" in row ? (row.permissions ?? null) : null,
      status: row.status,
      joinedAt: row.joined_at,
      workspace,
    });
  }

  return { ok: true, data: memberships };
}

export async function fetchWorkspaceMemberships(
  _userId?: string,
): Promise<AuthActionResult<WorkspaceMembershipSummary[]>> {
  if (!supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }
  try {
    const { data, error } = await supabase.rpc("list_user_workspace_memberships");

    if (error) {
      return { ok: false, error: formatAuthError(error, "Unable to load workspace memberships.") };
    }

    return parseUserWorkspaceMembershipsRpcPayload(data);
  } catch (err) {
    return { ok: false, error: formatAuthError(err, "Unable to load workspace memberships.") };
  }
}
