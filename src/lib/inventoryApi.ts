import { addDaysToDateKey, dateKeyStartToUtcIso, isValidDateKey } from "@/lib/analytics";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import type { AuthActionResult } from "@/types/auth";
import type { Category, MovementType, Product, StockMovement } from "@/types/inventory";

const UNCONFIGURED_ERROR = "Cloud inventory is not configured for this environment.";

function formatError(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) {
      return message.trim();
    }
  }
  return fallback;
}

export type MovementCursor = { occurredAt: string; id: string };

export type MovementQueryOptions = {
  pageSize?: number;
  cursor?: MovementCursor | null;
  type?: string;
  productId?: string;
  startDate?: string;
  endDate?: string;
  endDateExclusive?: string;
};

export function normalizeCursorTimestamp(occurredAt: string): string {
  const trimmed = occurredAt.trim();
  // Normalize UTC offsets like +00:00 or +00 to Z while preserving full fractional second precision
  return trimmed.replace(/([+-]00(?::?00)?)$/, "Z");
}

export function buildMovementCursorFilter(cursor: MovementCursor): string {
  const ts = normalizeCursorTimestamp(cursor.occurredAt).replaceAll('"', '\\"');
  const id = cursor.id.trim().replaceAll('"', '\\"');
  return `occurred_at.lt."${ts}",and(occurred_at.eq."${ts}",id.lt."${id}")`;
}

export async function fetchWorkspaceMovementsPage(
  workspaceId: string,
  options: MovementQueryOptions = {},
  client: typeof supabase = supabase,
): Promise<
  AuthActionResult<{
    movements: StockMovement[];
    nextCursor: MovementCursor | null;
    hasMore: boolean;
  }>
> {
  if ((!isSupabaseConfigured && client === supabase) || !client) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const trimmedId = workspaceId.trim();
  if (!trimmedId) {
    return { ok: false, error: "Select a valid workspace." };
  }

  // Keep pageSize <= 500 so limit(pageSize + 1) stays well below PostgREST's default 1,000 max_rows
  const pageSize = Math.max(1, Math.min(500, Math.floor(options.pageSize ?? 50)));

  try {
    let query = client
      .from("stock_movements")
      .select("id, product_id, type, quantity, previous_stock, updated_stock, occurred_at, notes")
      .eq("workspace_id", trimmedId);

    if (options.type && options.type !== "all") {
      query = query.eq("type", options.type);
    }
    if (options.productId && options.productId !== "all") {
      query = query.eq("product_id", options.productId);
    }
    if (options.startDate) {
      const startIso = isValidDateKey(options.startDate)
        ? dateKeyStartToUtcIso(options.startDate)
        : options.startDate;
      query = query.gte("occurred_at", startIso);
    }

    const endExclusive =
      options.endDateExclusive ??
      (options.endDate
        ? isValidDateKey(options.endDate)
          ? dateKeyStartToUtcIso(addDaysToDateKey(options.endDate, 1))
          : options.endDate
        : undefined);
    if (endExclusive) {
      query = query.lt("occurred_at", endExclusive);
    }

    if (options.cursor && options.cursor.occurredAt.trim() && options.cursor.id.trim()) {
      query = query.or(buildMovementCursorFilter(options.cursor));
    }

    const { data, error } = await query
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(pageSize + 1);

    if (error) {
      return { ok: false, error: formatError(error, "Unable to load stock movements.") };
    }

    const rows = data ?? [];
    const hasMore = rows.length > pageSize;
    const pageRows = hasMore ? rows.slice(0, pageSize) : rows;

    const movements: StockMovement[] = pageRows.map((row) => ({
      id: row.id,
      workspaceId: trimmedId,
      productId: row.product_id,
      type: row.type as MovementType,
      quantity: Number(row.quantity ?? 0),
      previousStock: Number(row.previous_stock ?? 0),
      updatedStock: Number(row.updated_stock ?? 0),
      date: row.occurred_at,
      notes: row.notes ?? "",
    }));

    const lastRow = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && lastRow ? { occurredAt: lastRow.occurred_at, id: lastRow.id } : null;

    return {
      ok: true,
      data: {
        movements,
        nextCursor,
        hasMore,
      },
    };
  } catch (err) {
    return { ok: false, error: formatError(err, "Unable to load stock movements.") };
  }
}

export async function fetchAllWorkspaceMovements(
  workspaceId: string,
  options: Omit<MovementQueryOptions, "pageSize" | "cursor"> = {},
  client: typeof supabase = supabase,
): Promise<AuthActionResult<StockMovement[]>> {
  const allMovements: StockMovement[] = [];
  const seenIds = new Set<string>();
  let cursor: MovementCursor | null = null;
  const batchSize = 500;

  while (true) {
    const pageResult = await fetchWorkspaceMovementsPage(
      workspaceId,
      {
        ...options,
        pageSize: batchSize,
        cursor,
      },
      client,
    );

    if (!pageResult.ok) {
      return { ok: false, error: pageResult.error };
    }

    for (const movement of pageResult.data.movements) {
      if (!seenIds.has(movement.id)) {
        seenIds.add(movement.id);
        allMovements.push(movement);
      }
    }

    if (!pageResult.data.hasMore || !pageResult.data.nextCursor) {
      break;
    }
    cursor = pageResult.data.nextCursor;
  }

  return { ok: true, data: allMovements };
}

export const INITIAL_MOVEMENTS_WINDOW = 1000;

export async function fetchWorkspaceInventory(
  workspaceId: string,
  client: typeof supabase = supabase,
): Promise<
  AuthActionResult<{
    categories: Category[];
    products: Product[];
    movements: StockMovement[];
    totalMovementCount: number;
    hasMoreMovements: boolean;
  }>
> {
  if ((!isSupabaseConfigured && client === supabase) || !client) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const trimmedId = workspaceId.trim();
  if (!trimmedId) {
    return { ok: false, error: "Select a valid workspace to load inventory." };
  }

  try {
    const [categoriesRes, productsRes, movementsRes] = await Promise.all([
      client
        .from("categories")
        .select("id, name, description")
        .eq("workspace_id", trimmedId)
        .order("name", { ascending: true }),
      client
        .from("products")
        .select(
          "id, category_id, name, sku, description, unit_cost, selling_price, quantity, reorder_level, created_at, updated_at, archived_at",
        )
        .eq("workspace_id", trimmedId)
        .is("archived_at", null)
        .order("name", { ascending: true }),
      client
        .from("stock_movements")
        .select("id, product_id, type, quantity, previous_stock, updated_stock, occurred_at, notes", {
          count: "exact",
        })
        .eq("workspace_id", trimmedId)
        .order("occurred_at", { ascending: false })
        .order("id", { ascending: false })
        .range(0, INITIAL_MOVEMENTS_WINDOW - 1),
    ]);

    if (categoriesRes.error) {
      return { ok: false, error: formatError(categoriesRes.error, "Unable to load categories.") };
    }
    if (productsRes.error) {
      return { ok: false, error: formatError(productsRes.error, "Unable to load products.") };
    }
    if (movementsRes.error) {
      return { ok: false, error: formatError(movementsRes.error, "Unable to load stock movements.") };
    }

    const categories: Category[] = (categoriesRes.data ?? []).map((row) => ({
      id: row.id,
      workspaceId: trimmedId,
      name: row.name,
      description: row.description ?? "",
    }));

    const products: Product[] = (productsRes.data ?? []).map((row) => ({
      id: row.id,
      workspaceId: trimmedId,
      categoryId: row.category_id ?? "",
      name: row.name,
      sku: row.sku,
      description: row.description ?? "",
      unitCost: Number(row.unit_cost ?? 0),
      sellingPrice: Number(row.selling_price ?? 0),
      quantity: Number(row.quantity ?? 0),
      reorderLevel: Number(row.reorder_level ?? 0),
      archivedAt: row.archived_at ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));

    const movements: StockMovement[] = (movementsRes.data ?? []).map((row) => ({
      id: row.id,
      workspaceId: trimmedId,
      productId: row.product_id,
      type: row.type as MovementType,
      quantity: Number(row.quantity ?? 0),
      previousStock: Number(row.previous_stock ?? 0),
      updatedStock: Number(row.updated_stock ?? 0),
      date: row.occurred_at,
      notes: row.notes ?? "",
    }));

    const totalMovementCount =
      typeof movementsRes.count === "number" ? movementsRes.count : movements.length;
    const hasMoreMovements =
      typeof movementsRes.count === "number" ? movementsRes.count > movements.length : false;

    return {
      ok: true,
      data: {
        categories,
        products,
        movements,
        totalMovementCount,
        hasMoreMovements,
      },
    };
  } catch (err) {
    return { ok: false, error: formatError(err, "Unable to load workspace inventory.") };
  }
}

export async function createCloudCategory(
  workspaceId: string,
  input: { name: string; description?: string },
): Promise<AuthActionResult<Category>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const trimmedWorkspaceId = workspaceId.trim();
  const name = input.name.trim();
  const description = (input.description ?? "").trim();

  if (!trimmedWorkspaceId || !name) {
    return { ok: false, error: "Workspace ID and category name are required." };
  }

  try {
    const { data, error } = await supabase
      .from("categories")
      .insert({
        workspace_id: trimmedWorkspaceId,
        name,
        description,
      })
      .select("id, name, description")
      .single();

    if (error) {
      return { ok: false, error: formatError(error, "Unable to create category.") };
    }

    return {
      ok: true,
      data: {
        id: data.id,
        name: data.name,
        description: data.description ?? "",
      },
    };
  } catch (err) {
    return { ok: false, error: formatError(err, "Unable to create category.") };
  }
}

export async function updateCloudCategory(
  workspaceId: string,
  categoryId: string,
  input: { name: string; description?: string },
): Promise<AuthActionResult<Category>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const trimmedWorkspaceId = workspaceId.trim();
  const trimmedCategoryId = categoryId.trim();
  const name = input.name.trim();
  const description = (input.description ?? "").trim();

  if (!trimmedWorkspaceId || !trimmedCategoryId || !name) {
    return { ok: false, error: "Category ID and name are required." };
  }

  try {
    const { data, error } = await supabase
      .from("categories")
      .update({
        name,
        description,
      })
      .eq("id", trimmedCategoryId)
      .eq("workspace_id", trimmedWorkspaceId)
      .select("id, name, description")
      .single();

    if (error) {
      return { ok: false, error: formatError(error, "Unable to update category.") };
    }

    return {
      ok: true,
      data: {
        id: data.id,
        name: data.name,
        description: data.description ?? "",
      },
    };
  } catch (err) {
    return { ok: false, error: formatError(err, "Unable to update category.") };
  }
}

export async function deleteCloudCategory(
  workspaceId: string,
  categoryId: string,
): Promise<AuthActionResult<null>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const trimmedWorkspaceId = workspaceId.trim();
  const trimmedCategoryId = categoryId.trim();

  if (!trimmedWorkspaceId || !trimmedCategoryId) {
    return { ok: false, error: "Category ID is required." };
  }

  try {
    const { error } = await supabase
      .from("categories")
      .delete()
      .eq("id", trimmedCategoryId)
      .eq("workspace_id", trimmedWorkspaceId);

    if (error) {
      return { ok: false, error: formatError(error, "Unable to delete category.") };
    }

    return { ok: true, data: null };
  } catch (err) {
    return { ok: false, error: formatError(err, "Unable to delete category.") };
  }
}

export async function createCloudProduct(
  workspaceId: string,
  input: {
    name: string;
    sku: string;
    categoryId?: string;
    description?: string;
    unitCost: number;
    sellingPrice: number;
    initialQuantity?: number;
    reorderLevel: number;
  },
): Promise<AuthActionResult<Product>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const trimmedWorkspaceId = workspaceId.trim();
  const name = input.name.trim();
  const sku = input.sku.trim();
  const categoryId = input.categoryId?.trim() || null;
  const description = (input.description ?? "").trim();
  const initialQuantity = Number.isFinite(input.initialQuantity) ? Math.floor(input.initialQuantity!) : 0;
  const unitCost = Number.isFinite(input.unitCost) ? input.unitCost : 0;
  const sellingPrice = Number.isFinite(input.sellingPrice) ? input.sellingPrice : 0;
  const reorderLevel = Number.isFinite(input.reorderLevel) ? Math.floor(input.reorderLevel) : 0;

  if (!trimmedWorkspaceId || !name || !sku) {
    return { ok: false, error: "Product name and SKU are required." };
  }

  try {
    const { data, error } = await supabase.rpc("create_product", {
      p_workspace_id: trimmedWorkspaceId,
      p_name: name,
      p_sku: sku,
      p_category_id: categoryId,
      p_description: description,
      p_unit_cost: unitCost,
      p_selling_price: sellingPrice,
      p_initial_quantity: initialQuantity,
      p_reorder_level: reorderLevel,
    });

    if (error) {
      return { ok: false, error: formatError(error, "Unable to create product.") };
    }

    if (!data) {
      return { ok: false, error: "Unable to create product." };
    }

    return {
      ok: true,
      data: {
        id: data.id,
        categoryId: data.category_id ?? "",
        name: data.name,
        sku: data.sku,
        description: data.description ?? "",
        unitCost: Number(data.unit_cost ?? 0),
        sellingPrice: Number(data.selling_price ?? 0),
        quantity: Number(data.quantity ?? 0),
        reorderLevel: Number(data.reorder_level ?? 0),
        createdAt: data.created_at,
        updatedAt: data.updated_at,
      },
    };
  } catch (err) {
    return { ok: false, error: formatError(err, "Unable to create product.") };
  }
}

export async function updateCloudProduct(
  workspaceId: string,
  productId: string,
  input: {
    name: string;
    sku: string;
    categoryId?: string;
    description?: string;
    unitCost: number;
    sellingPrice: number;
    reorderLevel: number;
  },
): Promise<AuthActionResult<Product>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const trimmedWorkspaceId = workspaceId.trim();
  const trimmedProductId = productId.trim();
  const name = input.name.trim();
  const sku = input.sku.trim();
  const categoryId = input.categoryId?.trim() || null;
  const description = (input.description ?? "").trim();
  const reorderLevel = Math.max(0, Math.floor(input.reorderLevel));

  if (!trimmedWorkspaceId || !trimmedProductId || !name || !sku) {
    return { ok: false, error: "Product ID, name, and SKU are required." };
  }

  try {
    const { data, error } = await supabase
      .from("products")
      .update({
        name,
        sku,
        category_id: categoryId,
        description,
        unit_cost: input.unitCost,
        selling_price: input.sellingPrice,
        reorder_level: reorderLevel,
      })
      .eq("id", trimmedProductId)
      .eq("workspace_id", trimmedWorkspaceId)
      .select(
        "id, category_id, name, sku, description, unit_cost, selling_price, quantity, reorder_level, created_at, updated_at",
      )
      .single();

    if (error) {
      return { ok: false, error: formatError(error, "Unable to update product.") };
    }

    return {
      ok: true,
      data: {
        id: data.id,
        categoryId: data.category_id ?? "",
        name: data.name,
        sku: data.sku,
        description: data.description ?? "",
        unitCost: Number(data.unit_cost ?? 0),
        sellingPrice: Number(data.selling_price ?? 0),
        quantity: Number(data.quantity ?? 0),
        reorderLevel: Number(data.reorder_level ?? 0),
        createdAt: data.created_at,
        updatedAt: data.updated_at,
      },
    };
  } catch (err) {
    return { ok: false, error: formatError(err, "Unable to update product.") };
  }
}

export async function archiveCloudProduct(
  workspaceId: string,
  productId: string,
): Promise<AuthActionResult<null>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const trimmedWorkspaceId = workspaceId.trim();
  const trimmedProductId = productId.trim();

  if (!trimmedWorkspaceId || !trimmedProductId) {
    return { ok: false, error: "Product ID is required." };
  }

  try {
    const { data, error } = await supabase.rpc("archive_product", {
      p_workspace_id: trimmedWorkspaceId,
      p_product_id: trimmedProductId,
    });

    if (error) {
      return { ok: false, error: formatError(error, "Unable to archive product.") };
    }

    if (!data || data.success !== true) {
      return { ok: false, error: "Product archival was rejected by the server." };
    }

    return { ok: true, data: null };
  } catch (err) {
    return { ok: false, error: formatError(err, "Unable to archive product.") };
  }
}

export async function recordCloudStockMovement(
  workspaceId: string,
  input: {
    productId: string;
    type: MovementType;
    quantity: number;
    notes?: string;
  },
): Promise<AuthActionResult<{ movementId: string; previousStock: number; updatedStock: number }>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: UNCONFIGURED_ERROR };
  }

  const trimmedWorkspaceId = workspaceId.trim();
  const trimmedProductId = input.productId.trim();
  const quantity =
    input.type === "adjustment"
      ? Math.trunc(input.quantity)
      : Math.max(1, Math.floor(input.quantity));
  const notes = (input.notes ?? "").trim();

  if (!trimmedWorkspaceId || !trimmedProductId) {
    return { ok: false, error: "Product ID and workspace are required." };
  }

  try {
    const { data, error } = await supabase.rpc("record_stock_movement", {
      p_workspace_id: trimmedWorkspaceId,
      p_product_id: trimmedProductId,
      p_type: input.type,
      p_quantity: quantity,
      p_notes: notes,
    });

    if (error) {
      return { ok: false, error: formatError(error, "Unable to record stock movement.") };
    }

    if (!data || data.success !== true) {
      return { ok: false, error: "Stock movement adjustment was rejected by the server." };
    }

    return {
      ok: true,
      data: {
        movementId: String(data.movement_id ?? ""),
        previousStock: Number(data.previous_stock ?? 0),
        updatedStock: Number(data.updated_stock ?? 0),
      },
    };
  } catch (err) {
    return { ok: false, error: formatError(err, "Unable to record stock movement.") };
  }
}
