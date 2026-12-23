# AI-assisted engineering: evaluating generated code and implementation plans

**Project:** Stockroom — inventory management application  
**Focus:** Reviewing AI-generated code and technical proposals for logical correctness, architectural fit, security, and reliability.

## Context

I used Google AI Studio during Stockroom's development to inspect the project, generate implementation plans, and help produce code. I did not treat generated output as automatically correct. I brought proposed changes and technical handovers into a separate review process, checked them against the application's requirements and existing structure, and refined the implementation direction where the output was incomplete or unsafe.

This case study describes practical engineering review of AI-assisted work. It is not a formal benchmark of an AI model.

## Example 1 — Finding product and logic gaps in an AI-generated project audit

An AI Studio audit described the application and identified several areas that needed attention. The review surfaced issues that were not simply visual defects:

- A trend chart was presenting fabricated trend information rather than deriving it from reliable underlying data.
- Low-stock logic was not consistent across the application.
- Empty or malformed values could lead to NaN behaviour.
- A missing-product assertion was unsafe.
- Some workspace, notification and alert controls were not functional.
- The project did not yet have adequate automated tests, lint coverage, backend authentication or database-level access controls.

The review separated functional behaviour from presentation: a screen could look complete while its underlying values or controls were misleading. The follow-up work included correcting modal state handling, making the detail-to-edit transition atomic, and addressing portal, stacking, and focus behaviour. Inventory exports were also added in TXT, CSV and JSON formats.

**Verification recorded at the time:** `npx tsc --noEmit` and `npm run build` passed. `npx oxfmt --check` still reported formatting differences in five files. That formatting check was not described as passed.

## Example 2 — Challenging assumptions about persisted demo data

The project audit and follow-up review exposed a mismatch between the intended first-run experience and the existing browser-persisted demo data. The user-facing requirement was for a genuinely empty starting workspace: no seeded products, categories, inventory, movements, or reports.

The review identified that removing seed data alone would not be enough if older records remained in `localStorage`. The implementation direction therefore included clearing or versioning the persisted demo state, so an existing browser session would not silently repopulate the old sample inventory.

**Evaluation principle:** check both the initial data source and previously persisted state; changing one does not necessarily correct the other.

## Example 3 — Reviewing database permissions and concurrency assumptions

During the move towards Supabase-backed functionality, I reviewed AI-generated SQL and implementation proposals for category permissions and workspace access.

A proposed permission implementation needed additional safeguards. The review identified:

- Active workspace membership needed to be checked rather than relying only on the presence of a membership record.
- A NULL actor or role must fail closed rather than accidentally pass a comparison.
- Related permission-changing operations needed a shared locking strategy to reduce concurrency gaps.
- Static inspection was not enough to claim that authenticated Row Level Security behaviour had been proven against a live database.

The implementation was refined to use explicit active-member filtering, null-safe role checks (`IS DISTINCT FROM`), and shared advisory locking. A subsequent stage recorded 10/10 checks for privilege restrictions, trigger behaviour, SECURITY DEFINER RPCs, and authenticated grants. Live role testing and a final rollback SQL test were still outstanding at that point.

**Evaluation principle:** distinguish what can be established by inspecting SQL and mocked checks from what requires execution against PostgreSQL with real authenticated roles.

## Review method

Across these examples, the review process was:

1. **Restate the requirement.** Identify the expected user and system behaviour before judging the generated solution.
2. **Inspect the actual code and data flow.** Check whether the proposal fits the current architecture rather than reviewing snippets in isolation.
3. **Look for failure paths.** Examine empty data, missing records, stale state, permission boundaries, concurrent operations, and failed requests.
4. **Challenge assumptions.** Separate a plausible explanation from behaviour that is supported by code or tests.
5. **Refine the implementation.** Turn findings into specific corrections or narrower implementation requirements.
6. **Verify at the right level.** Use type checks, builds, automated tests, SQL checks, and clearly state when live end-to-end verification remains outstanding.

## What this demonstrates

This work demonstrates practical evaluation of AI-assisted engineering output: identifying logical and data-quality defects, checking architectural compatibility, reviewing access-control assumptions, refining generated implementation plans, and distinguishing verified behaviour from untested claims.

**The principle:** AI-generated code is a proposal to inspect, not evidence that a feature is correct.
