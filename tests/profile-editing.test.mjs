import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { after, before } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const ROOT = process.cwd();
let viteServer;
let auth;
let workspaces;
let avatarModule;
let appShellModule;
let settingsModule;
let hubModule;
let noWorkspaceModule;

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

const SAMPLE_DATA = {
  categories: [{ id: "cat-1", name: "Electronics", description: "Devices" }],
  products: [
    {
      id: "prod-1",
      name: "USB-C Dock",
      sku: "ELEC-001",
      categoryId: "cat-1",
      description: "Hub",
      unitCost: 40,
      sellingPrice: 75,
      quantity: 12,
      reorderLevel: 5,
      createdAt: "2026-12-01T10:00:00Z",
      updatedAt: "2026-12-02T10:00:00Z",
    },
  ],
  movements: [],
  settings: {
    businessName: "Northside Stock",
    businessInfo: "Warehouse A",
    currency: "GBP",
    userName: "Alex Morgan",
    userEmail: "alex@example.com",
    lowStockAlerts: true,
    weeklyDigest: false,
  },
};

function createFakeProfilesClient({
  responseData = null,
  responseError = null,
  captured = { payloads: [], eqCalls: [], selects: [] },
} = {}) {
  return {
    captured,
    client: {
      from(table) {
        assert.equal(table, "profiles");
        return {
          update(payload) {
            captured.payloads.push(payload);
            return {
              eq(col, val) {
                captured.eqCalls.push([col, val]);
                return {
                  select(cols) {
                    captured.selects.push(cols);
                    return {
                      async single() {
                        return { data: responseData, error: responseError };
                      },
                    };
                  },
                };
              },
            };
          },
        };
      },
    },
  };
}

before(async () => {
  viteServer = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
  });
  auth = await viteServer.ssrLoadModule("/src/lib/auth.ts");
  workspaces = await viteServer.ssrLoadModule("/src/lib/workspaces.ts");
  avatarModule = await viteServer.ssrLoadModule("/src/components/ui/UserAvatar.tsx");
  appShellModule = await viteServer.ssrLoadModule("/src/components/layout/AppShell.tsx");
  settingsModule = await viteServer.ssrLoadModule("/src/features/settings/SettingsPage.tsx");
  hubModule = await viteServer.ssrLoadModule("/src/features/workspaces/WorkspaceHubPage.tsx");
  noWorkspaceModule = await viteServer.ssrLoadModule("/src/features/auth/NoWorkspacePage.tsx");
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

test("1. validateProfileUpdateInput validates full_name and http(s) avatar_url matching DB rules", () => {
  const validWithAvatar = auth.validateProfileUpdateInput({
    fullName: "  Alex Morgan  ",
    avatarUrl: "  https://cdn.example.com/avatar.png  ",
  });
  assert.equal(validWithAvatar.ok, true);
  assert.deepEqual(validWithAvatar.data, {
    fullName: "Alex Morgan",
    avatarUrl: "https://cdn.example.com/avatar.png",
  });

  const validNameOnly = auth.validateProfileUpdateInput({
    fullName: "Jordan Lee",
  });
  assert.equal(validNameOnly.ok, true);
  assert.equal(validNameOnly.data.fullName, "Jordan Lee");
  assert.equal(validNameOnly.data.avatarUrl, undefined);

  const clearedAvatar = auth.validateProfileUpdateInput({
    fullName: "Jordan Lee",
    avatarUrl: "   ",
  });
  assert.equal(clearedAvatar.ok, true);
  assert.equal(clearedAvatar.data.avatarUrl, null);

  const emptyName = auth.validateProfileUpdateInput({
    fullName: "   ",
    avatarUrl: "https://cdn.example.com/avatar.png",
  });
  assert.equal(emptyName.ok, false);
  assert.match(emptyName.error, /full name/i);

  const longName = auth.validateProfileUpdateInput({
    fullName: "A".repeat(121),
  });
  assert.equal(longName.ok, false);
  assert.match(longName.error, /120/);

  for (const badUrl of [
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
    "/relative/avatar.png",
    "ftp://files.example.com/avatar.png",
    "https://",
  ]) {
    const res = auth.validateProfileUpdateInput({
      fullName: "Alex Morgan",
      avatarUrl: badUrl,
    });
    assert.equal(res.ok, false, `Expected rejection for ${badUrl}`);
  }

  const tooLongUrl = auth.validateProfileUpdateInput({
    fullName: "Alex Morgan",
    avatarUrl: `https://cdn.example.com/${"a".repeat(2040)}.png`,
  });
  assert.equal(tooLongUrl.ok, false);
  assert.match(tooLongUrl.error, /2048/);
});

test("2. updateOwnProfile strictly sends allowed columns (full_name, avatar_url) and handles DB/session errors", async () => {
  const updatedRow = {
    id: "user-123",
    email: "alex@example.com",
    full_name: "Alex Updated",
    avatar_url: "https://cdn.example.com/new.png",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-12-03T12:00:00Z",
  };

  const { client, captured } = createFakeProfilesClient({ responseData: updatedRow });
  const success = await auth.updateOwnProfile(
    "user-123",
    {
      fullName: "  Alex Updated ",
      avatarUrl: "https://cdn.example.com/new.png",
    },
    client,
  );

  assert.equal(success.ok, true);
  assert.deepEqual(success.data, {
    id: "user-123",
    email: "alex@example.com",
    fullName: "Alex Updated",
    avatarUrl: "https://cdn.example.com/new.png",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-12-03T12:00:00Z",
  });
  assert.deepEqual(captured.payloads[0], {
    full_name: "Alex Updated",
    avatar_url: "https://cdn.example.com/new.png",
  });
  for (const forbidden of ["id", "email", "created_at", "updated_at"]) {
    assert.equal(Object.hasOwn(captured.payloads[0], forbidden), false);
  }
  assert.deepEqual(captured.eqCalls[0], ["id", "user-123"]);
  assert.equal(captured.selects[0], "id, email, full_name, avatar_url, created_at, updated_at");

  // Removing avatar sends null without modifying immutable columns
  const clearMock = createFakeProfilesClient({
    responseData: { ...updatedRow, avatar_url: null },
  });
  const cleared = await auth.updateOwnProfile(
    "user-123",
    { fullName: "Alex Updated", avatarUrl: "" },
    clearMock.client,
  );
  assert.equal(cleared.ok, true);
  assert.equal(cleared.data.avatarUrl, null);
  assert.deepEqual(clearMock.captured.payloads[0], {
    full_name: "Alex Updated",
    avatar_url: null,
  });

  // Name-only edit omits avatar_url from payload
  const nameOnlyMock = createFakeProfilesClient({
    responseData: { ...updatedRow, full_name: "Alex Renamed" },
  });
  await auth.updateOwnProfile("user-123", { fullName: "Alex Renamed" }, nameOnlyMock.client);
  assert.deepEqual(nameOnlyMock.captured.payloads[0], { full_name: "Alex Renamed" });

  // DB error and missing profile row return clean failure objects
  const rlsFailMock = createFakeProfilesClient({
    responseError: { message: "permission denied for table profiles" },
  });
  const rlsFail = await auth.updateOwnProfile("user-123", { fullName: "Alex" }, rlsFailMock.client);
  assert.equal(rlsFail.ok, false);
  assert.match(rlsFail.error, /permission denied/i);

  const missingRowMock = createFakeProfilesClient({
    responseError: { code: "PGRST116", message: "The result contains 0 rows" },
  });
  const missingRow = await auth.updateOwnProfile(
    "user-123",
    { fullName: "Alex" },
    missingRowMock.client,
  );
  assert.equal(missingRow.ok, false);
  assert.match(missingRow.error, /unable to locate your profile/i);

  const unconfigured = await auth.updateOwnProfile("user-123", { fullName: "Alex" }, null);
  assert.equal(unconfigured.ok, false);
});

test("3. resolveProfileDisplayName and resolveProfileAvatarUrl preserve removed avatars and sync updated profile state", () => {
  const userWithMeta = {
    user_metadata: {
      full_name: "Meta Name",
      avatar_url: "https://cdn.example.com/meta.png",
    },
  };

  // Before DB profile loads, metadata provides initial fallback
  assert.equal(auth.resolveProfileDisplayName(null, userWithMeta), "Meta Name");
  assert.equal(
    auth.resolveProfileAvatarUrl(null, false, userWithMeta),
    "https://cdn.example.com/meta.png",
  );

  // Once DB profile loads with avatarUrl: null (removed), stale metadata avatar must NOT return
  assert.equal(
    auth.resolveProfileAvatarUrl({ avatarUrl: null }, true, userWithMeta),
    null,
  );

  // Updated profile fullName and avatarUrl override metadata cleanly
  assert.equal(
    auth.resolveProfileDisplayName({ fullName: "DB Display Name" }, userWithMeta),
    "DB Display Name",
  );
  assert.equal(
    auth.resolveProfileAvatarUrl({ avatarUrl: "https://cdn.example.com/custom.png" }, true, userWithMeta),
    "https://cdn.example.com/custom.png",
  );

  // Unsafe avatar URLs are suppressed in UI resolution
  assert.equal(
    auth.resolveProfileAvatarUrl({ avatarUrl: "javascript:alert(1)" }, true, userWithMeta),
    null,
  );
});

test("4. UserAvatar and AppShell render avatar image when present and initials fallback when absent", () => {
  const withImgHtml = renderToStaticMarkup(
    React.createElement(avatarModule.UserAvatar, {
      name: "Alex Morgan",
      avatarUrl: "https://cdn.example.com/alex.png",
      className: "account-menu-avatar",
    }),
  );
  assert.match(withImgHtml, /<img[^>]+src="https:\/\/cdn\.example\.com\/alex\.png"/);
  assert.doesNotMatch(withImgHtml, />AM</);

  const initialsHtml = renderToStaticMarkup(
    React.createElement(avatarModule.UserAvatar, {
      name: "Alex Morgan",
      avatarUrl: null,
      className: "account-menu-avatar",
    }),
  );
  assert.doesNotMatch(initialsHtml, /<img/);
  assert.match(initialsHtml, />AM</);

  const badSchemeHtml = renderToStaticMarkup(
    React.createElement(avatarModule.UserAvatar, {
      name: "Alex Morgan",
      avatarUrl: "javascript:alert(1)",
      className: "account-menu-avatar",
    }),
  );
  assert.doesNotMatch(badSchemeHtml, /<img/);
  assert.match(badSchemeHtml, />AM</);

  const shellWithAvatarHtml = renderToStaticMarkup(
    React.createElement(
      appShellModule.AppShell,
      {
        data: SAMPLE_DATA,
        page: "overview",
        setPage: () => {},
        theme: "light",
        onToggleTheme: () => {},
        isLocalDemo: false,
        cloudAccount: {
          name: "Alex Morgan",
          email: "alex@example.com",
          avatarUrl: "https://cdn.example.com/alex.png",
          onEditProfile: () => {},
          onReturnToCloud: () => {},
          onSignOut: async () => ({ ok: true, data: null }),
        },
      },
      React.createElement("div", null, "content"),
    ),
  );
  assert.match(shellWithAvatarHtml, /<img[^>]+src="https:\/\/cdn\.example\.com\/alex\.png"/);
});

test("5. SettingsPage, WorkspaceHubPage, and NoWorkspacePage expose Edit profile across roles without breaking visibility rules", () => {
  const updateProfileStub = async () => ({
    ok: true,
    data: {
      id: "u-1",
      email: "alex@example.com",
      fullName: "Alex Updated",
      avatarUrl: "https://cdn.example.com/alex.png",
      createdAt: "",
      updatedAt: "",
    },
  });

  // Viewer/Staff SettingsPage renders Edit profile button + avatar and omits workspace admin settings & disabled inputs
  const viewerSettingsHtml = renderToStaticMarkup(
    React.createElement(settingsModule.SettingsPage, {
      data: SAMPLE_DATA,
      onSave: async () => true,
      onImportData: () => {},
      onResetWorkspace: () => {},
      notify: () => {},
      isCloudMode: true,
      canViewWorkspaceSettings: false,
      canEditWorkspaceSettings: false,
      profile: {
        id: "u-1",
        email: "alex@example.com",
        fullName: "Viewer User",
        avatarUrl: "https://cdn.example.com/viewer.png",
        createdAt: "",
        updatedAt: "",
      },
      onUpdateProfile: updateProfileStub,
      onOpenWorkspaceHub: () => {},
      onSignOut: async () => ({ ok: true, data: null }),
    }),
  );
  assert.match(viewerSettingsHtml, /User profile/);
  assert.match(viewerSettingsHtml, /Edit profile/);
  assert.match(viewerSettingsHtml, /Viewer User/);
  assert.match(viewerSettingsHtml, /https:\/\/cdn\.example\.com\/viewer\.png/);
  assert.doesNotMatch(viewerSettingsHtml, /Business details/);
  assert.doesNotMatch(viewerSettingsHtml, /<input/);
  assert.doesNotMatch(viewerSettingsHtml, /disabled=""/);

  // Owner SettingsPage renders independent User profile card alongside Business details & Save settings
  const ownerSettingsHtml = renderToStaticMarkup(
    React.createElement(settingsModule.SettingsPage, {
      data: SAMPLE_DATA,
      onSave: async () => true,
      onImportData: () => {},
      onResetWorkspace: () => {},
      notify: () => {},
      isCloudMode: true,
      canViewWorkspaceSettings: true,
      canEditWorkspaceSettings: true,
      profile: {
        id: "u-1",
        email: "alex@example.com",
        fullName: "Owner User",
        avatarUrl: null,
        createdAt: "",
        updatedAt: "",
      },
      onUpdateProfile: updateProfileStub,
    }),
  );
  assert.match(ownerSettingsHtml, /User profile/);
  assert.match(ownerSettingsHtml, /Edit profile/);
  assert.match(ownerSettingsHtml, /Owner User/);
  assert.match(ownerSettingsHtml, /Business details/);
  assert.match(ownerSettingsHtml, /Save settings/);

  // WorkspaceHubPage renders avatar and Edit profile trigger
  const hubHtml = renderToStaticMarkup(
    React.createElement(hubModule.WorkspaceHubPage, {
      user: { id: "u-1", email: "alex@example.com", user_metadata: {} },
      profile: {
        id: "u-1",
        email: "alex@example.com",
        fullName: "Hub User",
        avatarUrl: "https://cdn.example.com/hub.png",
        createdAt: "",
        updatedAt: "",
      },
      profileLoaded: true,
      memberships: [],
      activeMembership: null,
      capabilities: workspaces.getWorkspaceUiCapabilities("cloud", null),
      error: null,
      refreshing: false,
      creatingWorkspace: false,
      createError: null,
      onClearCreateError: () => {},
      onSelectWorkspace: () => {},
      onCreateWorkspace: async () => ({ ok: false, error: "noop" }),
      onRefresh: async () => {},
      onSignOut: async () => ({ ok: true, data: null }),
      onEnterLocalDemo: () => {},
      onUpdateProfile: updateProfileStub,
    }),
  );
  assert.match(hubHtml, /https:\/\/cdn\.example\.com\/hub\.png/);
  assert.match(hubHtml, /aria-label="Edit profile"/);

  // NoWorkspacePage renders avatar and Edit profile button
  const noWsHtml = renderToStaticMarkup(
    React.createElement(noWorkspaceModule.NoWorkspacePage, {
      user: { id: "u-1", email: "alex@example.com", user_metadata: {} },
      profile: {
        id: "u-1",
        email: "alex@example.com",
        fullName: "New User",
        avatarUrl: null,
        createdAt: "",
        updatedAt: "",
      },
      profileLoaded: true,
      error: null,
      refreshing: false,
      onRefresh: async () => {},
      onSignOut: async () => ({ ok: true, data: null }),
      onEnterLocalDemo: () => {},
      onUpdateProfile: updateProfileStub,
    }),
  );
  assert.match(noWsHtml, /New User/);
  assert.match(noWsHtml, />NU</);
  assert.match(noWsHtml, /Edit profile/);
});

test("6. Storage migration and source strictly enforce the 'avatars' bucket, own-folder policies, and column grants", () => {
  const migrationSql = readRepoFile(
    "supabase/migrations/20261206000001_setup_profile_avatar_storage.sql",
  );
  assert.match(migrationSql, /insert into storage\.buckets/i);
  assert.match(migrationSql, /'avatars'/);
  assert.match(migrationSql, /2097152/);
  assert.match(migrationSql, /array\['image\/jpeg',\s*'image\/png',\s*'image\/webp'\]/);
  assert.match(migrationSql, /on conflict \(id\) do update/i);
  assert.match(migrationSql, /on storage\.objects for select/i);
  assert.match(migrationSql, /on storage\.objects for insert/i);
  assert.match(migrationSql, /on storage\.objects for update/i);
  assert.match(migrationSql, /on storage\.objects for delete/i);
  assert.match(migrationSql, /array_length\(storage\.foldername\(name\), 1\) = 1/);
  assert.match(migrationSql, /\(storage\.foldername\(name\)\)\[1\] = auth\.uid\(\)::text/);
  assert.match(migrationSql, /public\.current_actor_type\(\) = 'member'/);
  assert.doesNotMatch(migrationSql, /alter table public\./i);

  const authSrc = readRepoFile("src/lib/auth.ts");
  assert.match(authSrc, /\.storage\.from\(AVATAR_STORAGE_BUCKET\)/);
  assert.doesNotMatch(authSrc, /createSignedUrl/);
  assert.doesNotMatch(authSrc, /service_role/i);

  for (const file of [
    "src/hooks/useAuthSession.ts",
    "src/features/settings/UserProfileCard.tsx",
    "src/features/settings/SettingsPage.tsx",
    "src/app/App.tsx",
  ]) {
    const content = readRepoFile(file);
    assert.doesNotMatch(
      content,
      /\.storage\.from\(/,
      `${file} should delegate Storage uploads through src/lib/auth.ts`,
    );
    assert.doesNotMatch(content, /service_role/i);
  }

  const useAuthSrc = readRepoFile("src/hooks/useAuthSession.ts");
  assert.match(useAuthSrc, /saveOwnProfileWithAvatar\(userId,/);
  assert.match(useAuthSrc, /setProfile\(result\.data\)/);
});

test("7. validateAvatarFile and buildAvatarStoragePath enforce MIME, size, uniqueness, and folder confinement", () => {
  for (const [mime, ext] of [
    ["image/jpeg", "jpg"],
    ["image/png", "png"],
    ["image/webp", "webp"],
  ]) {
    const ok = auth.validateAvatarFile({ name: `photo.${ext}`, type: mime, size: 1024 });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.data, { mimeType: mime, extension: ext });
  }

  const atExactLimit = auth.validateAvatarFile({
    name: "exact.png",
    type: "image/png",
    size: auth.AVATAR_MAX_FILE_SIZE_BYTES,
  });
  assert.equal(atExactLimit.ok, true);

  const oversized = auth.validateAvatarFile({
    name: "huge.png",
    type: "image/png",
    size: auth.AVATAR_MAX_FILE_SIZE_BYTES + 1,
  });
  assert.equal(oversized.ok, false);
  assert.match(oversized.error, /2 MiB/i);

  const emptyFile = auth.validateAvatarFile({
    name: "empty.png",
    type: "image/png",
    size: 0,
  });
  assert.equal(emptyFile.ok, false);

  for (const badType of ["image/gif", "image/svg+xml", "application/pdf", "text/plain", ""]) {
    const res = auth.validateAvatarFile({ name: "bad", type: badType, size: 500 });
    assert.equal(res.ok, false, `Expected rejection for MIME ${badType}`);
    assert.match(res.error, /JPEG, PNG, or WebP/i);
  }

  const pathA = auth.buildAvatarStoragePath("user-123", "image/png");
  const pathB = auth.buildAvatarStoragePath("user-123", "image/png");
  assert.match(pathA, /^user-123\/avatar-[a-z0-9]+-[a-zA-Z0-9_-]+\.png$/);
  assert.notEqual(pathA, pathB);

  for (const unsafeUserId of ["", "user/123", "user\\123", "../other", "user..id"]) {
    assert.throws(() => auth.buildAvatarStoragePath(unsafeUserId, "image/png"));
  }
});

test("8. Temporary signed URLs are rejected and extractOwnAvatarStoragePath only matches self-owned objects", () => {
  const signedUrl =
    "https://demo-project.supabase.co/storage/v1/object/sign/avatars/user-123/avatar.png?token=abc123";
  assert.equal(auth.isTemporarySignedStorageUrl(signedUrl), true);
  assert.equal(auth.isValidHttpAvatarUrl(signedUrl), false);

  const signedValidation = auth.validateProfileUpdateInput({
    fullName: "Alex Morgan",
    avatarUrl: signedUrl,
  });
  assert.equal(signedValidation.ok, false);
  assert.match(signedValidation.error, /signed/i);

  const ownPublicUrl =
    "https://demo-project.supabase.co/storage/v1/object/public/avatars/user-123/avatar-abc.webp";
  assert.equal(
    auth.extractOwnAvatarStoragePath(ownPublicUrl, "user-123"),
    "user-123/avatar-abc.webp",
  );

  // Never treat another user's folder, nested path, external CDN, or wrong bucket as self-owned
  assert.equal(auth.extractOwnAvatarStoragePath(ownPublicUrl, "other-user"), null);
  assert.equal(
    auth.extractOwnAvatarStoragePath(
      "https://demo-project.supabase.co/storage/v1/object/public/avatars/user-123/sub/avatar.webp",
      "user-123",
    ),
    null,
  );
  assert.equal(
    auth.extractOwnAvatarStoragePath(
      "https://demo-project.supabase.co/storage/v1/object/public/other-bucket/user-123/avatar.webp",
      "user-123",
    ),
    null,
  );
  assert.equal(
    auth.extractOwnAvatarStoragePath("https://cdn.example.com/avatars/user-123/pic.png", "user-123"),
    null,
  );
});

function createMockProfileAndStorageClient({
  uploadError = null,
  signedPublicUrl = null,
  profileUpdateError = null,
} = {}) {
  const storageUploads = [];
  const storageRemoves = [];
  const profileUpdates = [];

  const client = {
    storage: {
      from(bucketId) {
        assert.equal(bucketId, "avatars");
        return {
          async upload(objectPath, fileBody, options) {
            storageUploads.push({ objectPath, fileBody, options });
            if (uploadError) {
              return { data: null, error: uploadError };
            }
            return { data: { path: objectPath }, error: null };
          },
          getPublicUrl(objectPath) {
            return {
              data: {
                publicUrl:
                  signedPublicUrl ??
                  `https://demo-project.supabase.co/storage/v1/object/public/avatars/${objectPath}`,
              },
            };
          },
          async remove(paths) {
            storageRemoves.push(paths);
            return { data: [], error: null };
          },
        };
      },
    },
    from(table) {
      assert.equal(table, "profiles");
      return {
        update(payload) {
          profileUpdates.push(payload);
          return {
            eq(col, val) {
              assert.equal(col, "id");
              return {
                select() {
                  return {
                    async single() {
                      if (profileUpdateError) {
                        return { data: null, error: profileUpdateError };
                      }
                      return {
                        data: {
                          id: val,
                          email: "alex@example.com",
                          full_name: payload.full_name,
                          avatar_url:
                            payload.avatar_url === undefined
                              ? "https://cdn.example.com/existing.png"
                              : payload.avatar_url,
                          created_at: "2026-01-01T00:00:00Z",
                          updated_at: "2026-12-03T12:00:00Z",
                        },
                        error: null,
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };

  return { client, storageUploads, storageRemoves, profileUpdates };
}

test("9. saveOwnProfileWithAvatar handles upload, replace cleanup, removal cleanup, and atomic rollbacks", async () => {
  const pngFile = new File([new Uint8Array([137, 80, 78, 71])], "avatar.png", {
    type: "image/png",
  });

  // A. Upload new avatar and replace an existing self-owned storage avatar
  const previousSelfUrl =
    "https://demo-project.supabase.co/storage/v1/object/public/avatars/user-123/old-avatar.jpg";
  const replaceMock = createMockProfileAndStorageClient();
  const replaceResult = await auth.saveOwnProfileWithAvatar(
    "user-123",
    {
      fullName: "Alex Morgan",
      avatarFile: pngFile,
      previousAvatarUrl: previousSelfUrl,
    },
    replaceMock.client,
  );
  assert.equal(replaceResult.ok, true);
  assert.equal(replaceMock.storageUploads.length, 1);
  const uploadedPath = replaceMock.storageUploads[0].objectPath;
  assert.match(uploadedPath, /^user-123\/avatar-.*\.png$/);
  assert.equal(replaceMock.storageUploads[0].options.upsert, false);
  assert.equal(replaceMock.storageUploads[0].options.contentType, "image/png");
  assert.deepEqual(replaceMock.profileUpdates[0], {
    full_name: "Alex Morgan",
    avatar_url: `https://demo-project.supabase.co/storage/v1/object/public/avatars/${uploadedPath}`,
  });
  assert.deepEqual(replaceMock.storageRemoves, [["user-123/old-avatar.jpg"]]);

  // B. Remove existing self-owned storage avatar cleanly without deleting another user's files
  const removeMock = createMockProfileAndStorageClient();
  const removeResult = await auth.saveOwnProfileWithAvatar(
    "user-123",
    {
      fullName: "Alex Morgan",
      avatarUrl: "",
      previousAvatarUrl: previousSelfUrl,
    },
    removeMock.client,
  );
  assert.equal(removeResult.ok, true);
  assert.equal(removeResult.data.avatarUrl, null);
  assert.deepEqual(removeMock.profileUpdates[0], {
    full_name: "Alex Morgan",
    avatar_url: null,
  });
  assert.deepEqual(removeMock.storageRemoves, [["user-123/old-avatar.jpg"]]);

  // C. Upload succeeds but profile DB update fails -> rolls back newly uploaded Storage object, preserves old avatar
  const dbFailMock = createMockProfileAndStorageClient({
    profileUpdateError: { message: "permission denied for table profiles" },
  });
  const dbFailResult = await auth.saveOwnProfileWithAvatar(
    "user-123",
    {
      fullName: "Alex Morgan",
      avatarFile: pngFile,
      previousAvatarUrl: previousSelfUrl,
    },
    dbFailMock.client,
  );
  assert.equal(dbFailResult.ok, false);
  assert.match(dbFailResult.error, /permission denied/i);
  assert.equal(dbFailMock.storageUploads.length, 1);
  assert.deepEqual(dbFailMock.storageRemoves, [[dbFailMock.storageUploads[0].objectPath]]);

  // D. Storage upload fails (e.g., folder policy rejection) -> does not update profile or delete old avatar
  const uploadFailMock = createMockProfileAndStorageClient({
    uploadError: { message: "new row violates row-level security policy" },
  });
  const uploadFailResult = await auth.saveOwnProfileWithAvatar(
    "user-123",
    {
      fullName: "Alex Morgan",
      avatarFile: pngFile,
      previousAvatarUrl: previousSelfUrl,
    },
    uploadFailMock.client,
  );
  assert.equal(uploadFailResult.ok, false);
  assert.match(uploadFailResult.error, /row-level security/i);
  assert.equal(uploadFailMock.profileUpdates.length, 0);
  assert.equal(uploadFailMock.storageRemoves.length, 0);

  // E. Signed URL returned unexpectedly from getPublicUrl -> rejected and rolled back before DB write
  const signedReturnMock = createMockProfileAndStorageClient({
    signedPublicUrl:
      "https://demo-project.supabase.co/storage/v1/object/sign/avatars/user-123/bad.png?token=xyz",
  });
  const signedReturnResult = await auth.saveOwnProfileWithAvatar(
    "user-123",
    {
      fullName: "Alex Morgan",
      avatarFile: pngFile,
      previousAvatarUrl: previousSelfUrl,
    },
    signedReturnMock.client,
  );
  assert.equal(signedReturnResult.ok, false);
  assert.match(signedReturnResult.error, /invalid public avatar URL/i);
  assert.equal(signedReturnMock.profileUpdates.length, 0);
  assert.equal(signedReturnMock.storageRemoves.length, 1);
});

test("10. Storage own-folder confinement rejects unauthorized folder paths and cross-user paths", async () => {
  const pngFile = new File([new Uint8Array([1, 2, 3])], "avatar.png", { type: "image/png" });
  const mock = createMockProfileAndStorageClient();

  // Client-side helper blocks folder traversal or multi-segment userId
  const traversalResult = await auth.uploadProfileAvatar("user-123/other-user", pngFile, mock.client);
  assert.equal(traversalResult.ok, false);
  assert.equal(mock.storageUploads.length, 0);

  // Simulate migration 20261206000001 RLS check logic: array_length(foldername, 1) = 1 AND foldername[1] = auth.uid()
  function matchesOwnAvatarFolderPolicy(objectName, callerUid) {
    const parts = objectName.split("/");
    const filename = parts[parts.length - 1] ?? "";
    const folders = parts.slice(0, -1);
    return folders.length === 1 && folders[0] === callerUid && filename.trim().length > 0;
  }

  assert.equal(matchesOwnAvatarFolderPolicy("user-123/avatar-1.png", "user-123"), true);
  assert.equal(matchesOwnAvatarFolderPolicy("other-user/avatar-1.png", "user-123"), false);
  assert.equal(matchesOwnAvatarFolderPolicy("avatar-1.png", "user-123"), false);
  assert.equal(matchesOwnAvatarFolderPolicy("user-123/nested/avatar-1.png", "user-123"), false);
  assert.equal(matchesOwnAvatarFolderPolicy("user-123/   ", "user-123"), false);
});

test("11. UserAvatar supports safe transient blob previews and ProfileEditorForm provides device upload controls", () => {
  const blobPreviewHtml = renderToStaticMarkup(
    React.createElement(avatarModule.UserAvatar, {
      name: "Alex Morgan",
      avatarUrl: null,
      previewObjectUrl: "blob:http://localhost:3000/sample-preview",
      className: "profile-settings-avatar large",
    }),
  );
  assert.match(blobPreviewHtml, /<img[^>]+src="blob:http:\/\/localhost:3000\/sample-preview"/);

  // Unsafe non-blob strings in previewObjectUrl are ignored and fall back to initials
  const unsafePreviewHtml = renderToStaticMarkup(
    React.createElement(avatarModule.UserAvatar, {
      name: "Alex Morgan",
      avatarUrl: null,
      previewObjectUrl: "javascript:alert(1)",
      className: "profile-settings-avatar large",
    }),
  );
  assert.doesNotMatch(unsafePreviewHtml, /<img/);
  assert.match(unsafePreviewHtml, />AM</);

  const profileCardSrc = readRepoFile("src/features/settings/UserProfileCard.tsx");
  assert.match(profileCardSrc, /accept="image\/jpeg,image\/png,image\/webp"/);
  assert.match(profileCardSrc, /Upload image/);
  assert.match(profileCardSrc, /URL\.createObjectURL/);
  assert.match(profileCardSrc, /URL\.revokeObjectURL/);
  assert.doesNotMatch(profileCardSrc, /Direct file upload is unavailable/);
});
