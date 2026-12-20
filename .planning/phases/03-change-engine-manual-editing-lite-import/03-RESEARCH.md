# Phase 3: Change Engine, Manual Editing & Lite Import - Research

**Researched:** 2026-11-28
**Domain:** one validated, role-checked write path for roadmap content (pure ops reducer in `packages/core`, transactional change engine in `packages/api`), React editing UI over the Lite-identical area, and safe (never-executed) Lite `config.js` import
**Confidence:** HIGH on repo-grounded findings and the op/cycle/import design; MEDIUM on UI interaction details (drag, popover) that no automated test in this repo exercises yet

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### Already decided (carried forward, not re-discussed)
- Groups are a first-class table (PROJECT.md Key Decision). `workspaces.settings.group_order` gives way to an ordering column on the groups table.
- Dependency cycles are rejected at milestone granularity (PROJECT.md Key Decision).
- One change engine: ops are interpreted only by a pure `applyOps(model, ops)` in core (runs in the API authoritatively and in the browser for preview); the API writes the resolved mutations in one tenant transaction. Manual CRUD endpoints are thin wrappers over a change set (research ARCHITECTURE.md Decision 2). The op vocabulary there (`task.*`, `milestone.set`, `dependency.add/remove`, `group.*`) is the starting point; planning adds `group.create`/`group.delete` and anything else these decisions require. The vocabulary must be fixed in this phase because Phase 5 prompts depend on it. — **Reversibility:** costly — Phase 5 AI prompts, proposal storage and evals are built on the op schema.
- Import never executes the file: `acorn` literal-only evaluation, no `eval`/`vm`/`new Function`, and a malicious-fixture test (ROADMAP notes). Do not copy the removed `generate-config-seed.mjs` approach.
- The Lite area stays pixel-identical (Phase 2 D-02, D-08). Edit affordances must not change what the parity suite renders. The Phase 2 project modals (`ProjectFormModal`, `DeleteProjectModal`, `ProjectsDialog`) are interim and are replaced here (Phase 2 D-03).
- ISO `YYYY-MM-DD` dates at the API, DD/MM/YYYY only at the core edge (Phase 1 D-15, Phase 2 D-15).

#### Editing surface
- **D-01:** For editors, clicking a deliverable's row name or its Gantt bar opens the edit side panel. This adds no visible markup to the Lite area (behavior only), so parity holds. Group-header click (collapse) and the dependency icon (graph) keep their Lite behavior.
- **D-02:** "Add deliverable" and "Add group" are buttons in the SaaS header (outside the Lite area). Add deliverable opens an empty side panel with a group picker. No inline "+" inside the Lite area.
- **D-03:** The side panel saves explicitly: the panel collects edits (name, group, flags, tags, link, milestone dates, dependencies) and Save sends them as one change set; Cancel discards. One validation pass and one undo entry per save.
- **D-04:** Viewers get the pure Lite view: no add/import buttons, clicking rows or bars does nothing beyond Lite behavior, and a small "View only" badge in the SaaS header. The API independently rejects viewer writes with 403 (EDIT-08).
- **D-05:** Group rename, reorder and delete are reached from the SaaS chrome (for example a groups manager opened from the header). Exact UI is Claude's discretion, within D-02's rule of no new markup in the Lite area.

#### Drag & dependency picker
- **D-06:** Dragging moves a single milestone marker, snapping to whole days, with a live date tooltip. Release saves one `milestone.set` change with an undo toast. Other milestones never move (no cascades; out of scope per REQUIREMENTS.md).
- **D-07:** Milestone dates may fall out of workflow order (for example A2 before A1), matching Lite, which does not reject this. The panel and the drag tooltip show a non-blocking warning. Drag does not clamp. `applyOps` treats this as a warning, not an error, so any config Lite accepts stays importable and editable.
- **D-08:** The dependency picker selects a blocking task by searchable name, with optional "from milestone" and "to milestone" selects that default to Lite's semantics (null = blocker's last milestone → blocked task's first milestone). This covers both Lite dependency forms (string and `{ task, from, to }`).
- **D-09:** A cycle is reported inline in the picker, naming the loop at milestone level (for example "Would create a loop: A (M3) → B (M1) → A"), and Save stays blocked until it is removed. The API returns the same error with a machine code (for example `code: 'CYCLE'`) as the authoritative check.

#### Conflicts & undo
- **D-10:** Concurrency is detected per item: each changed row (deliverable, group) carries the version or `updated_at` the client loaded, and a mismatch fails the whole change set. Editors on different deliverables don't block each other. Writes still serialize per workspace (for example `SELECT … FOR UPDATE` on the workspace row). No workspace-wide revision is required for manual edits. Phase 5 AI staleness uses the proposal diff-hash approach from research, which doesn't depend on a workspace revision. — **Reversibility:** costly — the version field becomes part of every write request the app and Phase 5 send.
- **D-11:** On conflict (409 with a conflict code), the side panel stays open with the user's edits visible and shows a banner: "Someone else changed this deliverable. Refresh to see their version", with a Refresh button. Nothing is overwritten. Refresh discards the local edits.
- **D-12:** Undo covers the last change only: after each save, drag or delete, a toast offers "Undo" for about 10 seconds. Undo sends the inverse change set through the same engine with the same conflict check. If the item changed since, undo is refused with the refresh message. No multi-step undo stack.
- **D-13:** Undoing a deliverable delete fully restores it: the deliverable, its milestones, and both its inbound and outbound dependencies, from data captured at delete time. Restored rows may get new IDs (no soft delete, no ID preservation requirement).

#### Groups & names
- **D-14:** Deleting a non-empty group moves its deliverables to ungrouped, after a confirm that says "N deliverables will become ungrouped". Undo restores the group and memberships.
- **D-15:** A deliverable may have no group, as in Lite (rendered in core's ungrouped section). "No group" is stored as NULL, never `''`. This fixes the Phase 2 review finding "blank group stored as ''".
- **D-16:** Task names stay unique per workspace (keep `UNIQUE (workspace_id, name)`, case handling at planner discretion). Lite dependencies reference tasks by name, so duplicates would break import and dependency resolution. A duplicate is a validation error in the panel, the change engine and import.

#### Lite import
- **D-17:** Import always creates a new workspace (IMP-02). It never replaces or merges into an existing one. The workspace name defaults to `DASHBOARD_TEXT`'s title or the file name and is editable in the preview. Re-importing makes another workspace. The entry point is an "Import Lite config" button in the SaaS header for editors.
- **D-18:** Lite display config maps onto existing workspace columns: `WORKFLOW` → `workflow_definition`, `ENTITY_LABELS` → `entity_labels`, `DASHBOARD_TEXT` → `dashboard_text`, `TIMELINE.START_MONTH`/`END_MONTH` and `NON_FILTERABLE_GROUPS` → `settings`, `GROUP_ORDER` → the groups table order. `TIMELINE.TODAY` is not stored (SaaS uses the real date). `apiToRoadmap` reads these columns and falls back to core defaults. No settings-editing UI in this phase. This resolves Phase 2 D-04's open question. — **Reversibility:** costly — the stored JSONB shapes become the contract that the adapter, import and Phase 6 generation write to.
- **D-19:** Validation severity matches Lite: JSON schema (`schema/config.schema.json`) plus `validateConfig` errors block confirm, and so does non-literal syntax (identifiers, calls, spreads, functions) and duplicate deliverable names. The report shows the location (line or config path). Warnings (for example a `GROUP_ORDER` entry with no deliverables) are listed but do not block.
- **D-20:** The server parses the upload (acorn literal-only, size-limited) and returns the parsed model plus the validation report. The preview shows the report (errors, warnings, counts of deliverables, groups and dependencies) and the full Lite-identical roadmap rendered in the browser from that model before anything is saved. Confirm creates the workspace and all rows in one transaction through the change engine (for example `modelToOps` → `applyOps`).
- **D-21:** "Renders identically to Lite" (IMP-02) is verified with a frozen "today" on both sides, because `TODAY` isn't imported (D-18). It reuses the Phase 2 parity harness approach (Lite as the oracle, no committed baselines).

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

### Deferred Ideas (OUT OF SCOPE)
- Workspace settings editor for `ENTITY_LABELS` / `DASHBOARD_TEXT` / workflow: a new capability, a later phase.
- Import that replaces or re-syncs an existing workspace: not in v1.
- Multi-step undo stack / history: not in v1 (Phase 5 adds undo of an AI change set as one unit).
- Dragging a whole bar to shift all milestones: not chosen for v1.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| EDIT-01 | Create, edit and delete deliverables in a side panel | Ops `task.create/update/delete`; one `POST /workspaces/:id/changesets`; `DeliverablePanel` draft-then-save (D-03); name to id map from the GET payload |
| EDIT-02 | Create, rename, reorder, delete groups (first-class table) | V14 `groups` table + `projects.group_id`; ops `group.create/rename/move/delete`; `GroupsDialog`; `settings.non_filterable_groups` upkeep on rename/delete |
| EDIT-03 | Set and change milestone dates per workflow step | `milestone.set` + `task.create.milestones`; ISO `date` validation 2000..2100; `MILESTONE_ORDER` warning only |
| EDIT-04 | Dependency picker; cycles rejected at milestone granularity | `dependency.add/remove`; milestone-node graph with intra-task chain edges (Pattern 3); `CYCLE` error with `loop[]`; one `formatCycleMessage` shared by browser and API |
| EDIT-05 | Drag milestone dates on the timeline | core `positionToDate` (inverse of `calculatePosition`); marker `key` added to core markers; imperative drag + optimistic `applyOps`; one `milestone.set` |
| EDIT-06 | Undo a delete or edit from a toast | `applyOps` returns `inverse` (ops + expected versions); engine returns it; client keeps the last one for 10 s; same engine, same version check |
| EDIT-07 | Concurrent edit conflict detected, no silent overwrite | integer `version` per project and group, `expected` map on every change set, workspace-row `FOR UPDATE`, 409 `CONFLICT` |
| EDIT-08 | Viewers read-only; API rejects their writes | `data-editable` only for `useRole().can('editor')`; `fastify.requireRole('editor')` on every new write route; tenant matrix entries |
| IMP-01 | Upload `config.js`, preview + validation report, never executed | `POST /imports/lite/preview`: acorn literal-only evaluator, ajv schema + core `validateConfig`, location map; malicious-fixture test |
| IMP-02 | Confirm creates a new roadmap that renders identically to Lite | `fromLiteConfig` → `modelToOps` → `applyOps(empty)` → same payload and `apiToRoadmap` path for preview and saved data; frozen-today parity |
</phase_requirements>

## Project Constraints (from CLAUDE.md)

Extracted from `./CLAUDE.md`, `./AGENTS.md` and `./.claude/CLAUDE.md`. Treat as locked; the codebase maps and the `.claude/CLAUDE.md` descriptions of `packages/app/src/lib` are stale (Phase 2 deleted that directory and the old app components).

- All changes go through a PR from a branch; never commit to `main`. Commit subjects are `type(scope): summary`.
- Never commit `js/config.js` or any `js/config_*.js` except `js/config_base.js`; never commit `.env` or `.webui_secret_key`.
- API handlers use `request.dbClient`; never open a connection from `pool` (RLS session vars would be missing). Tenant isolation through RLS is mandatory; AI-proposed and manual changes share the same RLS and role checks.
- Roles `viewer < editor < admin`, enforced with `fastify.requireRole('editor')`. Error body shape is `{ error, message }` plus an additive `code`.
- `js/core/` and `packages/core` are pure (no DOM, no state access). Lite and the app share logic from `@roadmapsnap/core`; fix logic once there.
- Lite state changes trigger a full `renderRoadmap()`; Lite UI never patches the DOM. Lite must stay backend-free and `npm test`, `npm run validate`, `npm run build` must stay green (root CI uses the light install, so core tests cannot import app/API dependencies).
- New migrations take the next free `V` number (V14+); never edit an applied one.
- Style: Lite 4 spaces; API 2 spaces, semicolons, single quotes; app 2 spaces, no semicolons, single quotes; app strict TS (`noUnusedLocals`, `noUnusedParameters`).
- Both products set `[data-theme]` on `<html>` and consume all theme CSS from `packages/tokens`; no hardcoded colors that exist as tokens.
- GSD workflow enforcement: repo edits go through a GSD command.

## Summary

The phase is one pipeline with two ends. Every roadmap write (panel save, drag, undo, group action, import, later AI) becomes a **change set** `{ ops, expected }`. A pure reducer `applyOps` in `packages/core` validates it and returns the next model, the resolved row mutations, warnings, errors, the touched entities and an **inverse** change set. The browser runs it for the cycle check, the out-of-order warning and the optimistic drag; the API runs it authoritatively inside the per-request tenant transaction, locks the workspace row, checks `expected` versions, writes only the resolved mutations, bumps each touched entity's `version` once, and returns versions plus the inverse (used by the undo toast). Import is the same pipeline with an empty model: an acorn literal-only parse yields a Lite config, core `fromLiteConfig` + `modelToOps` turn it into ops, and `applyOps` against an empty model yields the exact payload the GET endpoint would return after saving, so the preview and the saved workspace share one adapter path (`apiToRoadmap`). That shared path is what makes IMP-02 testable.

Six findings change the plan and are not in CONTEXT.md. (1) **The API image and CI do not ship `packages/core`** (`.dockerignore` allowlists only `packages/api/src` and manifests; `api-ci.yml` has a `paths` filter that ignores `packages/core/**`), so wiring core into the API needs Dockerfile, `.dockerignore`, `package.json` and workflow edits. (2) **Dependency order is not persisted** (`dependencies` has no ordering column and the GET query has no `ORDER BY`), so imported dependency order, tooltips and arrow stacking would be nondeterministic; add a `position` column. (3) **Group order and group existence change what the adapter must emit** (`GROUP_ORDER`, `NON_FILTERABLE_GROUPS`); import must persist the order Lite actually renders (GROUP_ORDER first, then alphabetical via `localeCompare`), and `NON_FILTERABLE_GROUPS` (stored by name in `settings`) must be maintained on group rename/delete. (4) **`CREATE OR REPLACE FUNCTION` clears the pinned `search_path`** (verified on Postgres 16), so changing `audit_trigger_function` to record a `change_set_id` must re-run `ALTER FUNCTION ... SET search_path`, or `rls-catalog.test.js` fails and a SECURITY DEFINER function loses its pin. (5) **Core's purity and barrel guards only scan flat `packages/core/src/*.js`**; new modules must stay flat and be added to `EXPECTED_MODULES`, and the validator moved out of Lite must not re-export names that already exist (`parseMonthYear`, `parseDDMMYYYY`, `getDependencyTaskName`). (6) **Markers carry no milestone key and collapse when closer than 2 percent**, so drag needs `key` added to `buildMilestoneMarkers` output (additive, but characterization tests change).

**Primary recommendation:** Build `applyOps` + the op vocabulary + `payloadToModel/modelToPayload` in core first (flat modules, full unit tests including inverse round-trips and cycle tables), then the V14/V15 migrations and `changeEngine` with the conflict/concurrency tests, then the import parser and `fromLiteConfig`, and only then the React surfaces on top of a stable `POST /workspaces/:id/changesets`; keep `packages/core` zero-dependency (acorn and ajv live in the API only).

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Op vocabulary, `applyOps`, cycle detection, name/date/link validation, inverse | `packages/core` (pure) | Browser (preview), API (authoritative) | Single semantics; runs on both sides; zero deps |
| Version check, workspace lock, row writes, audit stamping | API / Backend (`changeEngine`) | Database (RLS, FK, unique, triggers) | Only the server may decide persistence and conflicts |
| Authorization (editor writes, viewer 403) | API (`requireRole`) | Browser (hides affordances only) | UI gating is cosmetic; API is the enforcement point |
| Tenant isolation, per-workspace scoping of ids | Database (RLS) + engine snapshot scoping | API | RLS is org-wide; ids from another workspace of the same org must resolve to NOT_FOUND because the model is loaded per workspace |
| Lite config parsing (acorn), schema + semantic validation | API (`services/liteImport`) | Core (`validateConfig`, `fromLiteConfig`, pure) | Parser dependency must not enter core; file is never executed in browser or server |
| Import preview rendering | Browser (`LiteRoadmapView` read-only variant) | API (supplies payload) | Preview uses the same `apiToRoadmap` as saved data |
| Edit side panel, groups dialog, picker, toast, drag | Browser / Client | none | Presentation and local draft state |
| Optimistic drag state | Browser (TanStack Query cache) | API reconciles | Only the drag is optimistic (UI-SPEC) |
| Group order, non-filterable list, timeline range | Database (`groups.position`, `workspaces.settings`) | Core adapter | D-18 mapping |

## Standard Stack

### Core (already in the repo; no change)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `fastify` | `^5.0.0` | HTTP, route schemas | Existing. Default Ajv is `coerceTypes: 'array'`, `removeAdditional: true`, `useDefaults: true`, `allErrors: false` [CITED: fastify.dev/docs/latest/Reference/Validation-and-Serialization/] so op payloads must be validated by core, not by coercing route schemas |
| `pg` | `^8.13.0` | DB | Existing; DATE parsed as string (V1 types parser) |
| `@roadmapsnap/core` | workspace | pure logic | Existing; becomes an API dependency in this phase |
| `react` / `@tanstack/react-query` | 18.3 / 5.62 | UI, server state | Existing; mutations + `setQueryData` for the optimistic drag |
| `vitest` + `@testing-library/*` | 2.1 / 16 | app tests | Existing; jsdom lacks Popover API and likely `PointerEvent` (see Pitfalls) |
| `@playwright/test` (parity) | 1.64.1 pinned | Lite-vs-SaaS pixel parity | Existing harness; import preview and editor-role runs plug in |

### New (API only)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `acorn` | 8.19.0 (published 2026-10-05) | Parse `config.js` to an AST without executing it | Locked by CONTEXT; the reference JS parser; `parse` returns an AST, throws `SyntaxError` with `pos`/`loc`; `locations: true` adds `loc` to nodes [CITED: github.com/acornjs/acorn/tree/master/acorn] |
| `ajv` | `^8.18.0` (already a root devDependency) | Validate the parsed config against `schema/config.schema.json` | Same engine and options as `scripts/validate-config.mjs` (`{ allErrors: true, validateFormats: false }`); must be a real API `dependency` (the API image installs with `--omit=dev`) |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| JSON body `{ filename, source }` for upload | `@fastify/multipart` | Multipart adds a dependency and an upload surface; the file is text under a size cap, the browser reads it with `File.text()`. Use JSON; Phase 6 may add multipart for CSV/XLSX |
| Integer `version` | `updated_at` token | `timestamptz` has 1 microsecond resolution [CITED: postgresql.org/docs/16/datatype-datetime.html] but a JS `Date` has milliseconds, so a round-tripped `updated_at` cannot be compared exactly. Use an integer `version` |
| Hand-written ops validator in core | Ajv inside core | Core must have no `dependencies` key (guard in `packages/core/tests/purity.test.js`). Hand-write the validator and export a plain-object JSON Schema for Phase 5; test that both agree using ajv in API tests |
| Headless-UI / combobox library | Native `<dialog>`, Popover API, hand-written combobox | UI-SPEC: no new UI package |

**Installation:**
```bash
npm install acorn@8.19.0 ajv@^8.18.0 -w @roadmapsnap/api     # root lockfile only; never per-package installs
# and add "@roadmapsnap/core": "*" to packages/api/package.json dependencies (same form as packages/app)
```

**Version verification:** `npm view acorn version` returned 8.19.0 (modified 2026-10-05) and `gsd-tools query package-legitimacy check --ecosystem npm acorn ajv` returned `OK` for both (acorn 327,951,616 weekly downloads, repo github.com/acornjs/acorn, no postinstall; ajv 507,791,354 weekly downloads, repo github.com/ajv-validator/ajv, no postinstall) [VERIFIED: npm registry, gsd-tools package-legitimacy]. The acorn name comes from a locked CONTEXT decision, not from search.

## Package Legitimacy Audit

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| acorn | npm | mature (8.x line, latest 8.19.0 on 2026-10-05) | ~328M/wk | github.com/acornjs/acorn | OK | Approved |
| ajv | npm | mature (already a root devDependency) | ~508M/wk | github.com/ajv-validator/ajv | OK | Approved (promote to API `dependencies`) |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none
No new app-side or core-side package is recommended.

## Architecture Patterns

### System Architecture Diagram

```
 EDIT PATH                                                                  IMPORT PATH
 ---------                                                                  -----------
 Row name / bar / marker / header buttons / groups dialog / undo toast      Header "Import Lite config" (editor)
        |  (draft in panel; drag is local)                                         |  File.text() in browser (never run)
        v                                                                          v
 core.applyOps(model, ops, {newId})  <-- browser dry run: CYCLE, DUPLICATE_NAME,   POST /api/v1/imports/lite/preview {filename, source}
        |   warnings (MILESTONE_ORDER), optimistic drag state                       |  requireRole('editor'), bodyLimit
        v                                                                          v
 POST /api/v1/workspaces/:id/changesets  { ops, expected }              services/liteImport:
        |  authenticate -> setRequestContext (tenant tx) -> requireRole('editor')     acorn.parse(locations) -> literal-only evaluate (+ loc map)
        v                                                                             -> ajv(schema) + core.validateConfig (+ SaaS import checks)
 services/changeEngine (same tx, request.dbClient):                                   -> core.fromLiteConfig -> modelToOps
   1 SELECT workspace FOR UPDATE   (serialize writers per workspace)                  -> core.applyOps(emptyModel) -> modelToPayload
   2 load snapshot (groups, projects, milestones, deps) -> core.payloadToModel        v
   3 r = core.applyOps(model, ops, {newId: randomUUID})                         { preview: payload, report:{errors,warnings,counts}, suggestedName }
   4 errors -> 422 {code, errors[]}; expected != versions -> 409 CONFLICT; missing -> 404 NOT_FOUND
   5 write r.resolved (bulk), bump version once per touched entity, audit stamp          |  browser: apiToRoadmap(preview) -> LiteRoadmapView (read-only)
   6 reply { changeSetId, created{ref:id}, versions{id:n}, inverse{ops,expected}, warnings }   v
        |  (status >= 400 => context.js rolls the tenant tx back)                POST /api/v1/imports/lite { name, filename, source }
        v                                                                          |  server re-parses (client model is never trusted)
 client: invalidate ['workspace', id, 'projects']; keep `inverse` for the toast;   v
 Undo = POST the inverse through the same endpoint (same version check)             INSERT workspace (display config -> columns/settings) then same applyOps + write in ONE tx
                                                                                    -> 201 { workspace }; client selects it
```

### Recommended Project Structure

```
packages/core/src/                 # FLAT: purity.test.js only scans src/*.js
  ops.js                 # op names, limits, error/warning codes, OPS_JSON_SCHEMA, validateOps (hand-written)
  editModel.js           # payloadToModel / modelToPayload (id-keyed model <-> GET payload shape)
  applyOps.js            # reducer: next model, resolved, touched, inverse, warnings, errors
  cycles.js              # milestone-node graph, findLoop, formatCycleMessage
  liteImport.js          # fromLiteConfig, modelToOps, groupDisplayOrder (Lite order), import-only checks
  configValidator.js     # validateConfig moved from js/core (no window, no re-exported names)
  dates.js (+)           # liteToIso, isIsoDate (2000..2100); timeline.js (+) positionToDate
  (barrel index.js + EXPECTED_MODULES in tests/purity.test.js updated together)
packages/api/src/
  db/migrations/V14__groups.sql, V15__edit_columns.sql      # see Schema
  services/changeEngine.js           # lock, snapshot, check versions, write resolved, bump, reply
  services/liteImport/{evaluate.js,parse.js,validate.js,index.js}
  routes/changesets.js, routes/imports.js ; routes/workspaces.js GET extended ; routes/projects.js write routes retired
packages/app/src/
  components/edit/{DeliverablePanel,DependencyPicker,GroupsDialog,ConfirmDialog,UndoToast,DragTooltip,ImportDialog,AllDeliverablesDialog,ViewOnlyBadge}.tsx
  components/layout/chromeClasses.ts
  hooks/{useChangeSet,useUndoToast,useMilestoneDrag}.ts ; api/client.ts (ApiError gains code + details)
```

### Pattern 1: Change set = `{ ops, expected }`, versions bump once per change set

**What:** `expected` is a map `entityId -> version loaded by the client`, separate from the ops (D-03 "one change set carrying each changed entity's loaded version"). Rules:
- An existing entity that an op *directly targets* (update, delete, rename, move, `milestone.set`, `dependency.add/remove` on its `task`) must appear in `expected`; missing entry is a 422 `MISSING_VERSION`.
- Entities changed only by cascade (the blocked tasks that lose an edge when a blocker is deleted; members of a deleted group) are bumped but not checked.
- Every touched entity gets exactly **+1** per change set regardless of how many ops hit it, so the pure function can predict post-versions and build the inverse's `expected`. Entities created in the set start at 1.
- A project's version covers its own columns, its milestones and its **inbound** dependency edges (edges are owned by the blocked task, matching Lite where `dependencies` lives on the blocked deliverable).
- Internal callers (import, later AI apply by proposal id) may pass `checkVersions: false`; the HTTP endpoint never does.

**Example (request):**
```json
{
  "ops": [
    { "op": "group.create", "ref": "g1", "name": "Platform" },
    { "op": "task.create", "ref": "t1", "name": "Customer Portal v2", "group": "g1",
      "milestones": { "START": "2026-03-01", "A1": "2026-05-15" } },
    { "op": "dependency.add", "task": "t1", "dependsOn": "0b9c6c0e-6e0c-4b2a-8d57-3d1f0b1c9a11", "fromMilestone": "A1", "toMilestone": null }
  ],
  "expected": { }
}
```
[ASSUMED: field names; see Assumptions A1. The op set is the central artifact and should be confirmed before Phase 5.]

### Pattern 2: The op vocabulary (v1, fixed in this phase)

References: a scalar string that is either an existing entity **UUID** or a **ref** (`/^[A-Za-z_][A-Za-z0-9_]{0,31}$/`, no hyphen, so it can never be mistaken for a UUID) naming an entity created earlier in the same set. Clients never choose ids.

| Op | Payload | Notes |
|----|---------|-------|
| `group.create` | `ref?, name, position?, nonFilterable?` | `position` = insert index (default end). `nonFilterable` maintains `settings.non_filterable_groups` (D-18) |
| `group.rename` | `id, name` | needs `expected[id]`; also renames the entry in `settings.non_filterable_groups` |
| `group.move` | `id, toIndex` | needs `expected[id]`; engine renumbers positions 0..n-1 contiguously |
| `group.delete` | `id` | needs `expected[id]`; members get `group_id = NULL` and a version bump (D-14); inverse restores group + members |
| `task.create` | `ref?, name, group?, atRisk?, descoped?, showInTimeline?, tags?, link?, milestones?` | `group` = id/ref/null; `milestones` = `{ key: ISO\|null }` creation sugar |
| `task.update` | `id, patch{ name?, group?, atRisk?, descoped?, showInTimeline?, tags?, link? }` | needs `expected[id]`; no milestones/dependencies in `patch` (dedicated ops) |
| `task.delete` | `id` | needs `expected[id]`; cascades milestones and both edge directions; inverse is `task.create` + `milestone.set` + `dependency.add` for inbound and outbound edges |
| `milestone.set` | `task, key, date` | `date` ISO or `null` (clears `planned_date`, keeps the row); `key` must be a workflow *milestone* key |
| `dependency.add` | `task, dependsOn, fromMilestone?, toMilestone?` | `task` is the blocked deliverable; `fromMilestone` = milestone of `dependsOn` (null = its last), `toMilestone` = milestone of `task` (null = its first), exactly Lite's `{ task, from, to }` |
| `dependency.remove` | `task, dependsOn, fromMilestone?, toMilestone?` | identifies the edge by the 4-tuple with NULL-equal semantics |

Naming choice: `task`/`dependsOn` instead of the research file's `from/to`, because `from`/`to` already mean milestone keys in Lite and in the DB columns (`from_milestone_key`), and `from_project_id` is the *blocker*. Phase 5 prompts get an unambiguous sentence: "`task` depends on `dependsOn`".

Not in v1: workflow editing, workspace settings ops, deliverable reorder, bulk ops. Adding ops later is additive; changing these is costly (CONTEXT reversibility note).

Limits (core constants, enforced identically in browser and API) [ASSUMED values, A2]: name 1..200 chars after trim; tag 1..60 chars, max 50 tags; link <= 2048 chars and http(s) only (core `safeHttpUrl` already exists in `markup.js`); max 500 ops per HTTP change set; dates ISO, real calendar day, year 2000..2100 (the UI-SPEC bound, which also fixes review finding WR-02 for dates).

`applyOps(model, ops, { newId, expected, checkVersions })` returns:
```
{ ok, model, resolved, touched, inverse, warnings, errors }
resolved = { groups:{insert,update,delete}, projects:{insert,update,delete}, milestones:{upsert,clear},
             dependencies:{insert,delete}, settings:{nonFilterableGroups?, widenRange?} }   // plain rows keyed by id
errors   = [{ code, opIndex, message, ... }]  // INVALID_OP, NOT_FOUND, UNKNOWN_REF, DUPLICATE_REF, DUPLICATE_NAME, EMPTY_NAME,
                                              // NAME_TOO_LONG, UNKNOWN_MILESTONE, INVALID_DATE, INVALID_LINK, SELF_DEPENDENCY,
                                              // DUPLICATE_DEPENDENCY, CYCLE{loop:[{name,key}]}, MISSING_VERSION, CONFLICT{conflicts:[{kind,id}]}
warnings = [{ code:'MILESTONE_ORDER', task, key, previousKey }]    // never blocks (D-07)
```
`newId` is injected (API: `crypto.randomUUID`; browser dry run: a counter producing `tmp-1`...), because core forbids clock/env reads and must stay deterministic. Cheap validation (shape, limits) happens for the whole set first; nothing is written when any error exists.

### Pattern 3: Milestone-granularity cycle detection

Graph nodes are `(taskId, milestoneKey)` for each workflow milestone key. Edges:
- **chain:** `(T, k_i) -> (T, k_{i+1})` for consecutive workflow milestones (a later milestone cannot precede an earlier one). Without chain edges two mutual defaults (`A` depends on `B` and `B` depends on `A`, each last-to-first) would not form a cycle at all.
- **dependency:** blocker `B`, task `A`, `from = dep.from ?? lastKey`, `to = dep.to ?? firstKey`: edge `(B, from) -> (A, to)` (this is `forEachRedEdge`'s default rule in `packages/core/src/dependencies.js`).

A change introduces a loop iff, after adding each new edge `u -> v`, `u` is reachable from `v`. Check only the added edges, so a pre-existing loop (possible in imported Lite configs, which Lite never rejected) does not block unrelated edits. Report `loop` as an ordered `{ name, key }[]`: the blocker with its from-key, then each task entered with its to-key, closing back to the first name; `formatCycleMessage(loop)` produces `Would create a loop: A (M3) → B (M1) → A` and is the single source of the message for the picker and the 422 body. Run on the repository fixtures, `tests/fixtures/config.complex.js` and `config.minimal.js` contain no cycle under either rule (checked this session). Explicit keys keep legitimate patterns valid: `A.M1 -> B.M1` plus `B.M2 -> A.M2` is not a loop.

### Pattern 4: One adapter path for preview and saved data

`applyOps(emptyModel, modelToOps(fromLiteConfig(cfg)))` then `modelToPayload` produces exactly the object `GET /workspaces/:id/projects` would return (same field names, groups with positions, dependency order). The preview endpoint returns that payload; the browser calls `apiToRoadmap(payload, { today })` as for any workspace. The confirm endpoint re-parses the source (never accepts a client-sent model) and persists the same ops. IMP-02 then reduces to: `apiToRoadmap(preview)` equals Lite's own render of the config, and `apiToRoadmap(GET after confirm)` equals `apiToRoadmap(preview)` modulo ids.

### Pattern 5: Import must persist the order Lite renders

Lite orders groups with `GROUP_ORDER` first and the rest alphabetically (`localeCompare`), or plain `.sort()` when `GROUP_ORDER` is absent (`orderGroupNames` in `packages/core/src/timelineModel.js`). Today the adapter only emits `GROUP_ORDER` from `settings.group_order`. After this phase it emits `GROUP_ORDER` from the `groups` table order, so `fromLiteConfig` must compute the *effective Lite order* with core's own ordering function (export it, or move it to `liteImport.js`) and assign `position` from it. Otherwise a config without `GROUP_ORDER` renders alphabetically in Lite and in stored order in SaaS. Groups listed in `GROUP_ORDER` with no deliverables become empty groups (they appear in the Groups dialog, not on the timeline) plus a warning.

### Anti-Patterns to Avoid
- **Executing or "sandboxing" the upload** (`eval`, `new Function`, `vm`, dynamic `import()`). The repo's own `scripts/validate-config.mjs` uses `vm`; do not copy it into any request path.
- **Silently ignoring unsupported statements** (e.g. a trailing `CONFIG.DELIVERABLES.push(...)` or `module.exports = CONFIG`). Dropping them could change what Lite renders; report them as errors with a line.
- **A second write path.** Do not keep REST CRUD routes that bypass the engine (see Open Question 3).
- **Re-interpreting ops in SQL.** The writer persists `resolved` only.
- **Relying on RLS for workspace scoping.** RLS scopes by org; the snapshot loader must scope by `workspace_id` so ids from a sibling workspace resolve to `NOT_FOUND`.
- **Per-pointermove React re-render of the Lite area.** Move the marker imperatively and render the tooltip in a portal; set state/cache once on release.
- **Putting `acorn`/`ajv` in core** (zero-dependency guard).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| JS parsing for import | regex / `JSON.parse` after string munging / `vm` | `acorn` + literal-only evaluator | Quote styles, comments, trailing commas, template literals, and security |
| Schema validation of config | bespoke checks | `ajv` with `schema/config.schema.json`, plus core `validateConfig` | Already the Lite contract; same options as `scripts/validate-config.mjs` |
| Calendar validation of ISO dates | regex only | `Date.UTC(y,m-1,d)` round trip in core, plus year bounds | `2026-02-30` must fail; DB DATE rejects it too |
| Slug generation collisions | custom retry loops | slugify + short random suffix on conflict, map `23505` to 409 | Workspace slug is `UNIQUE (org_id, slug)` |
| Dialog focus trap, Escape, backdrop | custom trap | native `<dialog>.showModal()` | Platform behavior; UI-SPEC mandates it |
| Toast layering above dialogs | z-index wars | Popover API (`popover="manual"`, `showPopover()`), fixed-position fallback | Top layer; MDN: Baseline 2025 "newly available" [CITED: developer.mozilla.org/en-US/docs/Web/API/Popover_API] |
| Optimistic update rollback | custom cache | TanStack `onMutate`/`setQueryData` snapshot and `onError` restore | Existing dependency |
| Concurrency | application-level timestamps | integer `version` + `SELECT ... FOR UPDATE` on the workspace row | Exact comparison, no clock |
| Contrast math for the danger-text guard | eyeballing | small WCAG helper in a root guard test | The numbers below were computed this way |

**Key insight:** every hard part here is a *rule* (names, dates, cycles, versions, import validity). Keep each rule in exactly one pure function and call it from the browser and the server; the persistence layer stays dumb.

## Runtime State Inventory

Partial migration phase (`projects.group_name` text becomes `groups` + `projects.group_id`; `settings.group_order` is retired). Answers:

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | Rows in `projects.group_name`; `workspaces.settings.group_order` and `start_month/end_month` (seed history in git before `af20234`); dev data created by `npm run seed:dev` (`packages/api/src/db/seeds/dev.js`, `devData.js` insert `group_name`) | **Data migration** in V14 (backfill distinct `(workspace_id, group_name)` into `groups`, order by `settings.group_order` index then name, set `group_id`, treat `''` as NULL) and **code edit** to seeds and test helpers |
| Live service config | None. No external service stores group names | None, verified by repo grep of `group_name` consumers (API routes, seeds, tests, adapter) |
| OS-registered state | None | None |
| Secrets/env vars | None renamed. No new secret | None |
| Build artifacts | `packages/core/types/*.d.ts` are generated (`build:types`); the API Docker image currently contains no core | Regenerate types after adding core modules; Dockerfile/.dockerignore must now ship `packages/core/src` and `schema/config.schema.json` |

Code that reads or writes `group_name` and must change: `packages/api/src/routes/projects.js`, `packages/api/src/routes/workspaces.js` (GET), `packages/api/src/db/seeds/dev.js` + `devData.js`, `packages/api/tests/helpers/db.js` (`createProject`, `cleanup` table list), `packages/api/tests/tenant-isolation.test.js` (`snapshotB`), `packages/api/tests/projects.test.js`, `packages/app/src/api/client.ts` (`Project`, `CreateProjectBody`), `tests/helpers/roadmapToApi.js` (parity payload) and the core adapter. Recommended: drop `group_name` in the same phase (V15) after V14 backfills; leaving both columns creates two sources of truth.

## Schema (V14/V15) and API Surface

Migrations are sequential files run by `packages/api/src/db/migrate.js` (each in one transaction, tracked by filename). New tables inherit the app role grants through V4's `ALTER DEFAULT PRIVILEGES` when migrations run as the same owner role (the CI path) [ASSUMED for other owner roles, A11].

```sql
-- V14__groups_and_versions.sql (sketch)
CREATE TABLE groups (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES organizations(id),
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, name)
);
ALTER TABLE groups ENABLE ROW LEVEL SECURITY;  ALTER TABLE groups FORCE ROW LEVEL SECURITY;
CREATE POLICY org_isolation ON groups USING (org_id = app_current_org_id());   -- must use the V13 reader (rls-catalog guard)
CREATE TRIGGER set_updated_at BEFORE UPDATE ON groups FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
CREATE TRIGGER audit_groups AFTER INSERT OR UPDATE OR DELETE ON groups FOR EACH ROW EXECUTE FUNCTION audit_trigger_function();
ALTER TABLE projects ADD COLUMN group_id UUID REFERENCES groups(id) ON DELETE SET NULL,
                     ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE dependencies ADD COLUMN position INTEGER NOT NULL DEFAULT 0;   -- order within the blocked task
CREATE UNIQUE INDEX dependencies_edge_uniq ON dependencies
  (from_project_id, to_project_id, COALESCE(from_milestone_key,''), COALESCE(to_milestone_key,''));
CREATE TRIGGER audit_dependencies AFTER INSERT OR UPDATE OR DELETE ON dependencies FOR EACH ROW EXECUTE FUNCTION audit_trigger_function();
-- backfill groups from projects.group_name / settings.group_order, set group_id, then V15 drops group_name
-- audit: CREATE OR REPLACE audit_trigger_function adding 'change_set_id', NULLIF(current_setting('app.current_change_set_id', true), '')
--        into metadata, then ALTER FUNCTION audit_trigger_function() SET search_path = public, pg_temp;  (see Pitfall 4)
```
Facts behind the sketch, read from the files: `projects` has `group_name TEXT,` and `UNIQUE (workspace_id, name)` (V1:66-82); `dependencies` has no unique constraint and no ordering column (V1:154-163); the audit triggers exist only on projects, milestones, budget_periods, risks, workspaces and org_members (V3:49-54), so **`dependencies` has no audit trigger today**; the audit function writes `jsonb_build_object('table', TG_TABLE_NAME, 'schema', TG_TABLE_SCHEMA)` as metadata (V3:41); V13 requires policies to read the GUCs only through `app_current_*()` readers.

Why `position` on dependencies: `GET /workspaces/:id/projects` selects dependencies with no `ORDER BY` (workspaces.js dependency query) and `NOW()` is constant inside a transaction, so `created_at` cannot order a bulk import. Dependency order drives tooltip text and arrow order, so IMP-02 needs it.

**Endpoints (all under `/api/v1`, every one needs a tenant-isolation MATRIX and SHAPES entry; `tenant-isolation.test.js` fails on any registered route without both):**

| Route | Role | Purpose |
|-------|------|---------|
| `GET /workspaces/:id/projects` (extend) | viewer | adds `groups[{id,name,position,version}]`, per-project `id`-keyed `group_id`, `group_name` (derived, kept for adapter/parity compatibility), `version`, dependency `task_id`; dependencies `ORDER BY position`; `settings.non_filterable_groups` |
| `POST /workspaces/:id/changesets` | editor | the single write path; 200 / 404 `NOT_FOUND` / 409 `CONFLICT` / 422 (`CYCLE`, `DUPLICATE_NAME`, ...) |
| `POST /imports/lite/preview` | editor | `{ filename, source }` -> `{ preview: payload, report, counts, suggestedName }`; `bodyLimit` per route |
| `POST /imports/lite` | editor | `{ name, filename, source }` -> 201 `{ workspace }`; re-parses; one tx |

Status mapping: 400 body shape (Fastify), 403 role/org, 404 missing workspace or entity, 409 version mismatch only, 422 rule violations with `errors[]`. `context.js` commits only when `reply.statusCode < 400` (`finishTenantTx(request, reply.statusCode < 400)`), so replying 4xx after writes rolls everything back, but validate fully before writing anyway. Tenant tx lifetime is the whole request and the role has `idle_in_transaction_session_timeout = '30s'` (V13:65), so keep parse and apply synchronous and fast.

## Common Pitfalls

### Pitfall 1: The API image and CI do not include `packages/core`
**What goes wrong:** `import '@roadmapsnap/core'` fails in the container and API CI never runs when only core changes.
**Why:** `.dockerignore` allowlists `!packages/*/package.json` and `!packages/api/src` only; the Dockerfile copies only `packages/api/src`; `api-ci.yml` triggers only on `packages/api/**`, `package.json`, `package-lock.json` and itself. Phase 2 deliberately kept a copied `THEMES` list in the API for this reason.
**How to avoid:** add `"@roadmapsnap/core": "*"` to `packages/api/package.json`; `.dockerignore` `!packages/core/src`, `!packages/core/src/**`, `!schema/config.schema.json`; Dockerfile `COPY packages/core/src ./packages/core/src` and `COPY schema ./schema`; add `packages/core/**` and `schema/**` to `api-ci.yml` paths (`tests/guards/ci-config.test.js` forbids filters only on `ci.yml` and `parity.yml`); add `packages/api/**` to the `parity.yml` `PATTERN` (the Phase 2 STATE concern: an API payload change feeding `apiToRoadmap` does not trigger parity today).
**Warning signs:** `ERR_MODULE_NOT_FOUND` in `docker compose up`; a core-only PR with no API job.

### Pitfall 2: Core guards only look at flat files
**What goes wrong:** a `packages/core/src/changes/` directory (as the research layout suggests) silently escapes the purity, no-clock and export-collision tests.
**Why:** `purity.test.js` reads `fs.readdirSync(srcDir).filter(f => f.endsWith('.js'))` and fixes both the barrel lines and `EXPECTED_MODULES`.
**How to avoid:** keep new modules flat; add each to `index.js` (`export * from './x.js';` in the same order as `EXPECTED_MODULES`) and to `EXPECTED_MODULES`. Moving `validateConfig` must not re-export `isDDMMYYYY`... names that already exist in core (`parseMonthYear` in `timeline.js`, `parseDDMMYYYY` in `dates.js`, `getDependencyTaskName` in `dependencies.js`); the validator's `parseDDMMYYYY` is *strict* (it rejects `31/04/2026`) whereas core's rolls over, so give it a private strict helper. Remove the `window.validateConfig` assignment; Lite's `js/core/configValidator.js` becomes a binding that re-exports and keeps `window.validateConfig`. Core forbids the identifiers `window document localStorage sessionStorage process AppState CONFIG fetch XMLHttpRequest`, bare `new Date()` and `Date.now(`, and any `dependencies` key in `package.json`; in comments or strings these are stripped by the guard but in code they fail. The validator's error strings contain the word `CONFIG` ("CONFIG is missing.") inside string literals, which the comment-stripper does not remove, so the guard regex `\bCONFIG\b` would match them: rename the parameter and rephrase messages only if they are not Lite-visible, or extend the guard to ignore string literals deliberately (decide with the test owner; Lite tests assert these messages in `tests/core/configValidator.test.js`).

### Pitfall 3: Markers have no key and collapse
**What goes wrong:** drag cannot know which milestone it grabbed; markers within 2 percent of each other collapse to the last one; markers outside the visible range do not exist.
**Why:** `buildMilestoneMarkers` returns `{ position, slotClass, short, date, hideLabel }` and keeps only the last of a close group.
**How to avoid:** add `key` (and `title`) to the marker objects in core (additive; update `tests/core/characterization.test.js`, `packages/core/tests/viewModel.test.js`, `timelineModel.test.js`); keep the UI-SPEC rule that collapsed/hidden markers are edited from the panel. Drag maps pointer x to the **row's `.timeline-track` rect** and converts with a new core `positionToDate(pct, months)`: `Math.round(pct/100*totalDays)` clamped to `0..totalDays-1`, then `new Date(y, m, d + n)`. `calculatePosition` divides millisecond differences by 86,400,000, so a DST day shifts the result by a fraction of a day; the `Math.round` absorbs it. Test the round trip `positionToDate(calculatePosition(d)) == d` for every day of a range under `TZ=America/Los_Angeles` as well as UTC (Lite's node harness pins UTC; the app's Vitest does not).

### Pitfall 4: `CREATE OR REPLACE FUNCTION` drops the pinned `search_path`
**What goes wrong:** adding `change_set_id` to the audit trigger by replacing the function clears `proconfig`, so `rls-catalog.test.js` ("the only SECURITY DEFINER function ... with a pinned search_path") fails and the function becomes injectable via `search_path`.
**Why:** verified on Postgres 16 this session: after `ALTER FUNCTION f() SET search_path = public, pg_temp`, `proconfig` was `{"search_path=public, pg_temp"}`; after `CREATE OR REPLACE FUNCTION f()` it was empty [VERIFIED: local postgres:16 probe, output pasted in session].
**How to avoid:** re-run `ALTER FUNCTION audit_trigger_function() SET search_path = public, pg_temp;` in the same migration (V13 already did it once).

### Pitfall 5: Group order and non-filterable groups drift from Lite
**What goes wrong:** imported config with no `GROUP_ORDER` renders alphabetically in Lite and in stored order in SaaS; renaming a group leaves a stale name in `NON_FILTERABLE_GROUPS`, silently making it filterable.
**How to avoid:** Pattern 5; `group.rename`/`group.delete`/`group.create{nonFilterable}` maintain `settings.non_filterable_groups`; `apiToRoadmap` emits `GROUP_ORDER` from `payload.groups` (falling back to the legacy `settings.group_order` so Phase 2 parity helpers keep working until `tests/helpers/roadmapToApi.js` is updated in the same plan) and `NON_FILTERABLE_GROUPS` from settings. (The adapter header currently says the non-filterable list "has no database source and is never set"; that comment and behavior change.)

### Pitfall 6: Timeline range hides edited dates
**What goes wrong:** D-18 stores the Lite `TIMELINE` range in `settings`; `apiToRoadmap` prefers `settings.start_month/end_month` over the derived range. A date set outside that range simply has no marker (`isDateInRange`), and there is no settings UI to widen it.
**How to avoid:** the engine widens `settings.start_month/end_month` (resolved mutation `widenRange`) when an edit sets a date outside an explicit stored range; never at import (a Lite config may legitimately have out-of-range dates that Lite hides, and widening would break IMP-02 for it). Flagged as Open Question 2.

### Pitfall 7: Lite date and key semantics that break a naive import
- `isDDMMYYYY` accepts unpadded `1/6/2025`; convert with padding. It also accepts `31/04/2026`, which Lite renders as 1 May (core roll-over) but Postgres DATE rejects: report an import **error** with the config path (Open Question 5).
- A milestone string that does not match DD/MM/YYYY is only a Lite *warning* and Lite draws nothing for it: store `null` and warn.
- `getMilestoneDate` treats `milestones.START` as an alias of the first milestone key and honors legacy `startDate`: resolve every workflow milestone key through core `getMilestoneDate(source, key, firstKey)` when building ops; keys in `milestones` that are not workflow milestones are invisible in Lite: drop with a warning.
- `{ START: '' }` is Lite's "no dates" row and `validateConfig` requires the first key to exist: import maps `''` to no date.
- `validateConfig` flags duplicate names by exact string but builds `allDeliverableNames` with `trim()`: normalize names once (trim) and detect duplicates after trimming.
- Dependencies naming an unknown task are a Lite *warning*; a self-dependency violates the DB `CHECK (from_project_id <> to_project_id)`; unknown `from`/`to` milestone keys are not validated by Lite. Recommended: skip with a warning each (Open Question 4).
- Reserved workflow state keys collide with `calculateStats` fields (`total`, `visible`, `hidden`, `atRisk`, `descoped`, `visibleByStatus`, `hiddenByStatus`, `stateKeys`; stats.js:78-93, review finding WR-01) and prototype keys: reject them in an import-only check (a separate core function composing `validateConfig`, so Lite's own behavior is unchanged).
- Month-range bound (WR-02): reject an import whose `TIMELINE` span exceeds a cap (for example 600 months) and years outside 1970..2200; also cap `generateMonths` in core.
- Config keys `__proto__`, `constructor`, `prototype` anywhere: error.

### Pitfall 8: Fastify's default Ajv mutates bodies
**What goes wrong:** `coerceTypes: 'array'` and `removeAdditional: true` turn `null` into `""` (WR-07's cause) or strip fields before core sees them.
**How to avoid:** the route schema stays coarse (`ops: array`, `maxItems`, items `type: object`); core's `validateOps` does strict type checks without coercion.

### Pitfall 9: Version bump bookkeeping
**What goes wrong:** bumping inside the project UPDATE misses edits that only touch milestones or inbound edges; or bumping twice in one change set makes the pre-computed inverse `expected` wrong.
**How to avoid:** collect `touched` in `applyOps`, then run one `UPDATE projects SET version = version + 1 WHERE id = ANY($1)` and assert `rowCount` equals the touched count (same for groups). A test asserts persisted version equals the predicted version.

### Pitfall 10: Name uniqueness details
Task names: DB `UNIQUE (workspace_id, name)` is case-sensitive, matching Lite where dependency resolution is exact-match (`sourceMap.get(name)`). Keep the server exact and trim-normalized; a client may additionally warn on case-insensitive near-duplicates (UI-SPEC compares groups case-insensitively on the client) but must not be stricter than the API or an import that Lite accepts becomes unimportable. Map a stray `23505` to 422 `DUPLICATE_NAME` (this also fixes WR-06).

### Pitfall 11: jsdom gaps in app tests
`HTMLElement.prototype.showPopover/hidePopover` and `popover` handling are absent in jsdom; `src/test/setup.ts` already polyfills only `<dialog>.showModal/close`. Add a Popover polyfill there. `PointerEvent` support in jsdom 25 is not verified [ASSUMED, A6]; test drag math as pure functions and cover the real gesture in Playwright (`packages/parity/tests/interactions.spec.ts` exists as the home).

### Pitfall 12: Parity payload shape
`tests/helpers/roadmapToApi.js` and `packages/parity/lib/saas.ts` stub `GET .../projects` with the Phase 2 shape. Update the helper to emit `groups`, versions and dependency order in the same plan that changes the GET, or parity compares a stale shape. The editor-role stub must also answer `POST /changesets` and `/imports/lite/*` for interaction specs.

## Code Examples

### Literal-only evaluation (the security core; API only)
```js
// Source: acorn parse options per github.com/acornjs/acorn/tree/master/acorn; node shapes observed in a local probe (acorn 8.19.0)
import * as acorn from 'acorn';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export function parseConfigSource(source) {
  const text = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;     // acorn accepted a BOM in the probe; stripping is harmless
  let ast;
  try { ast = acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'script', locations: true }); }
  catch (e) { return { errors: [{ message: e.message, line: e.loc?.line }] }; } // acorn also turns stack exhaustion into a SyntaxError
  // exactly one `const|let|var CONFIG = { ... }` (optionally `window.CONFIG = ...`); any other statement is an error with its line
  // evaluate(node, path, depth): Literal (reject node.regex / node.bigint), ObjectExpression (init, non-computed, non-method, no getters),
  // ArrayExpression (no holes, no spread), unary +/- on a number, TemplateLiteral with zero expressions; EVERYTHING else -> error at node.loc
  // keep a Map of path -> line so schema errors can say "Line n"; depth cap ~32; total node cap; FORBIDDEN_KEYS -> error
}
```
Probe facts: `Literal` nodes carry `regex`/`bigint` for `/x/` and `10n`; `{ [c]: 3 }` is `Property` with `computed`; `{ e(){} }` has `method: true`; getters have `kind: 'get'`; template literals are `TemplateLiteral` with `expressions`; `{ a: }` throws with `loc` `{line, column}`; nesting around 700 levels already makes acorn throw "Not enough stack space to parse input" as a `SyntaxError` (Node 26 default stack), so no uncatchable crash [VERIFIED: local acorn@8.19.0 probe].

### Cycle check on added edges
```js
// Source: derived from the Lite edge rule in packages/core/src/dependencies.js (forEachRedEdge)
// nodes: `${taskId}\u0000${key}`; chain edges built once per task from workflow milestone keys.
function findLoop(model, addedEdges) {
  for (const { blockerId, taskId, fromKey, toKey } of addedEdges) {
    const start = node(taskId, toKey), goal = node(blockerId, fromKey);
    const path = bfs(model, start, goal);                 // successors: chain edge + dependency edges, parents recorded
    if (path) return toLoop(path, model);                 // [{name,key}, ...] closing back to the first name
  }
  return null;
}
```

### Engine apply (inside the tenant tx the route already holds)
```js
// Source: ARCHITECTURE.md Decision 2 apply algorithm, adapted to D-10 per-item versions
await client.query('SELECT id FROM workspaces WHERE id = $1 FOR UPDATE', [workspaceId]);   // 404 if rowCount 0 (RLS hides other orgs)
await client.query("select set_config('app.current_change_set_id', $1, true)", [changeSetId]);
const model = payloadToModel(await loadSnapshot(client, workspaceId));                       // scoped by workspace_id
const r = applyOps(model, ops, { newId: randomUUID, expected, checkVersions: true });
if (!r.ok) return reply.status(statusFor(r.errors)).send({ error: reason, message: r.errors[0].message, code: r.errors[0].code, errors: r.errors });
await writeResolved(client, request.orgId, workspaceId, r.resolved);                         // bulk INSERT ... SELECT unnest($1::uuid[], ...)
await bumpVersions(client, r.touched);                                                        // one UPDATE per table, assert rowCount
return { changeSetId, created: r.created, versions: r.versions, inverse: r.inverse, warnings: r.warnings };
```

### Import parse limits and route shape
```js
// Source: existing route conventions (packages/api/src/routes/workspaces.js)
fastify.post('/imports/lite/preview', {
  preHandler: [fastify.authenticate, fastify.setRequestContext, fastify.requireRole('editor')],
  bodyLimit: 512 * 1024,                                   // [ASSUMED limit, A2]
  schema: { body: { type: 'object', required: ['source'], properties: { filename: { type: 'string', maxLength: 255 }, source: { type: 'string' } } } },
}, handler);
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Seed SQL generated by executing configs with `new Function` (`generate-config-seed.mjs`, removed) | acorn AST + literal-only evaluator | Phase 1 decision | No code execution on upload |
| Group as `projects.group_name` + `settings.group_order` | `groups` table with `position`; adapter emits `GROUP_ORDER` | This phase | Rename/reorder/delete become transactional ops |
| Per-endpoint CRUD SQL | change set -> pure reducer -> resolved writes | This phase | One rule set for manual, import and AI |
| Popover/dialog libraries | native `<dialog>` and Popover API | Popover Baseline 2025 "newly available" | No UI dependency; keep the fixed-position fallback (the repo states no browser target) |

**Deprecated/outdated:** `routes/projects.js` write routes (replaced by change sets); `ProjectFormModal`, `DeleteProjectModal`, `ProjectsDialog` and their test (`ProjectModals.test.tsx`) and the `Add project` / `Manage projects` copy asserted in `SaasHeader.test.tsx`; `useProjectMutations.ts`; `CreateProjectBody`.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Op field names (`task`, `dependsOn`, `fromMilestone`, `toMilestone`, `ref`, `expected` map beside `ops`, `group.move{toIndex}`, `nonFilterable` on `group.create`) | Pattern 2 | Costly: Phase 5 prompts and proposal storage are built on them; confirm with the user before planning freezes them |
| A2 | Limits: name 200, tag 60, 50 tags, link 2048, 500 ops/change set, upload body 512 KiB, dates 2000..2100 | Pattern 2, Code Examples | Low: constants in one core file; the UI-SPEC already fixes 2000..2100 |
| A3 | Server-side name uniqueness is case-sensitive and trim-normalized | Pitfall 10 | Medium: stricter (case-insensitive) rules could make some Lite configs unimportable |
| A4 | Import reports pre-existing dependency cycles as warnings and imports them; the engine only rejects *new* loops | Pattern 3 | Medium: contradicts "reject cycles" if the user wants import to block; D-07 argues for importability |
| A5 | Retire `POST/PATCH/DELETE` project routes instead of keeping thin wrappers | Endpoints, Open Question 3 | Medium: CONTEXT says "thin wrappers"; changing it needs confirmation |
| A6 | jsdom 25 `PointerEvent` support is unverified; Popover API is absent in jsdom | Pitfall 11 | Low: test strategy adjusts |
| A7 | Contiguous integer `groups.position` renumbered by the engine; `group.move` bumps only the moved group's version | Pattern 2 | Low |
| A8 | Dependencies/milestones ride on the *blocked* project's version; +1 per change set | Pattern 1 | Medium: changes undo `expected` computation if altered |
| A9 | JSON body upload (`File.text()`), `.js` only, no multipart, no `.json` | Alternatives | Low |
| A10 | Drop `projects.group_name` in V15 within this phase | Runtime State Inventory | Low (pre-release data) |
| A11 | New tables get app-role privileges from V4's `ALTER DEFAULT PRIVILEGES` when migrations run as the same owner role | Schema | Medium: if the migrate role differs in hosted setups, add explicit `GRANT`s in V14 (cheap; recommended anyway) |
| A12 | Unknown task / unknown milestone key / self dependency in an import are skipped with a warning | Pitfall 7 | Medium: data loss vs blocking; user may prefer errors |
| A13 | Engine auto-widens `settings.start_month/end_month` when an edit sets a date outside an explicit range | Pitfall 6 | Medium: invisible magic; alternative is a panel warning with no way to fix |

## Open Questions

1. **Confirm the op vocabulary and payload names (A1) before planning freezes them.**
   - What we know: CONTEXT makes it costly to change; the research starting point used `from/to` for project ids, which collides with Lite's `from/to` milestone keys.
   - Recommendation: adopt Pattern 2 as written; ask the user for a one-line confirmation, since Phase 5 prompts and proposal storage depend on it.
2. **Timeline range when editing an imported workspace (A13).**
   - What we know: D-18 stores the range in settings; there is no settings UI; out-of-range dates have no marker.
   - Recommendation: auto-widen on edit (never on import) and show the non-blocking panel note "This date is outside the timeline range" only when widening was not possible.
3. **Keep REST wrappers or only `POST /changesets`? (A5)**
   - What we know: CONTEXT says wrappers; UI-SPEC and research drive everything through change sets; wrappers double the route matrix and tests.
   - Recommendation: remove the three project write routes; keep GETs.
4. **Import handling of cycles, unknown tasks, unknown milestone keys (A4, A12).**
   - Recommendation: warnings, skip the offending edge only (except cycles, which import as-is with a warning).
5. **Impossible calendar dates that Lite renders (`31/04/2026`).**
   - Recommendation: import error with the config path, because Postgres cannot store them and rolling over would change the displayed text.
6. **`NON_FILTERABLE_GROUPS` in settings (locked by D-18) versus a column on `groups`.**
   - What we know: by-name storage needs maintenance on rename/delete, a column would not.
   - Recommendation: follow D-18 (settings) with the maintenance rules above; revisit in Phase 6.
7. **Workspace creation outside import.** There is no blank-workspace UI in this phase (ORG-02 is Phase 6) and an empty `workflow_definition` shows `WorkflowNotConfigured`, so editing is reachable only on imported or dev-seeded workspaces. Confirm this is acceptable for the Phase 3 verification story.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | everything (`engines >=24`) | yes | v26.13.1 | none needed |
| npm / root lockfile | install | yes | not probed | none |
| Docker | API tests, parity, probes | yes | CLI present; `postgres:16` and `postgres:16-alpine` images cached locally | none |
| PostgreSQL 16 for API tests | `npm test -w @roadmapsnap/api`, `npm run migrate` | no instance reachable on `localhost:5432` (the running containers expose no host port) | image available | start `postgres:16` with host port 5432, create `roadmapsnap_test`, pre-create `roadmapsnap_app` NOSUPERUSER (see `.github/workflows/api-ci.yml`), or use `docker compose up postgres` with a port mapping |
| `psql` | optional | no | none | `docker exec -i <container> psql` (used for the probe) |
| Playwright image `mcr.microsoft.com/playwright:v1.64.1-noble` | parity (`npm -w @roadmapsnap/parity run test:docker`) | not probed | pinned | CI runs it |
| graphify knowledge graph | optional context | disabled in config | none | skipped |

**Missing dependencies with no fallback:** none. **Missing with fallback:** a running Postgres (start one before executing API plans; cross-tenant, concurrency and RLS tests all need it).

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Node built-in runner (`node --test`) for core, Lite and API; Vitest 2.1 + jsdom 25 + Testing Library for the app; Playwright 1.64.1 (Docker) for parity |
| Config file | none for node:test; `packages/app/vite.config.ts` (test block, `src/test/setup.ts`); `packages/parity/playwright.config.ts` |
| Quick run command | core: `node --test packages/core/tests/applyOps.test.js`; API (the `npm test` script runs every file, so scope with node directly, with the API test env from `.github/workflows/api-ci.yml` set): `NODE_ENV=test node --test packages/api/tests/changesets.test.js`; app: `npm test -w @roadmapsnap/app -- src/components/edit/DeliverablePanel.test.tsx` |
| Full suite command | `npm test` (root: Lite + core), `npm test -w @roadmapsnap/api`, `npm run typecheck -w @roadmapsnap/core`, `npm run typecheck -w @roadmapsnap/app && npm test -w @roadmapsnap/app`, `npm -w @roadmapsnap/parity run test:docker` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| EDIT-01 | create/update/delete task ops; resolved rows; panel create/edit/delete flow | unit + API integration + component | `node --test packages/core/tests/applyOps.test.js`; `NODE_ENV=test node --test packages/api/tests/changesets.test.js`; app `DeliverablePanel.test.tsx` | Wave 0 |
| EDIT-02 | group create/rename/move/delete, members to NULL, `non_filterable` upkeep, undo restores | unit + API + component | same files + `GroupsDialog.test.tsx` | Wave 0 |
| EDIT-03 | `milestone.set` valid/invalid ISO, year bounds, clear, `MILESTONE_ORDER` is a warning | unit | `applyOps.test.js` | Wave 0 |
| EDIT-04 | cycle table (chain edges, explicit keys, pre-existing loop not blocking), message text, API 422 `CYCLE` | unit + API + component | `cycles.test.js`; `changesets.test.js`; `DependencyPicker.test.tsx` | Wave 0 |
| EDIT-05 | `positionToDate` inverse across every day and under two TZs; drag hook math; real drag gesture | unit + e2e | `timeline.test.js` (`TZ=America/Los_Angeles node --test ...`); parity `interactions.spec.ts` | Wave 0 |
| EDIT-06 | inverse round trip (apply then inverse equals original modulo ids/versions) for every op; delete restores inbound+outbound deps; toast Undo; undo refused after intervening edit | unit (property-style) + API + component | `inverse.test.js`; `changesets.test.js`; `UndoToast.test.tsx` | Wave 0 |
| EDIT-07 | stale `expected` -> 409 and zero rows written; two parallel change sets on one entity (`Promise.all`) -> one 200, one 409; missing entity -> 404; panel banner keeps edits | API integration + component | `changesets.test.js` (`conflict`, `concurrency`); `DeliverablePanel.test.tsx` | Wave 0 |
| EDIT-08 | viewer `POST /changesets` and imports -> 403; no `data-editable`, no header actions; editor demotion path | API + component + tenant matrix | `changesets.test.js`; `tenant-isolation.test.js` (MATRIX/SHAPES for 3 new routes); `SaasHeader.test.tsx` | Wave 0 (tenant file exists, extend) |
| IMP-01 | malicious fixtures never execute; non-literal syntax reported with line; schema and `validateConfig` errors block; size limit | API unit/integration + guard | `import-malicious.test.js`, `import-parse.test.js`, guard `no-exec-import.test.js` | Wave 0 |
| IMP-02 | `fromLiteConfig`/`modelToOps`/`applyOps`/`modelToPayload` round trip for `config_base`, `minimal`, `complex`; DB round trip; pixel parity of preview and created workspace vs Lite with frozen today | unit + API + parity | `liteImport.test.js`; `import.test.js`; parity `import-vs-lite.spec.ts` | Wave 0 |

Malicious-fixture content (all must produce errors and **no side effect**): `process.exit(1)`, `require('fs')...`, an IIFE writing a sentinel file, `globalThis.__pwned = 1`, `import('node:fs')`, `new Function(...)`, `eval(...)`, getters/setters/methods in objects, computed keys, spreads, template literals with expressions, tagged templates, `__proto__`/`constructor` keys, regex and BigInt literals, `module.exports` footer, trailing `CONFIG.DELIVERABLES.push(...)`, a 1 MiB+ body, 500-level nesting, and a BOM/hashbang. Assert the sentinel file does not exist and `globalThis.__pwned` is undefined after parsing. Add a static guard (like `tests/guards/lite-isolation.test.js`) that fails if any file under `packages/api/src` contains `eval(`, `new Function`, `node:vm` or a dynamic `import(` with a non-literal argument.

### Sampling Rate
- **Per task commit:** the single new test file for the touched module (core: `node --test packages/core/tests/<file>`; API: file-scoped `node --test`; app: `vitest run <file>`).
- **Per wave merge:** `npm test`, `npm run typecheck -w @roadmapsnap/core`, `npm test -w @roadmapsnap/api`, `npm run typecheck -w @roadmapsnap/app && npm test -w @roadmapsnap/app`, `npm run validate`, `npm run build`.
- **Phase gate:** all of the above plus the Docker parity suite in **viewer and editor roles** and the import preview parity, green before `/gsd-verify-work`.

### Wave 0 Gaps
- [ ] `packages/core/tests/{ops,applyOps,cycles,inverse,editModel,liteImport,configValidator}.test.js` and fixtures; update `purity.test.js` (`EXPECTED_MODULES`) and the barrel
- [ ] `packages/api/tests/{changesets,import,import-malicious,import-parse}.test.js`; extend `tests/helpers/db.js` (`createGroup`, `group_id`, `cleanup` table list `groups`), `tenant-isolation.test.js` (`snapshotB` + three MATRIX/SHAPES entries), `projects.test.js` (retired or rewritten)
- [ ] `tests/guards/` additions: no-exec-import guard; `danger-text` contrast guard over the eight themes (reads `tokens.css` and `lite.css`)
- [ ] `packages/app/src/components/edit/*.test.tsx`, Popover polyfill in `src/test/setup.ts`; rewrite `SaasHeader.test.tsx` and drop `ProjectModals.test.tsx` (UI-SPEC planner note 8); golden-markup case for `editable: true` asserting only attributes differ
- [ ] `packages/parity`: editor-role matrix run, `import-vs-lite.spec.ts`, drag interaction spec; update `tests/helpers/roadmapToApi.js` and `lib/saas.ts` stubs
- [ ] Postgres 16 available locally with the `roadmapsnap_app` role
- [ ] Framework installs: `npm install acorn ajv -w @roadmapsnap/api`

Danger-text contrast, computed from the token values (WCAG relative luminance), for the planner's required guard: with `--color-danger-text: var(--color-danger)` everywhere except dark: light 5.68 / 5.48, monochrome 6.47 / 5.93, papallona 6.47 / 5.71, evergreen 5.68 / 4.98, professional 6.47 / 6.18, colorful 4.83 / 4.66, blank 6.47 / 5.93 (on `--color-bg-white` / `--color-bg-secondary`); dark with its own `--color-danger` `#dc2626` is 3.27 / 3.58 (fails) and with `#f87171` is 5.71 / 6.25 (passes). [VERIFIED: values in packages/tokens/tokens.css:28-75 read this session (`--color-danger: #c42b0a;` in `:root`, `--color-danger: #dc2626;` in dark) and the `--color-danger`/`--color-bg-*` declarations for the other themes in tokens.css and lite.css; arithmetic run in a local script]. Keep the guard test even though all pass today: it is what stops a future theme edit from regressing.

## Security Domain

`security_enforcement` is enabled (ASVS level 1, block on high).

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | inherited | Auth0 JWT via existing `authenticate`; no new auth surface |
| V3 Session Management | no | Bearer tokens, no sessions |
| V4 Access Control | yes | `requireRole('editor')` on changesets and imports; RLS; snapshot scoped by `workspace_id`; viewers 403; matrix tests for each route |
| V5 Input Validation | yes | core `validateOps` (strict, no coercion), ajv schema for configs, ISO date and link validation, length/count limits |
| V6 Cryptography | no | none added (ids via `crypto.randomUUID`) |
| V8 Data Protection / logging | partial | audit triggers on `groups` and `dependencies`; do not log uploaded `source` or full op bodies at info level |
| V12 Files and Resources | yes | upload read as text, size-limited by `bodyLimit`, `.js` only, parsed never executed, depth/node/array caps, no temp files, no multipart |
| V13 API | yes | one endpoint per concern, `code` field, no mass assignment (fixed op fields) |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Remote code execution through the uploaded `config.js` | Elevation of privilege | acorn AST + whitelist evaluator; no `eval`/`vm`/`new Function`/`import()`; static guard test; malicious-fixture test with side-effect assertions |
| Prototype pollution via config keys (`__proto__`, `constructor`) | Tampering | reject those keys; build evaluator output with null-prototype objects or a safe copy; no `Object.assign` of untrusted objects onto live ones |
| Stored XSS through names/groups/tags/links | Tampering | React text nodes only (no `dangerouslySetInnerHTML` for data); `safeHttpUrl`/`isHttpUrl` http(s) allowlist at write; chrome never builds HTML from names |
| Cross-workspace id reference in ops (IDOR inside one org) | Information disclosure | model loaded per workspace; unknown ids give `NOT_FOUND`; test with an id from a sibling workspace of the same org |
| Cross-tenant write | Elevation of privilege | `request.dbClient` only, FORCE RLS, new table `org_isolation` policy via `app_current_org_id()`, rls-catalog guard, tenant matrix |
| Lost update / silent overwrite | Tampering | integer versions + workspace row lock + 409 |
| DoS: huge body, deep nesting, huge op count, unbounded months | Denial of service | `bodyLimit`, depth/node caps, 500-op cap, month-span cap (WR-02), acorn stack-exhaustion `SyntaxError` handled |
| Workflow state keys colliding with stats fields (WR-01) | Tampering / DoS | reject reserved keys on import |
| CSV formula injection in exports of editor-written names | Tampering | accepted and deferred in Phase 2 (`deferred-items.md`); the new write path widens exposure, so re-surface it in the verification notes |
| Audit gap on dependency edits | Repudiation | add audit trigger on `dependencies` and `groups`; stamp `change_set_id` |
| Undo as a privilege bypass | Elevation of privilege | inverse goes through the same endpoint, role check and version check; the client never submits ids it did not receive |

## Sources

### Primary (HIGH confidence)
- Repo files read this session: `03-CONTEXT.md`, `03-UI-SPEC.md`, `REQUIREMENTS.md`, `STATE.md`, `.planning/config.json`, `.planning/research/ARCHITECTURE.md`, `packages/api/src/{server.js,routes/projects.js,routes/workspaces.js,plugins/{auth,context,rbac}.js,db/migrate.js,db/migrations/{V1,V2,V3,V4,V6,V10,V13}*.sql,db/seeds/dev.js}`, `packages/api/tests/{helpers/*,tenant-isolation,rls-catalog}.test.js`, `packages/core/src/{adapter,dependencies,workflow,timeline,timelineModel,viewModel,models,stats,markup,dates,defaults,index}.js`, `packages/core/tests/purity.test.js`, `packages/app/src/{api/client.ts,hooks/*,pages/DashboardPage.tsx,components/layout/SaasHeader.tsx,components/lite/{LiteRoadmapView,LiteTimelineGrid}.tsx,test/setup.ts}`, `js/core/configValidator.js`, `schema/config.schema.json`, `scripts/validate-config.mjs`, `tests/helpers/roadmapToApi.js`, parity harness (`packages/parity/lib/{saas,states}.ts`, `view-vs-lite.spec.ts`), `.github/workflows/*.yml`, `tests/guards/*.test.js`, `compose.yaml`, API `Dockerfile` and root `.dockerignore`, Phase 2 `02-REVIEW-DISPOSITION.md` and `02-REVIEW.md` (WR-01..WR-09).
- Local probes: postgres:16 `CREATE OR REPLACE FUNCTION` clearing `proconfig`; acorn@8.19.0 node shapes, BOM and deep-nesting behavior; cycle check over repository fixtures; WCAG contrast arithmetic.
- npm registry and `gsd-tools query package-legitimacy check` for `acorn` and `ajv` (OK).
- https://github.com/acornjs/acorn/tree/master/acorn (parse options, `locations`, SyntaxError `pos`/`loc`).
- https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/ (default Ajv options).
- https://www.postgresql.org/docs/16/datatype-datetime.html (timestamptz 1 microsecond resolution).

### Secondary (MEDIUM confidence)
- https://developer.mozilla.org/en-US/docs/Web/API/Popover_API (Baseline 2025 "newly available"; version numbers not confirmed from the page).

### Tertiary (LOW confidence)
- None used as a basis for a recommendation; the `[ASSUMED]` items are in the Assumptions Log.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH. One locked new dependency (acorn) plus ajv already in the repo; both verified.
- Architecture (ops, versions, cycles, import path): HIGH for consistency with the code read; the exact op names are an explicit assumption (A1).
- Pitfalls: HIGH for items verified in code or by probe (1, 2, 3, 4, 7, 8, 12); MEDIUM for UI gesture and jsdom items (11).
- Validation architecture: MEDIUM-HIGH; the commands exist, the test files do not yet.

**Research date:** 2026-11-28
**Valid until:** 2026-12-28 (stable stack; re-check acorn/ajv versions and the Popover support floor at implementation)
