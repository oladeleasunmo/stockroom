# AI-assisted engineering: reviewing generated code and implementation plans

**Project:** Stockroom — inventory management application  
**Focus:** Human-led review of AI-assisted implementation work for logical correctness, architectural fit, security, and reliability.

## Context

I began using AI tools for software development in 2023. During Stockroom's development, I used Google AI Studio to explore the project, generate code and implementation plans, and produce technical handovers. I then used ChatGPT as a second-stage review partner: I brought generated output and proposed changes into the conversation, asked it to challenge assumptions and inspect likely failure paths, and used that critique to guide the next round of work.

This was a collaborative AI-assisted workflow, not a claim that I independently produced every finding or conducted a formal model evaluation. My role was to direct the work, compare suggestions with the product's requirements and existing code, question or correct the proposed logic, decide which changes were appropriate, and work through implementation and verification. The examples below show the kinds of engineering issues the workflow addressed.

## Example 1 — Checking an AI-generated project audit against product behaviour

An AI Studio audit described the application and proposed areas for improvement. In the follow-up review, I used a second AI critique to test those observations against the intended product behaviour and the implementation. The review process surfaced issues beyond visual polish:

- A trend chart was presenting fabricated trend information rather than deriving it from reliable underlying data.
- Low-stock logic was not consistent across the application.
- Empty or malformed values could lead to NaN behaviour.
- A missing-product assertion was unsafe.
- Some workspace, notification and alert controls were not functional.
- The project did not yet have adequate automated tests, lint coverage, backend authentication or database-level access controls.

I used the findings to guide implementation decisions and follow-up work, including correcting modal state handling, making the detail-to-edit transition atomic, and addressing portal, stacking, and focus behaviour. Inventory exports were also added in TXT, CSV and JSON formats.

**Verification recorded at the time:** `npx tsc --noEmit` and `npm run build` passed. `npx oxfmt --check` still reported formatting differences in five files. That formatting check was not described as passed.

## Example 2 — Challenging assumptions about persisted demo data

The project audit and follow-up review exposed a mismatch between the intended first-run experience and the existing browser-persisted demo data. The user-facing requirement was for a genuinely empty starting workspace: no seeded products, categories, inventory, movements, or reports.

The review highlighted that removing seed data alone would not be enough if older records remained in `localStorage`. I used that finding to guide the implementation direction: clear or version persisted demo state so an existing browser session would not silently repopulate old sample inventory.

**Evaluation principle:** check both the initial data source and previously persisted state; changing one does not necessarily correct the other.

## Example 3 — Reviewing database permissions and concurrency assumptions

During the move towards Supabase-backed functionality, I used AI-assisted review to examine SQL and implementation proposals for category permissions and workspace access. The review highlighted several safeguards that needed to be addressed:

- Active workspace membership needed to be checked rather than relying only on the presence of a membership record.
- A NULL actor or role must fail closed rather than accidentally pass a comparison.
- Related permission-changing operations needed a shared locking strategy to reduce concurrency gaps.
- Static inspection was not enough to claim that authenticated Row Level Security behaviour had been proven against a live database.

I worked through the proposed changes and refined the implementation direction around explicit active-member filtering, null-safe role checks (`IS DISTINCT FROM`), and shared advisory locking. A subsequent stage recorded 10/10 checks for privilege restrictions, trigger behaviour, SECURITY DEFINER RPCs, and authenticated grants. Live role testing and a final rollback SQL test were still outstanding at that point.

**Evaluation principle:** distinguish what can be established by inspecting SQL and mocked checks from what requires execution against PostgreSQL with real authenticated roles.

## Review and implementation approach

The workflow combined AI-generated suggestions with human direction and engineering judgement:

1. **Set the requirement.** Establish the expected user and system behaviour before accepting a generated solution.
2. **Use AI for critique.** Ask a second-stage review to challenge generated plans, inspect code paths, and identify possible edge cases.
3. **Check the project context.** Compare suggestions with the actual implementation, data flow, and existing architecture.
4. **Question and correct.** Reject unsupported assumptions, clarify intended behaviour, and refine the implementation direction.
5. **Work through changes.** Apply or adapt the relevant corrections rather than treating generated output as authoritative.
6. **Verify proportionately.** Use type checks, builds, automated tests and SQL checks, while recording when live end-to-end verification remains outstanding.

## What this demonstrates

This project demonstrates practical experience working critically with AI-assisted software development: directing AI tools, using a second-stage critique to challenge generated output, tracing logic and data flow, recognising data-quality and access-control risks, refining implementation decisions, and distinguishing verified behaviour from assumptions that still need testing.

It is a project-based engineering case study, not a formal benchmark of AI models or a claim of professional model-evaluation employment.

**Principle:** AI-generated code is a proposal to inspect, not evidence that a feature is correct.
