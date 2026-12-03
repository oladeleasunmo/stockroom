import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { after, before } from "node:test";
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
let workspaces;
let hashRoute;

before(async () => {
  viteServer = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
  });
  workspaces = await viteServer.ssrLoadModule("/src/lib/workspaces.ts");
  hashRoute = await viteServer.ssrLoadModule("/src/hooks/useHashRoute.ts");
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

test("1 & 2. Token extraction supports ?accept_invite=TOKEN and #accept-invite=TOKEN and builds emailRedirectTo cleanly", () => {
  const token = "a1b2c3d4e5f6_7890-token";

  assert.equal(
    workspaces.extractInvitationTokenFromLocation({
      search: `?accept_invite=${token}`,
      hash: "",
    }),
    token,
  );

  assert.equal(
    workspaces.extractInvitationTokenFromLocation({
      search: "",
      hash: `#accept-invite=${token}`,
    }),
    token,
  );

  assert.equal(
    workspaces.extractInvitationTokenFromLocation({
      search: "?code=pkce-code-123&accept_invite=" + token,
      hash: "",
    }),
    token,
  );

  // Reject invalid / whitespace / script-like tokens
  assert.equal(
    workspaces.extractInvitationTokenFromLocation({
      search: "?accept_invite=<script>",
      hash: "",
    }),
    null,
  );

  // URL cleanup removes only the invite token while preserving PKCE ?code=
  assert.equal(
    workspaces.buildLocationWithoutInvitationToken({
      pathname: "/",
      search: `?code=pkce-code-123&accept_invite=${token}`,
      hash: "",
    }),
    "/?code=pkce-code-123",
  );

  assert.equal(
    workspaces.buildLocationWithoutInvitationToken({
      pathname: "/app",
      search: "",
      hash: `#accept-invite=${token}`,
    }),
    "/app",
  );

  // Signup redirect preserves token in ?accept_invite=
  assert.equal(
    workspaces.buildEmailConfirmationRedirectUrl(token, "https://stockroom.example", "/"),
    `https://stockroom.example/?accept_invite=${token}`,
  );
  assert.equal(
    workspaces.buildEmailConfirmationRedirectUrl(null, "https://stockroom.example", "/"),
    "https://stockroom.example/",
  );

  // Invite links created by WorkspaceMembersPanel use ?accept_invite=
  assert.equal(
    workspaces.buildInvitationAcceptanceUrl(token, "https://stockroom.example/", "/"),
    `https://stockroom.example/?accept_invite=${token}`,
  );
});

test("3 & 7. Storage persistence survives page refresh and email verification redirects, and cleans up on dismiss/success", () => {
  const storage = createMemoryStorage();
  const token = "inv_token_9876543210";

  assert.equal(workspaces.readPendingInvitationToken(storage), null);
  workspaces.persistPendingInvitationToken(token, storage);
  assert.equal(workspaces.readPendingInvitationToken(storage), token);

  // Non-browser fallback returns persisted token cleanly on refresh
  assert.equal(workspaces.capturePendingInvitationFromUrl(storage).token, token);

  workspaces.clearPendingInvitationToken(storage);
  assert.equal(workspaces.readPendingInvitationToken(storage), null);
});

test("4, 5, 6 & 3b. Error classification keeps token on email_mismatch/unconfirmed/transient and clears on terminal errors", () => {
  assert.equal(
    workspaces.classifyInvitationAcceptanceError(
      "Email mismatch: This invitation was sent to a@example.com but your account email is b@example.com.",
    ),
    "email_mismatch",
  );

  assert.equal(
    workspaces.classifyInvitationAcceptanceError(
      "Email verification is required before accepting a workspace invitation.",
    ),
    "unconfirmed_email",
  );

  // Expired, revoked, or already accepted invitations share the RPC terminal message
  assert.equal(
    workspaces.classifyInvitationAcceptanceError(
      "Invalid, expired, or already accepted invitation token.",
    ),
    "terminal",
  );

  assert.equal(
    workspaces.classifyInvitationAcceptanceError("You are already an active member of this workspace."),
    "terminal",
  );

  assert.equal(
    workspaces.classifyInvitationAcceptanceError("Network request failed"),
    "transient",
  );
});

test("5. useHashRoute protects #accept-invite=TOKEN hashes from being overwritten to #overview", () => {
  assert.equal(hashRoute.hasAuthCallbackHash("#accept-invite=abc123token"), true);
  assert.equal(hashRoute.hasAuthCallbackHash("#access_token=xyz&type=signup"), true);
  assert.equal(hashRoute.hasAuthCallbackHash("#overview"), false);
  assert.equal(hashRoute.hasAuthCallbackHash("#products"), false);
});

test("8 & 9 & 10. App.tsx, AuthPage, NoWorkspacePage, and WorkspaceHubPage implement onboarding gating, email confirmation check, Strict Mode dedupe, workspace selection, and local-demo isolation", () => {
  const appSrc = readRepoFile("src/app/App.tsx");
  const authPageSrc = readRepoFile("src/features/auth/AuthPage.tsx");
  const membersPanelSrc = readRepoFile("src/features/workspaces/WorkspaceMembersPanel.tsx");
  const noWorkspaceSrc = readRepoFile("src/features/auth/NoWorkspacePage.tsx");
  const hubPageSrc = readRepoFile("src/features/workspaces/WorkspaceHubPage.tsx");

  // Captures token at startup via useState lazy initializer before auth routing / hash routing
  assert.match(appSrc, /useState<string \| null>\(\s*\(\)\s*=>\s*capturePendingInvitationFromUrl\(\)\.token/);

  // Guards acceptance on authenticated + cloud mode + confirmed email
  assert.match(appSrc, /auth\.status !== "authenticated" \|\|\s*auth\.mode !== "cloud"/);
  assert.match(appSrc, /!auth\.user\.email_confirmed_at/);

  // Deduplicates in-flight and completed attempts across Strict Mode & rerenders
  assert.match(appSrc, /inFlightInvitationAcceptances/);
  assert.match(appSrc, /completedInviteAttemptKeyRef/);

  // Blocks NoWorkspacePage while acceptingInvitation or opening newly joined workspace
  const acceptingGateIdx = appSrc.indexOf("if (acceptingInvitation)");
  const noWorkspaceIdx = appSrc.indexOf("if (auth.memberships.length === 0)");
  assert.ok(acceptingGateIdx > 0 && noWorkspaceIdx > acceptingGateIdx);

  // Selects and opens the joined workspace ID returned from acceptWorkspaceInvitation
  assert.match(appSrc, /setPendingJoinedWorkspaceId\(result\.data\.workspaceId\)/);
  assert.match(appSrc, /workspaceSelection\.selectWorkspace\(pendingJoinedWorkspaceId\)/);
  assert.match(appSrc, /setOpenedWorkspaceId\(pendingJoinedWorkspaceId\)/);

  // Email mismatch does not clear pending token unless terminal
  assert.match(appSrc, /if \(kind === "terminal"\)\s*\{\s*clearPendingInvitationToken\(\)/);

  // Local demo stays independent (handled before cloud auth & invite acceptance)
  const localDemoIdx = appSrc.indexOf('auth.mode === "local-demo"');
  assert.ok(localDemoIdx > 0 && localDemoIdx < acceptingGateIdx);

  // AuthPage preserves token in emailRedirectTo
  assert.match(authPageSrc, /buildEmailConfirmationRedirectUrl\(pendingInviteToken\)/);

  // WorkspaceMembersPanel uses ?accept_invite= link builder
  assert.match(membersPanelSrc, /buildInvitationAcceptanceUrl/);

  // Error surfaces exist outside WorkspaceApp on both NoWorkspacePage and WorkspaceHubPage
  assert.match(noWorkspaceSrc, /invitationError\.kind === "email_mismatch"/);
  assert.match(noWorkspaceSrc, /Sign out & switch account/);
  assert.match(hubPageSrc, /invitationError\.kind === "email_mismatch"/);
  assert.match(hubPageSrc, /Sign out & switch account/);

  // Ensure token is never logged to console
  assert.doesNotMatch(appSrc, /console\.(log|info|debug|warn|error)\([^)]*pendingInviteToken/);
  assert.doesNotMatch(
    readRepoFile("src/lib/workspaces.ts"),
    /console\.(log|info|debug|warn|error)\(/,
  );
});
