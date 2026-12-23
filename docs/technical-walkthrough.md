# Stockroom: a short technical walkthrough

I built Stockroom to answer a practical question: how do you make inventory feel straightforward for the people using it, without making the rules underneath it fragile?

The interface is only one part of that problem. Once a workspace has multiple people, products and a growing movement history, the application also needs clear boundaries around data, permissions and changes. These notes explain a few decisions I made while working through that.

## The shape of the application

Stockroom has two deliberately separate ways to use it:

- **Local Demo** uses browser storage and sample data, so someone can explore the product without connecting an account.
- **Cloud Mode** uses Supabase Auth and PostgreSQL for authenticated, workspace-based use.

I kept those paths separate on purpose. If a cloud request fails, the application should show that something went wrong. It should not quietly write to local demo storage and make the user think their cloud data was saved.

At a high level, the cloud path looks like this:

```text
React interface
      |
      v
Application hooks and typed data functions
      |
      v
Supabase client
      |
      v
PostgreSQL
  - workspace data
  - membership and permissions
  - products and categories
  - stock movement history
  - database functions (RPCs)
```

The frontend coordinates the experience, but the database is responsible for enforcing the rules that need to hold no matter which screen makes a request.

## Where important rules live

### Stock changes go through a controlled operation

I didn't want different screens to update a product quantity in their own way. That would make it too easy for the displayed quantity and its history to get out of sync.

In Cloud Mode, stock changes go through the `record_stock_movement` database operation. The operation records the movement and updates the related product quantity together. Product creation also has a dedicated `create_product` operation, so opening stock can be recorded as the first movement rather than appearing as an unexplained starting number.

That gives the application a clearer source of truth: the product shows the current quantity, while the movement ledger explains how it got there.

### Permissions are enforced at the data layer

The interface can hide actions a person should not use, but that alone is not security. A request can come from somewhere other than the button on the screen.

Stockroom uses PostgreSQL Row-Level Security (RLS), workspace membership and role permissions to control access to cloud data. The roles in the application are Owner, Admin, Staff and Viewer. Category-level access adds a narrower control for staff who should only work with part of a workspace.

The UI uses those permissions to present an appropriate experience. PostgreSQL remains the enforcement point.

### Movement history needs a reliable way to keep going

An early pagination approach used a fixed page limit. That is easy to implement, but it creates a quiet failure mode: once the limit is reached, older movements can be left out even though the screen may look complete.

I replaced that with cursor-based pagination. The query is ordered by `occurred_at` and then `id`; the ID acts as a tie-breaker when two movements share the same timestamp. The next request starts from the last record in the previous batch, rather than relying on an arbitrary page number.

The dashboard can still load a smaller recent window for a quick first view. Reports, exports and other complete-history workflows can request the matching records in batches.

## A few trade-offs I kept in mind

- **Separate demo and cloud behaviour:** the demo is easy to explore, but it must not become a fallback for a failed cloud operation.
- **Database rules over UI-only checks:** it takes more thought to implement, but it means permissions and stock operations are not dependent on one particular screen.
- **Cursor pagination over a larger fixed limit:** it adds a little more query and state handling, but it avoids treating a page cap as the end of the data.
- **Preserving movement history:** products with recorded movements are archived through a controlled operation, rather than removing the history people may need to understand past changes.

These choices are not about making the code more complicated for its own sake. They're about putting each responsibility in the part of the system best placed to handle it.

## Where to explore in the code

- `src/hooks/useWorkspaceStore.ts` — local workspace state and persistence.
- `src/hooks/useCloudInventory.ts` — cloud inventory state and movement loading.
- `src/lib/inventoryApi.ts` — inventory queries, cursor pagination and database operations.
- `src/lib/workspaces.ts` — workspace and membership operations.
- `src/lib/workspaceMutations.ts` — local inventory and workspace mutation logic.
- `supabase/migrations/` — schema, access policies, indexes and database functions.
- `tests/` — regression tests for inventory, permissions, invitations, reporting and related workflows.

The checks documented for the project are:

```bash
node --test tests/*.test.mjs
npx tsc --noEmit
npm run build
```

A successful local test run and production build are useful signals, but they are not the same as a full live Supabase end-to-end check. Authentication redirects and invitation flows still need to be verified against the live environment when those flows are being tested.

## Why I made these decisions

The part of Stockroom I learned the most from was working out what should happen beyond the happy path. What if a request fails? What if two movements share a timestamp? What if someone can see a product but should not be able to change it? What if the history is much longer than the first screen needs to load?

Those questions changed how I built the product. I wanted the interface to feel calm and direct, while the system underneath it stayed explicit about data ownership, permissions and the history of each change.

That's the thinking behind Stockroom: keep the everyday experience clear, and make the underlying behaviour dependable.

---

[Back to the Stockroom project](https://github.com/oladeleasunmo/stockroom)
