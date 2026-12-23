# Stockroom

### Building software beyond the interface.

Stockroom is an inventory management application I built to work through a problem that looks simple at first: keeping track of products and stock.

But once more than one person is using the same system, the interesting questions start showing up.

Who can change inventory? Can two businesses share the same application without seeing each other's data? What happens when a product is archived but its movement history still matters? And how do you make sure a report is actually working with all the records it is supposed to include?

Those questions shaped the way I approached this project. Stockroom became a way to work across the full stack: the interface, application state, database structure, permissions, and the less obvious edge cases that appear when those pieces meet.

If you'd prefer a shorter look at the engineering decisions behind it, I've put together a [technical walkthrough](docs/technical-walkthrough.md). I also documented a few real examples of how I reviewed and corrected AI-assisted implementation work in the [AI-assisted engineering evaluation case study](docs/ai-assisted-engineering-evaluation.md).

---

## A look at the application

Stockroom supports a local demo mode as well as authenticated cloud workspaces. The screens below show the main workflows, from the inventory overview to stock tracking, reporting, and workspace configuration.

### Overview dashboard

A snapshot of inventory health, stock value, and recent activity.

![Stockroom overview dashboard](public/assets/overview-dashboard.webp)

### Product management

The product catalogue, with stock levels and the information needed to manage each item.

![Stockroom product management](public/assets/product-management.webp)

### Stock movement history

A record of incoming stock, outgoing stock, and adjustments.

![Stockroom stock movement history](public/assets/stock-movement-history.webp)

### Reports and analytics

A view of inventory performance and movement activity across a selected period.

![Stockroom reports and analytics](public/assets/reports-analytics.webp)

### Workspace settings and backups

Workspace configuration alongside the tools for importing and exporting data.

![Stockroom workspace settings and backups](public/assets/workspace-settings.webp)

The local demo is separate from cloud data, so the interface can be explored without connecting a Supabase project.

### Virtual demonstration

**[Open the live Stockroom website](https://stockroom-navy.vercel.app)**

The production site is deployed on Vercel from the `main` branch. The local demo can be explored without signing in; cloud workspace features require the configured Supabase project and a user account.

---

## What I built

Rather than treating this as a collection of dashboard screens, I approached it as a small multi-user product.

- **Inventory:** create and manage products, categories, prices, quantities, and reorder levels.
- **Stock movements:** record incoming stock, outgoing stock, and adjustments with a movement history.
- **Reports:** review inventory and movement activity across selectable date ranges.
- **Workspaces:** create and switch between workspaces, each with its own inventory data.
- **Team access:** invite members, assign workspace roles, and restrict staff access to selected categories.
- **Account and workspace settings:** manage profile details, workspace preferences, and data backups.
- **Data portability:** export inventory data and movement history as CSV and a workspace JSON backup.

The goal was to make the main workflows understandable while keeping the rules that protect the data outside the presentation layer.

---

## A few engineering decisions worth looking at

These are the parts of the project that best show how I approach application development.

### 1. Separating the demo from the cloud application

I wanted someone to be able to explore the product without needing a configured backend. At the same time, I did not want a cloud session to quietly fall back to browser storage if a request failed.

So the application has two explicit modes:

- **Local Demo** uses browser storage and its own demo data.
- **Cloud Mode** uses Supabase Auth and workspace-scoped database operations.

The distinction matters. A failed cloud request should be treated as a cloud error, not disguised as a successful local operation.

**Where to look:** `src/hooks/useWorkspaceStore.ts`, `src/hooks/useCloudInventory.ts`, and `src/app/App.tsx`.

### 2. Treating permissions as a data-layer concern

A role-based interface is useful, but hiding a button is not a security boundary.

Stockroom combines frontend capability checks with PostgreSQL Row Level Security (RLS) and permission-checked database functions. Workspace membership and category access determine which records a user can work with. Sensitive operations are routed through RPCs instead of relying on unrestricted client-side table writes.

For example, stock changes go through `record_stock_movement`. The database operation is responsible for validating the operation and updating the product's quantity alongside its movement record.

That gives the application one controlled path for recording stock changes, rather than allowing different screens to invent their own update logic.

**Where to look:** `src/lib/workspaces.ts`, `src/lib/workspaceMutations.ts`, and `supabase/migrations/`.

### 3. Keeping the movement history complete

One issue I had to revisit was movement history pagination.

The earlier approach had a maximum page count. That meant older records could be left out once the limit was reached, without making the missing history obvious to the person using the application.

Increasing the limit would only move the problem further away. I changed the retrieval approach to cursor-based pagination, ordered by `occurred_at` and then `id`. The second field gives the cursor a stable tie-breaker when multiple movements share the same timestamp.

The application now loads movement records in batches. The movement history, selected report ranges, CSV exports, and cloud JSON backups can retrieve the complete matching history instead of relying on the smaller recent window used for the initial dashboard load.

**Where to look:** `src/lib/inventoryApi.ts`, `src/hooks/useCloudInventory.ts`, `src/lib/analytics.ts`, and `src/lib/workspaceBackup.ts`.

### 4. Preserving the history behind inventory changes

A product's current quantity is only part of its story. The movement ledger explains how that quantity changed.

For that reason, stock movements are treated as historical records rather than ordinary editable rows. Product creation can record opening stock through `create_product`, stock changes use `record_stock_movement`, and products with movement history are archived through `archive_product` so their history remains available.

This is one of the places where the database design directly shapes the user experience.

**Where to look:** `supabase/migrations/20261206000002_create_product_with_opening_stock.sql` and the inventory integrity migrations.

### 5. Making exports useful beyond the current screen

An export should not quietly contain only the records that happen to be loaded in the interface.

The CSV and JSON backup flows fetch the matching cloud movement history in batches. If a batch fails, the export is stopped rather than presented as complete. CSV output also guards against spreadsheet formula injection.

**Where to look:** `src/lib/inventoryExport.ts`, `src/lib/workspaceBackup.ts`, and the settings and export UI.

---

## How the application is put together

I kept the frontend organized around the product's main areas, with shared application logic separated into hooks and libraries.

```text
src/
├── app/          # Application entry and workspace routing
├── components/   # Shared layout and UI components
├── data/         # Local demo data
├── features/     # Auth, inventory, products, reports, workspaces, etc.
├── hooks/        # Auth, cloud inventory, workspace state and UI hooks
├── lib/          # Supabase access, mutations, analytics, exports and validation
└── types/        # Shared TypeScript domain types

supabase/
└── migrations/   # Database schema, RLS policies, indexes and RPCs

tests/            # Node-based regression and behavior tests
```

The main stack:

| Area | Technology |
|---|---|
| UI | React 19 |
| Language | TypeScript |
| Build tooling | Vite 8 |
| Styling | Tailwind CSS 4 |
| Backend services | Supabase |
| Database | PostgreSQL |
| Access control | Supabase Auth + PostgreSQL RLS |
| Tests | Node.js test runner |

---

## Running it locally

You can explore the local demo without connecting Supabase.

### 1. Install dependencies

```bash
npm install
```

### 2. Start the development server

```bash
npm run dev
```

Vite will print the local URL in your terminal.

### 3. Connect Supabase when you want to use Cloud Mode

Create a `.env` file in the project root:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
```

The same variable names are provided in `.env.example`.

Apply the SQL migrations in `supabase/migrations/` to your Supabase project in filename order, then configure the Supabase Auth settings and allowed redirect URLs for the environment where you are running the app.

The publishable key is intended for client-side use. Database access is still governed by the project's RLS policies and RPC permissions. Never put a Supabase service-role key in a `VITE_*` variable or expose it in browser code.

---

## Checks I used during development

I used the following checks while working through the project:

```bash
node --test tests/*.test.mjs
npx tsc --noEmit
npm run build
```

The recorded development verification completed with **68 passing tests**, a clean TypeScript check, and a successful production build. These checks cover areas including analytics, reports, workspace privacy, category permissions, invitations, product creation, profile editing, and movement-history pagination.

The test suite is useful for regression checks, but it does not replace testing against a live Supabase project. The Vercel production build completed successfully and the site is deployed. A full live Supabase end-to-end smoke test, including authentication redirects and invitation flows, remains a separate verification step.

---

## A final note

The most useful part of building Stockroom was learning to look past the screen.

A feature is not finished just because the button works. I want to understand what data it changes, who is allowed to change it, what happens when a request fails, and whether the result remains correct as the amount of data grows.

That is the kind of full-stack thinking I wanted this project to demonstrate.

---

**Built as a full-stack development portfolio project.**

[View the source code](https://github.com/oladeleasunmo/stockroom)
