# Stockroom SaaS Database Schema & Architecture Guide (v1.3)

This directory contains the production-ready PostgreSQL database migration and architecture specification for migrating Stockroom from LocalStorage to a secure multi-tenant SaaS architecture on Supabase.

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
| `products` | Scoped Members | Permitted Staff/Admin | Permitted Staff/Admin | Permitted Staff/Admin (0 movements) | Active SKU uniqueness; `archived_at` support & move history protection |
| `stock_movements` | Scoped Members | **Blocked (`WITH CHECK (false)`)** | **Blocked** | **Blocked** | Immutable audit ledger written exclusively via `record_stock_movement` RPC (joins products safely) |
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

## 5. Unfinished Workflows (Reserved for Trusted Server-Side Operations)

The following workflows require trusted server-side execution (Supabase Edge Functions / Admin RPCs) and are not directly exposed to standard client RLS:
- Profile creation and synchronization upon Supabase Auth signup.
- Workspace creation and initial owner bootstrap.
- Invitation creation, cryptographic token hashing, and email acceptance.
- PIN login, cryptographic hashing (Argon2id/scrypt), and session issuance.
- Trusted audit-log recording.

---

## 6. Migration and Legacy Compatibility

- **LocalStorage (`stockroom-demo-v2`)**: Client-side LocalStorage remains active for offline/demo operation.
- **Backup Envelope**: Preserves `{ app: "stockroom", version: 1 }` format.
- **Legacy IDs**: `legacy_id text` columns on `categories`, `products`, and `stock_movements` allow lossless mapping of string IDs (`cat-...`, `prod-...`, `mov-...`) to cloud UUIDs during future cloud migration.
- **Currencies**: Currency settings accept any valid currency code string matching the existing application's flexibility.

---

## 7. Verification Status (Static Review)

- **SQL Syntax**: Verified against PostgreSQL 15/Supabase constraints, unique indexes, composite foreign keys, and PL/pgSQL function syntax.
- **Dependencies**: Table creation order correctly proceeds from root (`profiles`, `workspaces`) to members, categories, products, movements, and audit logs.
- **Unverified Items**: Remote database execution has **not** been performed (per strict execution restrictions).
