# Phase 3: Change Engine, Manual Editing & Lite Import - Context

**Gathered:** 2026-11-27
**Status:** Ready for planning

<domain>
## Phase Boundary

Editors build and maintain a roadmap in the SaaS browser UI (deliverables, groups, milestone dates, dependencies), and any user with editor rights can bring in an existing Lite `config.js` as a new roadmap. Every roadmap write (manual edit, drag, undo, import) goes through one validated, role-checked change path: a pure `applyOps` in `packages/core` and a single API change engine that persists its resolved mutations under RLS. Requirements: EDIT-01..08, IMP-01, IMP-02.

Not in this phase: AI proposals (Phase 5), onboarding empty state (Phase 6), workflow editing, workspace settings UI for labels/dashboard text, export back to Lite `config.js` (v2 EDX-02).

</domain>

<decisions>
## Implementation Decisions

### Already decided (carried forward, not re-discussed)
- Groups are a first-class table (PROJECT.md Key Decision). `workspaces.settings.group_order` gives way to an ordering column on the groups table.
- Dependency cycles are rejected at milestone granularity (PROJECT.md Key Decision).
- One change engine: ops are interpreted only by a pure `applyOps(model, ops)` in core (runs in the API authoritatively and in the browser for preview); the API writes the resolved mutations in one tenant transaction. Manual CRUD endpoints are thin wrappers over a change set (research ARCHITECTURE.md Decision 2). The op vocabulary there (`task.*`, `milestone.set`, `dependency.add/remove`, `group.*`) is the starting point; planning adds `group.create`/`group.delete` and anything else these decisions require. The vocabulary must be fixed in this phase because Phase 5 prompts depend on it. — **Reversibility:** costly — Phase 5 AI prompts, proposal storage and evals are built on the op schema.
- Import never executes the file: `acorn` literal-only evaluation, no `eval`/`vm`/`new Function`, and a malicious-fixture test (ROADMAP notes). Do not copy the removed `generate-config-seed.mjs` approach.
- The Lite area stays pixel-identical (Phase 2 D-02, D-08). Edit affordances must not change what the parity suite renders. The Phase 2 project modals (`ProjectFormModal`, `DeleteProjectModal`, `ProjectsDialog`) are interim and are replaced here (Phase 2 D-03).
- ISO `YYYY-MM-DD` dates at the API, DD/MM/YYYY only at the core edge (Phase 1 D-15, Phase 2 D-15).

### Editing surface
- **D-01:** For editors, clicking a deliverable's row name or its Gantt bar opens the edit side panel. This adds no visible markup to the Lite area (behavior only), so parity holds. Group-header click (collapse) and the dependency icon (graph) keep their Lite behavior.
- **D-02:** "Add deliverable" and "Add group" are buttons in the SaaS header (outside the Lite area). Add deliverable opens an empty side panel with a group picker. No inline "+" inside the Lite area.
- **D-03:** The side panel saves explicitly: the panel collects edits (name, group, flags, tags, link, milestone dates, dependencies) and Save sends them as one change set; Cancel discards. One validation pass and one undo entry per save.
- **D-04:** Viewers get the pure Lite view: no add/import buttons, clicking rows or bars does nothing beyond Lite behavior, and a small "View only" badge in the SaaS header. The API independently rejects viewer writes with 403 (EDIT-08).
- **D-05:** Group rename, reorder and delete are reached from the SaaS chrome (for example a groups manager opened from the header). Exact UI is Claude's discretion, within D-02's rule of no new markup in the Lite area.

### Drag & dependency picker
- **D-06:** Dragging moves a single milestone marker, snapping to whole days, with a live date tooltip. Release saves one `milestone.set` change with an undo toast. Other milestones never move (no cascades; out of scope per REQUIREMENTS.md).
- **D-07:** Milestone dates may fall out of workflow order (for example A2 before A1), matching Lite, which does not reject this. The panel and the drag tooltip show a non-blocking warning. Drag does not clamp. `applyOps` treats this as a warning, not an error, so any config Lite accepts stays importable and editable.
- **D-08:** The dependency picker selects a blocking task by searchable name, with optional "from milestone" and "to milestone" selects that default to Lite's semantics (null = blocker's last milestone → blocked task's first milestone). This covers both Lite dependency forms (string and `{ task, from, to }`).
- **D-09:** A cycle is reported inline in the picker, naming the loop at milestone level (for example "Would create a loop: A (M3) → B (M1) → A"), and Save stays blocked until it is removed. The API returns the same error with a machine code (for example `code: 'CYCLE'`) as the authoritative check.

### Conflicts & undo
- **D-10:** Concurrency is detected per item: each changed row (deliverable, group) carries the version or `updated_at` the client loaded, and a mismatch fails the whole change set. Editors on different deliverables don't block each other. Writes still serialize per workspace (for example `SELECT … FOR UPDATE` on the workspace row). No workspace-wide revision is required for manual edits. Phase 5 AI staleness uses the proposal diff-hash approach from research, which doesn't depend on a workspace revision. — **Reversibility:** costly — the version field becomes part of every write request the app and Phase 5 send.
- **D-11:** On conflict (409 with a conflict code), the side panel stays open with the user's edits visible and shows a banner: "Someone else changed this deliverable. Refresh to see their version", with a Refresh button. Nothing is overwritten. Refresh discards the local edits.
- **D-12:** Undo covers the last change only: after each save, drag or delete, a toast offers "Undo" for about 10 seconds. Undo sends the inverse change set through the same engine with the same conflict check. If the item changed since, undo is refused with the refresh message. No multi-step undo stack.
- **D-13:** Undoing a deliverable delete fully restores it: the deliverable, its milestones, and both its inbound and outbound dependencies, from data captured at delete time. Restored rows may get new IDs (no soft delete, no ID preservation requirement).

### Groups & names
- **D-14:** Deleting a non-empty group moves its deliverables to ungrouped, after a confirm that says "N deliverables will become ungrouped". Undo restores the group and memberships.
- **D-15:** A deliverable may have no group, as in Lite (rendered in core's ungrouped section). "No group" is stored as NULL, never `''`. This fixes the Phase 2 review finding "blank group stored as ''".
- **D-16:** Task names stay unique per workspace (keep `UNIQUE (workspace_id, name)`, case handling at planner discretion). Lite dependencies reference tasks by name, so duplicates would break import and dependency resolution. A duplicate is a validation error in the panel, the change engine and import.

### Lite import
- **D-17:** Import always creates a new workspace (IMP-02). It never replaces or merges into an existing one. The workspace name defaults to `DASHBOARD_TEXT`'s title or the file name and is editable in the preview. Re-importing makes another workspace. The entry point is an "Import Lite config" button in the SaaS header for editors.
- **D-18:** Lite display config maps onto existing workspace columns: `WORKFLOW` → `workflow_definition`, `ENTITY_LABELS` → `entity_labels`, `DASHBOARD_TEXT` → `dashboard_text`, `TIMELINE.START_MONTH`/`END_MONTH` and `NON_FILTERABLE_GROUPS` → `settings`, `GROUP_ORDER` → the groups table order. `TIMELINE.TODAY` is not stored (SaaS uses the real date). `apiToRoadmap` reads these columns and falls back to core defaults. No settings-editing UI in this phase. This resolves Phase 2 D-04's open question. — **Reversibility:** costly — the stored JSONB shapes become the contract that the adapter, import and Phase 6 generation write to.
- **D-19:** Validation severity matches Lite: JSON schema (`schema/config.schema.json`) plus `validateConfig` errors block confirm, and so does non-literal syntax (identifiers, calls, spreads, functions) and duplicate deliverable names. The report shows the location (line or config path). Warnings (for example a `GROUP_ORDER` entry with no deliverables) are listed but do not block.
- **D-20:** The server parses the upload (acorn literal-only, size-limited) and returns the parsed model plus the validation report. The preview shows the report (errors, warnings, counts of deliverables, groups and dependencies) and the full Lite-identical roadmap rendered in the browser from that model before anything is saved. Confirm creates the workspace and all rows in one transaction through the change engine (for example `modelToOps` → `applyOps`).
- **D-21:** "Renders identically to Lite" (IMP-02) is verified with a frozen "today" on both sides, because `TODAY` isn't imported (D-18). It reuses the Phase 2 parity harness approach (Lite as the oracle, no committed baselines).

### Resolved at planning (2026-11-28, from 03-RESEARCH.md open questions)
- **D-22:** The v1 op vocabulary is RESEARCH.md Pattern 2 as written: `group.create/rename/move/delete`, `task.create/update/delete`, `milestone.set`, `dependency.add/remove`. New entities are referenced by `ref`, and clients never choose ids. Dependency fields are `task` (blocked) / `dependsOn` / `fromMilestone` / `toMilestone`. The request body is `{ ops, expected }`, with per-item versions. Later phases add ops; they never change these. — **Reversibility:** costly (Phase 5 prompts and proposal storage).
- **D-23:** The project REST write routes (`POST /workspaces/:id/projects`, `PATCH/DELETE /projects/:id`) are removed, not kept as thin wrappers. The only write path is `POST /workspaces/:workspaceId/changesets`, plus the import routes; the GETs stay. This supersedes the "thin wrappers" wording above.
- **D-24:** Lite import handles bad dependency data by warning and skipping. A dependency on an unknown task or unknown milestone key, or a self-dependency, is skipped with a warning; only the offending edge is dropped. A pre-existing dependency cycle is imported as-is with a warning, because the engine rejects only *new* cycles. An impossible calendar date (for example `31/04/2026`) is a blocking import error that names the config path.
- **D-25:** When an edit sets a milestone date outside the workspace's stored `settings` timeline range, the engine widens `start_month`/`end_month` so the date is visible. This happens on edit only, never on import.

### Claude's Discretion
- Exact op names and payload shapes beyond the research starting point, the `resolved` mutation format, and how the browser and API share the op JSON schema.
- Version field choice (`updated_at` vs an integer `version` column) and which entities carry one (groups, projects; milestones and dependencies may ride on their project's version).
- Error code names (`CONFLICT`, `CYCLE`, `DUPLICATE_NAME`, …) as additive `code` fields on the `{ error, message }` shape.
- Side panel layout, groups-manager UI, toast component, delete confirm wording, and drag hit-target sizes, within the parity rule.
- How undo's inverse change set is built (from `applyOps` before-state or from the delete-time snapshot) and where it lives on the client.
- Whether `audit_events` gets a `change_set_id` now (research suggests it for Phase 5 undo).
- Moving `validateConfig` from `js/core/configValidator.js` into `packages/core` so the API import can use it, keeping Lite as a thin binding.
- Upload size limits and whether `.json` uploads are also accepted.
- Triage of the open Phase 2 review findings (WR-01..WR-09) that this phase's wider inputs touch. Fix the ones on the new write paths.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Scope and requirements
- `.planning/ROADMAP.md` §"Phase 3" — goal, success criteria, research flag (ops vocabulary, revision concurrency, duplicate names, acorn, where display config lives), notes (no `eval`/`vm`/`new Function`, malicious-fixture test)
- `.planning/REQUIREMENTS.md` — EDIT-01..08, IMP-01, IMP-02; Out of Scope (no cascades, no real-time co-editing)
- `.planning/PROJECT.md` — Core Value, constraints (RLS, `request.dbClient`, AI and manual writes share checks), Key Decisions (groups table, milestone-level cycles)

### Prior decisions
- `.planning/phases/01-tenant-security-foundation/01-CONTEXT.md` — D-12 `NO_ORG` code shape, D-13 org resolution, D-15 ISO date contract
- `.planning/phases/02-shared-core-lite-identical-view/02-CONTEXT.md` — D-01/D-02 parity area, D-03 interim modals, D-04 display-config defaults, D-10 parity harness, D-15 `apiToRoadmap`
- `.planning/phases/02-shared-core-lite-identical-view/02-REVIEW-DISPOSITION.md` — open WR-01..WR-09 findings (PATCH 409 race, blank group `''`, unbounded ranges, escaping)
- `.planning/phases/02-shared-core-lite-identical-view/deferred-items.md` — CSV formula injection (deferred)

### Research
- `.planning/research/ARCHITECTURE.md` — Decision 2 (change-set engine, op vocabulary, layering, apply algorithm), import section (acorn literal-only, `fromLiteConfig`, `modelToOps`, V7/V9/V12 mapping), roadmap model shape
- `.planning/research/SUMMARY.md` — phase rationale, pitfalls (executing uploaded config.js), open questions (group modeling, duplicate names)
- `.planning/research/PITFALLS.md`, `.planning/research/STACK.md` — acorn version, ajv, literal-only evaluator details

### Lite config contract
- `schema/config.schema.json` — config schema (dependency string/object forms, milestones, GROUP_ORDER, NON_FILTERABLE_GROUPS)
- `docs/config-reference.md` — Lite config reference
- `js/core/configValidator.js` — `validateConfig` errors and warnings that import must match
- `js/config_base.js`, `tests/fixtures/config.minimal.js`, `tests/fixtures/config.complex.js` — import fixtures (complex uses `{ task, from, to }` dependencies)
- `packages/api/src/db/migrations/V7__seed_projects_from_config.sql`, `V9__backfill_workspace_workflows.sql`, `V12__backfill_group_order.sql` — now no-op stubs; see git history before Phase 1 for the reference mapping of config → columns

### Codebase maps
- `.planning/codebase/ARCHITECTURE.md`, `.planning/codebase/CONVENTIONS.md`, `.planning/codebase/CONCERNS.md`

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `packages/core/src/adapter.js` (`apiToRoadmap`, `deriveTimelineRange`): already reads `workspace.settings.start_month/end_month/group_order` and falls back to defaults. Extend it for the groups table and the D-18 columns.
- `packages/core/src/dependencies.js` (`normalizeDependency`, `getDependencyGraph`, inbound/outbound helpers): Lite's dependency semantics (null from/to = last/first milestone). Basis for milestone-level cycle detection in `applyOps`.
- `packages/core/src/workflow.js` (`getFirstMilestoneKey`, `getLastMilestoneKey`, `getMilestoneDate`): workflow-order helpers for the D-07 warning and default dependency endpoints.
- `packages/core/src/timelineModel.js`: already models ungrouped sections (D-15).
- `packages/api/src/routes/projects.js`: existing POST/PATCH/DELETE with a 409 path; becomes a thin wrapper over the change engine or is replaced.
- `packages/app/src/hooks/useProjectMutations.ts`, `useRole.ts`: mutation and role patterns for the panel and viewer gating.
- `packages/app/src/components/layout/SaasHeader.tsx`: home for Add deliverable / Add group / Import / View only badge.
- `packages/app/src/components/lite/LiteTimelineGrid.tsx`: already adds button semantics to Lite's click targets; the place to wire row and bar clicks and milestone drag.
- Root `ajv` devDependency and `schema/config.schema.json` for import validation; `acorn` still has to be added (to the API).

### Established Patterns
- Error body `{ error, message }` plus additive `code` (Phase 1 D-12).
- Handlers use `request.dbClient` inside the per-request tenant transaction; `fastify.requireRole('editor')` for writes.
- New migrations take the next free `V` number (V14+); never edit applied ones.
- The parity suite renders SaaS from stubbed API responses through `apiToRoadmap`. Any new edit markup or listeners must not change those screenshots.
- `audit_trigger_function` records row changes with `app.current_user_id`.

### Integration Points
- New migration(s): groups table (with order), `projects.group_id` replacing `group_name`, version columns, possibly `audit_events.change_set_id`; tighten RLS policies and the cross-tenant route matrix for every new endpoint.
- New API surface: a change-set endpoint (for example `POST /workspaces/:id/changesets`), import parse/preview and confirm endpoints, and a workspace snapshot read that includes groups.
- `packages/app/src/pages/DashboardPage.tsx`: side panel, toast and import preview mount points.
- Phase 1 cross-tenant matrix and RLS catalog tests must cover the new tables and routes.

</code_context>

<specifics>
## Specific Ideas

- Cycle message names the loop with milestone keys, for example "Would create a loop: A (M3) → B (M1) → A".
- Conflict banner text: "Someone else changed this deliverable. Refresh to see their version."
- Group delete confirm: "N deliverables will become ungrouped."
- The viewer badge reads "View only".

</specifics>

<deferred>
## Deferred Ideas

- Workspace settings editor for `ENTITY_LABELS` / `DASHBOARD_TEXT` / workflow: a new capability, a later phase.
- Import that replaces or re-syncs an existing workspace: not in v1.
- Multi-step undo stack / history: not in v1 (Phase 5 adds undo of an AI change set as one unit).
- Dragging a whole bar to shift all milestones: not chosen for v1.

</deferred>

---

*Phase: 03-change-engine-manual-editing-lite-import*
*Context gathered: 2026-11-27*
