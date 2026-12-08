# Stockroom SaaS Database Schema & Architecture Guide (v1.4)

This directory contains the PostgreSQL migrations and architecture notes for Stockroom's multi-tenant Supabase backend. Local Demo remains a separate LocalStorage-backed mode.

---

## 1. Schema Summary & Table Permissions Matrix

Every table enforces Row Level Security (RLS) with default-deny policies.

| Table Name | SELECT Access | INSERT Access | UPDATE Access | DELETE Access | Notes / Governance |
|---|---|---|---|---|---|
| `profiles` | Owner / Self | User (`auth.uid() = id`) | User (`auth.uid() = id`) | Cascade from `auth.users` | Personal identity storage |
| `workspaces` | Workspace Members | Owners / Admins | Owners / Admins | Owners (via RPC/cascade) | Tenant root table |
| `workspace_members` | Workspace Members | Owners / Admins | **RPC Only (`update_workspace_member`)** | **RPC Only** | Direct client updates/deletes blocked; mutations handled securely via RPC with advisory locks & last-owner protection |
| `workspace_invitations` | Workspace Members | Owners / Admins | Owners / Admins | Owners / Admins | Token hashes stored; email matching enforced on accept |
| `invitation_category_access` | Workspace Members | Owners / Admins | Owners / Admins | Owners / Admins | Composite workspace foreign keys |
| `categories` | Scoped Members | Authorized Staff/Admin | Authorized Staff/Admin | Authorized Staff/Admin | Case-insensitive unique name per workspace |
| `member_category_access` | Workspace Members | Owners / Admins | Owners / Admins | Owners / Admins | Composite FK to `categories(workspace_id, id)` |
| `pin_user_category_access` | Workspace Members | Owners / Admins | Owners / Admins | Owners / Admins | Composite FK to `categories(workspace_id, id)` |
| `pin_users` | Workspace Members | Owners / Admins | Owners / Admins | Owners / Admins | Hashed PINs (`pin_hash`); restricted from client exposure |
| `pin_sessions` | Workspace Members | Trusted Server / Edge | Trusted Server / Edge | Trusted Server / Edge | Revocable temporary operator sessions |
| `products` | Scoped Members | Permitted Staff/Admin | Permitted Staff/Admin | **Blocked for direct client DELETE** | Active SKU uniqueness; archival through `archive_product`; movement history is preserved |
| `stock_movements` | Scoped Members | **Blocked (`WITH CHECK (false)`)** | **Blocked** | **Blocked** | Immutable ledger written through `record_stock_movement`; opening stock is recorded atomically by `create_product` |
| `audit_logs` | Owners / Admins | **Blocked (`WITH CHECK (false)`)** | **Blocked** | **Blocked** | Administrative event log |

---

## 2. Workspace Integrity & Composite Foreign Keys

To prevent cross-tenant data corruption (e.g. assigning a category or product from Workspace B to Workspace A), the schema implements **composite foreign keys**:
- Parent tables (`workspaces`, `workspace_members`, `workspace_invitations`, `categories`, `pin_users`, `products`) declare unique constraints containing `workspace_id`.
- Child/Join tables (`member_category_access`, `pin_user_category_access`, `invitation_category_access`, `pin_sessions`, `products`, `stock_movements`) reference `(workspace_id, entity_id)`, ensuring database-level tenant isolation.

---

## 3. RLS Policy Highlights & Security Controls

- **Hardened Search Path**: All `SECURITY DEFINER` helper functions (`current_actor_type()`, `has_workspace_access()`, `has_workspace_role()`, `is_last_active_owner()`, `can_access_category()`) set `search_path = ''` and fully qualify all table references (`public.workspace_members`, etc.) to prevent search path injection.
- **RPC-Backed Membership Security (`update_workspace_member`)**:
  - Direct client `UPDATE` and `DELETE` on `workspace_members` are disabled (`using (false)`).
  - All role changes, status updates, and suspensions are routed through the `update_workspace_member` RPC.
  - Serialized via transaction-level advisory locks (`pg_advisory_xact_lock`) per workspace to eliminate race conditions.
  - Enforces last-active-owner protection, prevents admins from promoting users to owner or managing other admins/owners, and blocks users from altering their own roles/statuses.
- **Product Archival & Hard Deletion Rules**:
  - Products without movement history may be hard-deleted when authorized.
  - Products with movement history must be archived (`archived_at`), protecting historical audit integrity while hiding them from active inventory. `record_stock_movement` explicitly checks `archived_at is null`.

---

## 4. Atomic Stock Movement RPC, Concurrency & Hardened Input Validation

The `record_stock_movement` function provides robust inventory safety:
- **Null & Bound Validation**: Rejects `NULL` parameters, empty notes, invalid movement types, and out-of-bound quantities (`abs(quantity) > 1,000,000,000` or integer overflow bounds).
- **Signed-Delta Semantics**: Adjustment quantities are stored as signed deltas (`+`, `-`, or `0`), updating stock via `updated_stock = previous_stock + quantity` with negative stock prevention.
- **Concurrency & Advisory Locking**: Uses `pg_advisory_xact_lock()` based on a hash of `(workspace_id, idempotency_key)` to serialize concurrent requests sharing the same idempotency key before checking or inserting records.
- **Payload Verification**: Repeated requests with identical idempotency keys and payloads return the existing movement safely; reused keys with differing payloads are rejected with an idempotency conflict.
- **Info-Leak Prevention**: Validates category access such that unauthorized users receive a generic "Product not found or access restricted" error without revealing record existence.

---

## 5. RPC Workflows & Trusted Operations

The following application workflows are implemented through database triggers, security-definer RPCs, and Storage policies rather than unrestricted client table writes:
- Profile creation on Auth signup and workspace onboarding/listing.
- Workspace invitation creation, listing, revocation, and acceptance, including hashed invitation tokens and authenticated-email checks.
- Member role/status updates and category-access management through permission-checked RPCs.
- Product creation through `create_product`, which records opening stock in the movement ledger atomically when the initial quantity is greater than zero.
- Stock changes through `record_stock_movement` and product archival through `archive_product`.
- Profile avatar upload and removal through the `avatars` Storage bucket and owner-scoped policies.

PIN-based operator sessions and trusted audit-log writes remain reserved for future server-side workflows; they are not presented as completed client features.

---

## 6. Migration and Legacy Compatibility

- **LocalStorage (`stockroom-demo-v2`)**: Client-side LocalStorage remains active for offline/demo operation.
- **Backup Envelope**: Preserves `{ app: "stockroom", version: 1 }` format; Cloud JSON backups retrieve the complete movement history rather than only the recent dashboard window.
- **Movement History**: Cloud movement history uses cursor pagination ordered by `(occurred_at DESC, id DESC)`. Migration `20261207000001_optimize_stock_movement_pagination.sql` adds `stock_movements_workspace_occurred_id_idx` on `(workspace_id, occurred_at DESC, id DESC)`.
- **Legacy IDs**: `legacy_id text` columns on `categories`, `products`, and `stock_movements` allow lossless mapping of string IDs (`cat-...`, `prod-...`, `mov-...`) to cloud UUIDs during future cloud migration.
- **Currencies**: Currency settings accept any valid currency code string matching the existing application's flexibility.

---

## 7. Verification Status (Static Review)

- **SQL Syntax**: Verified against PostgreSQL 15/Supabase constraints, unique indexes, composite foreign keys, and PL/pgSQL function syntax.
- **Dependencies**: Table creation order correctly proceeds from root (`profiles`, `workspaces`) to members, categories, products, movements, and audit logs.
- **Unverified Items**: Remote database execution has **not** been performed (per strict execution restrictions).
