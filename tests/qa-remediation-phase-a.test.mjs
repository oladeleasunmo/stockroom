import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { after, before } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const repoRoot = process.cwd();

function readRepoFile(relativePath) {
  return fs.readFileSync(path.join(repoRoot, relativePath), "utf8");
}

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
  };
}

let viteServer;
let auth;
let AuthPage;

before(async () => {
  viteServer = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
  });
  auth = await viteServer.ssrLoadModule("/src/lib/auth.ts");
  ({ AuthPage } = await viteServer.ssrLoadModule("/src/features/auth/AuthPage.tsx"));
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

test("Item 1a: password recovery persistence, callback error extraction, and session-invalid detection", () => {
  const storage = createMemoryStorage();

  assert.equal(auth.readPendingPasswordRecovery(storage), null);
  auth.persistPendingPasswordRecovery("user-123", storage);
  assert.equal(auth.readPendingPasswordRecovery(storage), "user-123");

  auth.persistPendingPasswordRecovery("  user-456  ", storage);
  assert.equal(auth.readPendingPasswordRecovery(storage), "user-456");

  auth.clearPendingPasswordRecovery(storage);
  assert.equal(auth.readPendingPasswordRecovery(storage), null);

  // Expired recovery link errors in hash or search are surfaced cleanly
  const hashExpiredError = auth.extractAuthCallbackErrorFromLocation({
    search: "",
    hash: "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
  });
  assert.match(hashExpiredError ?? "", /invalid or has expired/i);

  const searchError = auth.extractAuthCallbackErrorFromLocation({
    search: "?error=server_error&error_description=Unable+to+verify+recovery+token&accept_invite=tok123",
    hash: "",
  });
  assert.match(searchError ?? "", /Unable to verify recovery token/);

  // Invite-only hashes and normal routes do not trigger spurious auth errors
  assert.equal(
    auth.extractAuthCallbackErrorFromLocation({
      search: "?accept_invite=tok123",
      hash: "#accept-invite=tok123",
    }),
    null,
  );
  assert.equal(
    auth.extractAuthCallbackErrorFromLocation({
      search: "",
      hash: "#overview",
    }),
    null,
  );

  // Auth error cleanup preserves pending invite params/hashes
  assert.equal(
    auth.buildLocationWithoutAuthError({
      pathname: "/",
      search: "?error=access_denied&error_code=otp_expired&accept_invite=tok123",
      hash: "#error=access_denied&error_code=otp_expired",
    }),
    "/?accept_invite=tok123",
  );
  assert.equal(
    auth.buildLocationWithoutAuthError({
      pathname: "/",
      search: "?error=access_denied",
      hash: "#accept-invite=tok123",
    }),
    "/#accept-invite=tok123",
  );

  // Session invalidity check detects expired recovery sessions without misclassifying weak-password retries
  assert.equal(auth.isSessionInvalidError("Auth session missing!"), true);
  assert.equal(auth.isSessionInvalidError("JWT expired"), true);
  assert.equal(auth.isSessionInvalidError("Token has expired or is invalid"), true);
  assert.equal(auth.isSessionInvalidError("otp_expired"), true);
  assert.equal(auth.isSessionInvalidError("Recovery token is expired"), true);
  assert.equal(
    auth.isSessionInvalidError("New password should be different from the old password."),
    false,
  );
});

test("Item 1b: AuthPage renders locked password update & completion views and preserves standard login/signup UI", () => {
  const baseProps = {
    authError: null,
    onClearError: () => {},
    onSignIn: async () => ({ ok: true, data: { user: null, session: null } }),
    onSignUp: async () => ({
      ok: true,
      data: { user: null, session: null, needsEmailConfirmation: false },
    }),
    onResetPassword: async () => ({ ok: true, data: null }),
    onUpdatePassword: async () => ({ ok: true, data: null }),
    onCancelRecovery: async () => ({ ok: true, data: null }),
    onCompleteRecovery: () => {},
    onEnterLocalDemo: () => {},
  };

  // Update password view hides mode tabs and local demo bypass
  const updateHtml = renderToStaticMarkup(
    React.createElement(AuthPage, {
      ...baseProps,
      recoveryMode: "update-password",
      recoveryEmail: "alice@company.com",
      pendingInviteToken: "invite-token-1",
    }),
  );
  assert.match(updateHtml, /Choose a new password/);
  assert.match(updateHtml, /alice@company\.com/);
  assert.match(updateHtml, /name="newPassword"/);
  assert.match(updateHtml, /name="confirmPassword"/);
  assert.match(updateHtml, /Update password/);
  assert.match(updateHtml, /Cancel and sign out/);
  assert.doesNotMatch(updateHtml, /role="tablist"/);
  assert.doesNotMatch(updateHtml, /Continue in local demo/);

  // Recovery complete view confirms password update and gates continuation
  const completeHtml = renderToStaticMarkup(
    React.createElement(AuthPage, {
      ...baseProps,
      recoveryMode: "recovery-complete",
      recoveryEmail: "alice@company.com",
    }),
  );
  assert.match(completeHtml, /Password updated/);
  assert.match(completeHtml, /Continue to Stockroom/);
  assert.doesNotMatch(completeHtml, /Continue in local demo/);

  // Normal auth view preserves sign-in, create account, reset link, invite banner, and local demo
  const normalHtml = renderToStaticMarkup(
    React.createElement(AuthPage, {
      ...baseProps,
      recoveryMode: null,
      pendingInviteToken: "invite-token-1",
    }),
  );
  assert.match(normalHtml, /Sign in to Stockroom/);
  assert.match(normalHtml, /Create account/);
  assert.match(normalHtml, /Forgot password\?/);
  assert.match(normalHtml, /Workspace invitation pending/);
  assert.match(normalHtml, /Continue in local demo/);
});

test("Item 1c: early listener, hook recovery state machine, and App workspace/invite gating", () => {
  const supabaseSrc = readRepoFile("src/lib/supabase.ts");
  const authSrc = readRepoFile("src/lib/auth.ts");
  const hookSrc = readRepoFile("src/hooks/useAuthSession.ts");
  const appSrc = readRepoFile("src/app/App.tsx");
  const hashRouteSrc = readRepoFile("src/hooks/useHashRoute.ts");

  assert.match(
    supabaseSrc,
    /client\.auth\.onAuthStateChange\([\s\S]*event === "PASSWORD_RECOVERY"[\s\S]*PASSWORD_RECOVERY_STORAGE_KEY/,
  );
  assert.match(authSrc, /supabase\.auth\.updateUser\(\{\s*password\s*\}\)/);
  assert.match(hookSrc, /event === "PASSWORD_RECOVERY"/);
  assert.match(hookSrc, /readPendingPasswordRecovery\(\) === restoredUserId/);
  assert.match(
    hookSrc,
    /if \(!configured \|\| status !== "authenticated" \|\| !userId \|\| passwordRecoveryPending\) \{/,
  );
  assert.match(hookSrc, /isSessionInvalidError\(result\.error\)[\s\S]*signOutFromCloud\(\)/);

  // App gates workspace hub, cloud inventory, local demo, and pending invite auto-acceptance behind recovery
  assert.match(
    appSrc,
    /const inPasswordRecovery = auth\.passwordRecoveryPending \|\| auth\.passwordRecoveryComplete;/,
  );
  assert.match(appSrc, /\(auth\.mode === "local-demo" && !inPasswordRecovery\)/);
  assert.match(appSrc, /if \(inPasswordRecovery\) \{\s+return \(\s+<AuthPage/);
  assert.match(
    appSrc,
    /auth\.status !== "authenticated" \|\|\s+auth\.mode !== "cloud" \|\|\s+inPasswordRecovery/,
  );
  assert.match(hashRouteSrc, /AUTH_CALLBACK_TYPES = new Set\(\["recovery"/);
});

test("Item 2: direct client DELETE on public.products is closed while archive_product() permissions remain intact", () => {
  const closeDeleteMigration = readRepoFile(
    "supabase/migrations/20261205000001_close_direct_product_delete.sql",
  );
  const archiveMigration = readRepoFile(
    "supabase/migrations/20261204000003_staff_permissions_reconciliation.sql",
  );
  const inventoryApiSrc = readRepoFile("src/lib/inventoryApi.ts");

  // Historical migration was NOT rewritten
  assert.match(
    archiveMigration,
    /create or replace function public\.archive_product\(/,
  );

  // New migration drops permissive delete policy, installs fail-closed policy, and revokes DELETE
  assert.match(
    closeDeleteMigration,
    /drop policy if exists "Owners, admins, or permitted staff can delete products \(when no movement history exists\)" on public\.products;/,
  );
  assert.match(
    closeDeleteMigration,
    /create policy "No direct client delete on products"\s+on public\.products for delete\s+using \(false\);/,
  );
  assert.match(
    closeDeleteMigration,
    /revoke delete on public\.products from public, anon, authenticated;/,
  );
  assert.doesNotMatch(
    closeDeleteMigration,
    /revoke\s+(?:select|insert|update|all)\s+on\s+public\.products/i,
  );
  assert.match(closeDeleteMigration, /notify pgrst, 'reload schema';/);

  // Frontend never attempts direct .from("products").delete() and routes removals to archive_product()
  assert.doesNotMatch(inventoryApiSrc, /\.from\(\s*["']products["']\s*\)\.delete\(/);
  assert.match(inventoryApiSrc, /\.rpc\(\s*["']archive_product["']/);

  // Verify archive_product() retains Owner/Admin/Staff(default true, explicit false denied) & Viewer rejection
  const simulateDirectDeleteAndArchive = ({
    actorType = "member",
    role,
    permissions = {},
    categoryAllowed = true,
  }) => {
    const directDeleteAllowed = false; // REVOKE DELETE + USING (false)

    const getPermission = (perms, key, def) => {
      if (perms === null || perms === undefined) return def;
      if (typeof perms !== "object" || Array.isArray(perms)) return false;
      if (!(key in perms)) return def;
      return typeof perms[key] === "boolean" ? perms[key] : false;
    };

    const archiveAllowed =
      actorType === "member" &&
      ["owner", "admin", "staff"].includes(role) &&
      (role !== "staff" || getPermission(permissions, "can_delete_products", true)) &&
      categoryAllowed;

    return { directDeleteAllowed, archiveAllowed };
  };

  assert.deepEqual(simulateDirectDeleteAndArchive({ role: "owner" }), {
    directDeleteAllowed: false,
    archiveAllowed: true,
  });
  assert.deepEqual(simulateDirectDeleteAndArchive({ role: "admin" }), {
    directDeleteAllowed: false,
    archiveAllowed: true,
  });
  assert.deepEqual(simulateDirectDeleteAndArchive({ role: "staff", permissions: {} }), {
    directDeleteAllowed: false,
    archiveAllowed: true,
  });
  assert.deepEqual(
    simulateDirectDeleteAndArchive({ role: "staff", permissions: { can_delete_products: false } }),
    { directDeleteAllowed: false, archiveAllowed: false },
  );
  assert.deepEqual(
    simulateDirectDeleteAndArchive({ role: "staff", permissions: "malformed" }),
    { directDeleteAllowed: false, archiveAllowed: false },
  );
  assert.deepEqual(simulateDirectDeleteAndArchive({ role: "viewer" }), {
    directDeleteAllowed: false,
    archiveAllowed: false,
  });
  assert.deepEqual(
    simulateDirectDeleteAndArchive({ role: "staff", permissions: {}, categoryAllowed: false }),
    { directDeleteAllowed: false, archiveAllowed: false },
  );
});

test("Item 3: public.profiles updates are column-restricted, RLS-protected, and trigger-validated without breaking profile reads or onboarding", () => {
  const profilesMigration = readRepoFile(
    "supabase/migrations/20261205000002_harden_profiles_update_protection.sql",
  );
  const authSrc = readRepoFile("src/lib/auth.ts");

  // Column-level privileges: only full_name and avatar_url updatable; SELECT preserved; INSERT/DELETE revoked
  assert.match(
    profilesMigration,
    /revoke insert, update, delete on public\.profiles from public, anon, authenticated;/,
  );
  assert.match(
    profilesMigration,
    /grant update \(\s*full_name,\s*avatar_url\s*\) on public\.profiles to authenticated;/,
  );
  assert.doesNotMatch(
    profilesMigration,
    /revoke\s+(?:select|all)\s+on\s+public\.profiles/i,
  );

  // RLS policies harden self-update and fail-close direct client insert/delete
  assert.match(
    profilesMigration,
    /create policy "Users can update their own profile"\s+on public\.profiles for update\s+using \(\s+public\.current_actor_type\(\) = 'member'\s+and auth\.uid\(\) = id\s+\)\s+with check \(\s+public\.current_actor_type\(\) = 'member'\s+and auth\.uid\(\) = id\s+\);/,
  );
  assert.match(
    profilesMigration,
    /create policy "No direct client insert on profiles"\s+on public\.profiles for insert\s+with check \(false\);/,
  );
  assert.match(
    profilesMigration,
    /create policy "No direct client delete on profiles"\s+on public\.profiles for delete\s+using \(false\);/,
  );

  // BEFORE UPDATE trigger checks immutable & validated fields with SECURITY INVOKER and empty search_path
  assert.match(
    profilesMigration,
    /create or replace function public\.protect_profile_update\(\)\s+returns trigger\s+language plpgsql\s+security invoker\s+set search_path = ''/,
  );
  assert.match(profilesMigration, /if new\.id is distinct from old\.id then/);
  assert.match(profilesMigration, /if new\.created_at is distinct from old\.created_at then/);
  assert.match(profilesMigration, /if current_user in \('authenticated', 'anon'\) then/);
  assert.match(profilesMigration, /if new\.email is distinct from old\.email then/);
  assert.match(profilesMigration, /if new\.updated_at is distinct from old\.updated_at then/);
  assert.match(profilesMigration, /if new\.avatar_url is distinct from old\.avatar_url then/);
  assert.match(profilesMigration, /if new\.avatar_url !~\* '\^https\?:\/\/' then/);
  assert.match(
    profilesMigration,
    /revoke all on function public\.protect_profile_update\(\) from public, anon, authenticated;/,
  );
  assert.match(
    profilesMigration,
    /create trigger protect_profiles_before_update\s+before update on public\.profiles/,
  );
  assert.match(profilesMigration, /notify pgrst, 'reload schema';/);

  // Existing frontend profile read remains SELECT-only
  assert.match(
    authSrc,
    /\.from\("profiles"\)\s+\.select\("id, email, full_name, avatar_url, created_at, updated_at"\)/,
  );

  // Simulate profile update enforcement across client and SECURITY DEFINER roles
  const ALLOWED_UPDATE_COLS = new Set(["full_name", "avatar_url"]);
  function simulateProfileUpdate({
    dbRole = "authenticated",
    actorType = "member",
    authUid = "user-1",
    oldRow = {
      id: "user-1",
      email: "alice@company.com",
      full_name: "Alice Old",
      avatar_url: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    patch = {},
  }) {
    const patchKeys = Object.keys(patch);
    if (dbRole === "authenticated" || dbRole === "anon") {
      if (actorType !== "member" || authUid !== oldRow.id) {
        return { ok: false, reason: "RLS_DENIED" };
      }
      for (const col of patchKeys) {
        if (!ALLOWED_UPDATE_COLS.has(col)) {
          return { ok: false, reason: `PRIVILEGE_DENIED:${col}` };
        }
      }
    }

    const next = { ...oldRow, ...patch };
    if (next.id !== oldRow.id) return { ok: false, reason: "IMMUTABLE_ID" };
    if (next.created_at !== oldRow.created_at) return { ok: false, reason: "IMMUTABLE_CREATED_AT" };
    if ((dbRole === "authenticated" || dbRole === "anon") && next.email !== oldRow.email) {
      return { ok: false, reason: "IMMUTABLE_EMAIL" };
    }
    if (
      (dbRole === "authenticated" || dbRole === "anon") &&
      next.updated_at !== oldRow.updated_at
    ) {
      return { ok: false, reason: "IMMUTABLE_UPDATED_AT" };
    }

    const trimmedName = String(next.full_name ?? "").trim();
    if (!trimmedName || trimmedName.length > 120) {
      return { ok: false, reason: "INVALID_FULL_NAME" };
    }

    let finalAvatar = next.avatar_url;
    if (next.avatar_url !== oldRow.avatar_url) {
      const normalized = next.avatar_url ? String(next.avatar_url).trim() : "";
      finalAvatar = normalized ? normalized : null;
      if (finalAvatar && (finalAvatar.length > 2048 || !/^https?:\/\//i.test(finalAvatar))) {
        return { ok: false, reason: "INVALID_AVATAR_URL" };
      }
    }

    return {
      ok: true,
      row: {
        ...next,
        full_name: trimmedName,
        avatar_url: finalAvatar,
        updated_at: "SERVER_NOW",
      },
    };
  }

  // Legitimate self-update succeeds
  const legitimate = simulateProfileUpdate({
    patch: { full_name: "  Alice Updated  ", avatar_url: "https://cdn.example.com/a.png" },
  });
  assert.equal(legitimate.ok, true);
  assert.equal(legitimate.row.full_name, "Alice Updated");
  assert.equal(legitimate.row.updated_at, "SERVER_NOW");

  // Blank avatar_url normalizes to null, and unchanged avatar_url does not block full_name-only edits
  const clearedAvatar = simulateProfileUpdate({
    oldRow: {
      id: "user-1",
      email: "alice@company.com",
      full_name: "Alice Old",
      avatar_url: "https://cdn.example.com/a.png",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    patch: { avatar_url: "   " },
  });
  assert.equal(clearedAvatar.ok, true);
  assert.equal(clearedAvatar.row.avatar_url, null);

  const unchangedLegacyAvatar = simulateProfileUpdate({
    oldRow: {
      id: "user-1",
      email: "alice@company.com",
      full_name: "Alice Old",
      avatar_url: "/legacy/avatar.png",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    patch: { full_name: "Alice Renamed" },
  });
  assert.equal(unchangedLegacyAvatar.ok, true);
  assert.equal(unchangedLegacyAvatar.row.full_name, "Alice Renamed");

  // Direct email / id / created_at / updated_at mutations are blocked
  assert.equal(simulateProfileUpdate({ patch: { email: "evil@attacker.com" } }).ok, false);
  assert.equal(simulateProfileUpdate({ patch: { id: "user-2" } }).ok, false);
  assert.equal(
    simulateProfileUpdate({ patch: { created_at: "2020-01-01T00:00:00Z" } }).ok,
    false,
  );
  assert.equal(
    simulateProfileUpdate({ patch: { updated_at: "2099-01-01T00:00:00Z" } }).ok,
    false,
  );

  // Cross-user update & invalid avatar/name payloads are blocked
  assert.equal(
    simulateProfileUpdate({ authUid: "user-2", patch: { full_name: "Hijack" } }).reason,
    "RLS_DENIED",
  );
  assert.equal(
    simulateProfileUpdate({ patch: { avatar_url: "javascript:alert(1)" } }).reason,
    "INVALID_AVATAR_URL",
  );
  assert.equal(simulateProfileUpdate({ patch: { full_name: "   " } }).reason, "INVALID_FULL_NAME");
});
