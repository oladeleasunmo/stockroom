import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const repoRoot = process.cwd();

function readRepoFile(relativePath) {
  return fs.readFileSync(path.join(repoRoot, relativePath), "utf8");
}

/**
 * Models PostgreSQL ExecInsert() WCO_RLS_INSERT_CHECK and SELECT RLS evaluation:
 * - `member_category_access` has RLS enabled with no client SELECT policies,
 *   so only SECURITY DEFINER functions (e.g. `can_access_category`) can read it.
 * - During `INSERT ... RETURNING`, PostgreSQL checks both `FOR INSERT WITH CHECK`
 *   and `FOR SELECT USING` before the new row is visible in `public.categories`.
 */
function simulateCategoriesAccess({
  operation,
  actorType,
  workspaceArchived,
  member,
  existingCategories,
  targetCategory,
  selectMode, // "legacy_can_access_only" | "broken_inline_mca_join" | "final_policy"
}) {
  const isMemberActor = actorType === "member";
  const hasWorkspaceAccess =
    Boolean(member) && member.status === "active" && !workspaceArchived;
  const hasWorkspaceRole = (roles) =>
    hasWorkspaceAccess && roles.includes(member.role);

  // SECURITY DEFINER public.can_access_category(p_workspace_id, p_category_id)
  const canAccessCategory = (workspaceId, categoryId) => {
    if (!workspaceId || !member) return false;
    if (!isMemberActor) return false;
    if (workspaceArchived) return false;
    if (
      categoryId !== null &&
      !existingCategories.some(
        (cat) => cat.id === categoryId && cat.workspaceId === workspaceId,
      )
    ) {
      return false;
    }
    if (hasWorkspaceRole(["owner", "admin"])) return true;
    if (hasWorkspaceAccess && member.categoryScope === "all") return true;
    if (categoryId === null) {
      return hasWorkspaceAccess && member.includeUncategorized === true;
    }
    // SECURITY DEFINER reads member_category_access directly
    return (
      hasWorkspaceAccess && member.assignedCategoryIds.includes(categoryId)
    );
  };

  const evaluateSelectPolicy = (row) => {
    if (selectMode === "legacy_can_access_only") {
      return hasWorkspaceAccess && canAccessCategory(row.workspaceId, row.id);
    }

    if (selectMode === "broken_inline_mca_join") {
      // Inline subquery against member_category_access fails RLS (0 rows visible to caller)
      const inlineMcaVisibleToClient = [];
      return (
        isMemberActor &&
        hasWorkspaceAccess &&
        (hasWorkspaceRole(["owner", "admin"]) ||
          (hasWorkspaceAccess && member.categoryScope === "all") ||
          inlineMcaVisibleToClient.includes(row.id))
      );
    }

    // Final proposed policy:
    return (
      isMemberActor &&
      hasWorkspaceAccess &&
      (hasWorkspaceRole(["owner", "admin"]) ||
        (hasWorkspaceAccess && member.categoryScope === "all") ||
        canAccessCategory(row.workspaceId, row.id))
    );
  };

  if (operation === "SELECT") {
    return {
      ok: evaluateSelectPolicy(targetCategory),
      canSeeUncategorizedProduct:
        hasWorkspaceAccess && canAccessCategory(targetCategory.workspaceId, null),
    };
  }

  if (operation === "INSERT_RETURNING") {
    // Migration 20261204000003: "Authorized members can insert categories"
    const insertPolicyPasses =
      isMemberActor &&
      hasWorkspaceAccess &&
      (hasWorkspaceRole(["owner", "admin"]) ||
        (member.role === "staff" &&
          member.categoryScope === "all" &&
          member.canManageCategories === true));

    if (!insertPolicyPasses) {
      return {
        ok: false,
        code: "42501",
        reason: "FOR INSERT WITH CHECK rejected caller",
      };
    }

    if (!evaluateSelectPolicy(targetCategory)) {
      return {
        ok: false,
        code: "42501",
        reason: "FOR SELECT USING (RETURNING / WCO_RLS_INSERT_CHECK) rejected new row",
      };
    }

    return { ok: true, row: targetCategory };
  }

  throw new Error(`Unsupported operation: ${operation}`);
}

test("frontend category creation sends active workspace_id via authenticated client with RETURNING", () => {
  const inventoryApi = readRepoFile("src/lib/inventoryApi.ts");
  const useCloudInventory = readRepoFile("src/hooks/useCloudInventory.ts");
  const appSource = readRepoFile("src/app/App.tsx");

  const fnMatch = inventoryApi.match(
    /export async function createCloudCategory[\s\S]*?^}/m,
  );
  assert.ok(fnMatch, "createCloudCategory must exist in src/lib/inventoryApi.ts");
  const fnBody = fnMatch[0];

  assert.match(fnBody, /\.from\("categories"\)/);
  assert.match(
    fnBody,
    /\.insert\(\{\s*workspace_id:\s*trimmedWorkspaceId,\s*name,\s*description,\s*\}\)/,
  );
  assert.match(fnBody, /\.select\("id, name, description"\)\s*\.single\(\)/);
  assert.doesNotMatch(fnBody, /localStorage|DEMO_DATA|service_role/);

  assert.match(
    useCloudInventory,
    /const activeWorkspaceIdRef = useRef\(workspaceId\);/,
  );
  assert.match(
    useCloudInventory,
    /createCloudCategory\(targetWorkspaceId,\s*input\)/,
  );
  assert.match(
    appSource,
    /createCategory:\s*async\s*\(input\)\s*=>\s*\{\s*const res = await cloudInventory\.addCategory\(input\);/,
  );
});

test("current schema keeps member_category_access RLS closed and exhibits INSERT ... RETURNING vs can_access_category conflict", () => {
  const initialSchema = readRepoFile(
    "supabase/migrations/20261128000001_initial_schema.sql",
  );
  const categoryFix = readRepoFile(
    "supabase/migrations/20261129000001_category_permission_fix.sql",
  );
  const hardening = readRepoFile(
    "supabase/migrations/20261129000003_inventory_integrity_and_category_hardening.sql",
  );

  // member_category_access has RLS enabled with no client SELECT policies
  assert.match(
    initialSchema,
    /alter table public\.member_category_access enable row level security;/,
  );
  assert.doesNotMatch(
    initialSchema,
    /on public\.member_category_access for select/,
  );

  // INSERT policy permits active owners, admins, and category_scope='all' staff with can_manage_categories=true
  assert.match(
    categoryFix,
    /create policy "Authorized members can insert categories"\s+on public\.categories for insert[\s\S]*?public\.has_workspace_role\(workspace_id, array\['owner', 'admin'\]\)/,
  );

  // SELECT policy currently delegates directly to can_access_category(workspace_id, id)
  assert.match(
    initialSchema,
    /create policy "Workspace members can view categories per scope"\s+on public\.categories for select\s+using \(public\.has_workspace_access\(workspace_id\) and public\.can_access_category\(workspace_id, id\)\);/,
  );

  // Hardened can_access_category checks row existence BEFORE owner/admin bypass
  const canAccessBody = hardening.slice(
    hardening.indexOf("create or replace function public.can_access_category"),
  );
  const existsCheckIndex = canAccessBody.indexOf(
    "if p_category_id is not null and not exists (",
  );
  const ownerRoleCheckIndex = canAccessBody.indexOf(
    "if public.has_workspace_role(p_workspace_id, array['owner', 'admin']) then",
  );

  assert.ok(existsCheckIndex > -1, "can_access_category must verify category row exists");
  assert.ok(ownerRoleCheckIndex > -1, "can_access_category must check owner/admin role");
  assert.ok(
    existsCheckIndex < ownerRoleCheckIndex,
    "existence check runs before owner/admin bypass, causing INSERT ... RETURNING to fail",
  );
});

test("INSERT ... RETURNING succeeds for owner, admin, and all-scope category manager under final policy", () => {
  const workspaceId = "11111111-1111-4111-8111-111111111111";
  const newCategory = {
    id: "22222222-2222-4222-8222-222222222222",
    workspaceId,
    name: "Hardware",
    description: "",
  };

  for (const member of [
    {
      role: "owner",
      status: "active",
      categoryScope: "all",
      includeUncategorized: false,
      canManageCategories: false,
      assignedCategoryIds: [],
    },
    {
      role: "admin",
      status: "active",
      categoryScope: "all",
      includeUncategorized: false,
      canManageCategories: false,
      assignedCategoryIds: [],
    },
    {
      role: "staff",
      status: "active",
      categoryScope: "all",
      includeUncategorized: false,
      canManageCategories: true,
      assignedCategoryIds: [],
    },
  ]) {
    const legacy = simulateCategoriesAccess({
      operation: "INSERT_RETURNING",
      actorType: "member",
      workspaceArchived: false,
      member,
      existingCategories: [],
      targetCategory: newCategory,
      selectMode: "legacy_can_access_only",
    });
    assert.equal(legacy.ok, false);
    assert.equal(legacy.code, "42501");

    const finalRes = simulateCategoriesAccess({
      operation: "INSERT_RETURNING",
      actorType: "member",
      workspaceArchived: false,
      member,
      existingCategories: [],
      targetCategory: newCategory,
      selectMode: "final_policy",
    });
    assert.equal(finalRes.ok, true);
    assert.deepEqual(finalRes.row, newCategory);
  }
});

test("final policy preserves restricted category visibility via can_access_category without inline member_category_access join", () => {
  const workspaceId = "11111111-1111-4111-8111-111111111111";
  const assignedCat = {
    id: "33333333-3333-4333-8333-333333333333",
    workspaceId,
    name: "Assigned",
  };
  const unassignedCat = {
    id: "44444444-4444-4444-8444-444444444444",
    workspaceId,
    name: "Unassigned",
  };
  const restrictedStaffWithUncategorized = {
    role: "staff",
    status: "active",
    categoryScope: "restricted",
    includeUncategorized: true,
    canManageCategories: true,
    assignedCategoryIds: [assignedCat.id],
  };

  // Demonstrate why an inline member_category_access join would have broken restricted SELECT:
  const brokenInline = simulateCategoriesAccess({
    operation: "SELECT",
    actorType: "member",
    workspaceArchived: false,
    member: restrictedStaffWithUncategorized,
    existingCategories: [assignedCat, unassignedCat],
    targetCategory: assignedCat,
    selectMode: "broken_inline_mca_join",
  });
  assert.equal(brokenInline.ok, false);

  // Final policy delegates restricted members to SECURITY DEFINER can_access_category():
  const canSeeAssigned = simulateCategoriesAccess({
    operation: "SELECT",
    actorType: "member",
    workspaceArchived: false,
    member: restrictedStaffWithUncategorized,
    existingCategories: [assignedCat, unassignedCat],
    targetCategory: assignedCat,
    selectMode: "final_policy",
  });
  assert.equal(canSeeAssigned.ok, true);
  assert.equal(canSeeAssigned.canSeeUncategorizedProduct, true);

  const canSeeUnassigned = simulateCategoriesAccess({
    operation: "SELECT",
    actorType: "member",
    workspaceArchived: false,
    member: restrictedStaffWithUncategorized,
    existingCategories: [assignedCat, unassignedCat],
    targetCategory: unassignedCat,
    selectMode: "final_policy",
  });
  assert.equal(canSeeUnassigned.ok, false);

  // Restricted staff still cannot INSERT categories:
  const restrictedInsert = simulateCategoriesAccess({
    operation: "INSERT_RETURNING",
    actorType: "member",
    workspaceArchived: false,
    member: restrictedStaffWithUncategorized,
    existingCategories: [assignedCat],
    targetCategory: unassignedCat,
    selectMode: "final_policy",
  });
  assert.equal(restrictedInsert.ok, false);
});

test("final policy preserves viewer scoping and rejects inactive, archived, and non-member actors", () => {
  const workspaceId = "11111111-1111-4111-8111-111111111111";
  const catA = {
    id: "55555555-5555-4555-8555-555555555555",
    workspaceId,
    name: "Cat A",
  };
  const catB = {
    id: "66666666-6666-4666-8666-666666666666",
    workspaceId,
    name: "Cat B",
  };

  // All-scope viewer can SELECT, cannot INSERT
  const viewerAll = {
    role: "viewer",
    status: "active",
    categoryScope: "all",
    includeUncategorized: false,
    canManageCategories: false,
    assignedCategoryIds: [],
  };
  assert.equal(
    simulateCategoriesAccess({
      operation: "SELECT",
      actorType: "member",
      workspaceArchived: false,
      member: viewerAll,
      existingCategories: [catA, catB],
      targetCategory: catA,
      selectMode: "final_policy",
    }).ok,
    true,
  );
  assert.equal(
    simulateCategoriesAccess({
      operation: "INSERT_RETURNING",
      actorType: "member",
      workspaceArchived: false,
      member: viewerAll,
      existingCategories: [catA, catB],
      targetCategory: catA,
      selectMode: "final_policy",
    }).ok,
    false,
  );

  // Restricted viewer only sees assigned category
  const viewerRestricted = {
    role: "viewer",
    status: "active",
    categoryScope: "restricted",
    includeUncategorized: false,
    canManageCategories: false,
    assignedCategoryIds: [catA.id],
  };
  assert.equal(
    simulateCategoriesAccess({
      operation: "SELECT",
      actorType: "member",
      workspaceArchived: false,
      member: viewerRestricted,
      existingCategories: [catA, catB],
      targetCategory: catA,
      selectMode: "final_policy",
    }).ok,
    true,
  );
  assert.equal(
    simulateCategoriesAccess({
      operation: "SELECT",
      actorType: "member",
      workspaceArchived: false,
      member: viewerRestricted,
      existingCategories: [catA, catB],
      targetCategory: catB,
      selectMode: "final_policy",
    }).ok,
    false,
  );

  // Suspended member blocked
  assert.equal(
    simulateCategoriesAccess({
      operation: "SELECT",
      actorType: "member",
      workspaceArchived: false,
      member: { ...viewerAll, role: "owner", status: "suspended" },
      existingCategories: [catA],
      targetCategory: catA,
      selectMode: "final_policy",
    }).ok,
    false,
  );

  // Archived workspace blocked
  assert.equal(
    simulateCategoriesAccess({
      operation: "SELECT",
      actorType: "member",
      workspaceArchived: true,
      member: { ...viewerAll, role: "owner" },
      existingCategories: [catA],
      targetCategory: catA,
      selectMode: "final_policy",
    }).ok,
    false,
  );

  // Non-member actor type blocked
  assert.equal(
    simulateCategoriesAccess({
      operation: "SELECT",
      actorType: "pin_operator",
      workspaceArchived: false,
      member: { ...viewerAll, role: "owner" },
      existingCategories: [catA],
      targetCategory: catA,
      selectMode: "final_policy",
    }).ok,
    false,
  );
  assert.equal(
    simulateCategoriesAccess({
      operation: "INSERT_RETURNING",
      actorType: "pin_operator",
      workspaceArchived: false,
      member: { ...viewerAll, role: "owner" },
      existingCategories: [],
      targetCategory: catA,
      selectMode: "final_policy",
    }).ok,
    false,
  );
});

test("remediation migrations 20261204000001 and 20261204000003 enforce final categories RLS in SQL", () => {
  const categoriesSelectFix = readRepoFile(
    "supabase/migrations/20261204000001_categories_select_rls_fix.sql",
  );
  const staffReconciliation = readRepoFile(
    "supabase/migrations/20261204000003_staff_permissions_reconciliation.sql",
  );

  assert.match(
    categoriesSelectFix,
    /create policy "Workspace members can view categories per scope"\s+on public\.categories for select\s+using \(\s+public\.current_actor_type\(\) = 'member'\s+and public\.has_workspace_access\(workspace_id\)\s+and \(\s+public\.has_workspace_role\(workspace_id, array\['owner', 'admin'\]\)\s+or exists \([\s\S]*?wm\.category_scope = 'all'[\s\S]*?\)\s+or public\.can_access_category\(workspace_id, id\)/,
  );
  assert.doesNotMatch(categoriesSelectFix, /from public\.member_category_access/);

  for (const op of ["insert", "update", "delete"]) {
    const policyRegex = new RegExp(
      `on public\\.categories for ${op}[\\s\\S]*?public\\.current_actor_type\\(\\) = 'member'[\\s\\S]*?wm\\.category_scope = 'all'[\\s\\S]*?public\\.get_permission\\(wm\\.permissions, 'can_manage_categories', false\\) = true`,
    );
    assert.match(staffReconciliation, policyRegex);
  }
});
