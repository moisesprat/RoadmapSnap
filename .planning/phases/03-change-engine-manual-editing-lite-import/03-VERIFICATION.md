---
phase: 03-change-engine-manual-editing-lite-import
verified: 2026-12-05T08:30:00Z
status: human_needed
score: 5/5 must-haves verified
covered_files:
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-01-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-01-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-02-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-02-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-03-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-03-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-04-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-04-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-05-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-05-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-06-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-06-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-07-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-07-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-08-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-08-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-09-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-09-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-10-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-10-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-11-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-11-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-12-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-12-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-13-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-13-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-14-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-14-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-15-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-15-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-16-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-16-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-17-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-17-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-18-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-18-SUMMARY.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-19-PLAN.md"
  - ".planning/phases/03-change-engine-manual-editing-lite-import/03-19-SUMMARY.md"
  - "packages/api/src/db/migrations/V14__groups_versions_audit.sql"
  - "packages/api/src/db/migrations/V15__drop_project_group_name.sql"
  - "packages/api/src/routes/changesets.js"
  - "packages/api/src/routes/imports.js"
  - "packages/api/src/routes/workspaces.js"
  - "packages/api/src/services/changeEngine.js"
  - "packages/api/src/services/liteImport/evaluate.js"
  - "packages/api/src/services/liteImport/index.js"
  - "packages/api/tests/changesets.test.js"
  - "packages/api/tests/import-malicious.test.js"
  - "packages/api/tests/imports.test.js"
  - "packages/app/src/components/edit/AllDeliverablesDialog.tsx"
  - "packages/app/src/components/edit/ConfirmDialog.tsx"
  - "packages/app/src/components/edit/DeliverablePanel.tsx"
  - "packages/app/src/components/edit/DependencyPicker.tsx"
  - "packages/app/src/components/edit/DragTooltip.tsx"
  - "packages/app/src/components/edit/GroupsDialog.tsx"
  - "packages/app/src/components/edit/ImportDialog.tsx"
  - "packages/app/src/components/edit/UndoToast.tsx"
  - "packages/app/src/components/layout/SaasHeader.tsx"
  - "packages/app/src/hooks/useChangeSet.ts"
  - "packages/app/src/hooks/useMilestoneDrag.ts"
  - "packages/app/src/hooks/useUndoToast.ts"
  - "packages/app/src/pages/DashboardPage.tsx"
  - "packages/core/src/adapter.js"
  - "packages/core/src/applyOps.js"
  - "packages/core/src/configValidator.js"
  - "packages/core/src/cycles.js"
  - "packages/core/src/editModel.js"
  - "packages/core/src/liteImport.js"
  - "packages/core/src/ops.js"
  - "tests/guards/no-exec-import.test.js"
covered_digest: "v3:sha256:61563f9f97512f6f8927254df38fc59848d9ac4e1919088ff1ee2a781ba6f915"
behavior_unverified: 0
overrides_applied: 0
re_verification: false
human_verification:
  - test: "Drag a marker near the left and right viewport edges, and on a deliverable with a 12-character milestone key (the longest the UI-SPEC backstop allows)"
    expected: "The drag tooltip flips to stay inside the viewport, the 12-character key does not clip or overflow the tooltip, and the marker still lands on the dropped date"
    why_human: "WINDOWS.md entry 2 (open, unrun-verify). The parity browser specs cover grab cursor, pointer-driven drag and overlap, but not tooltip flip at viewport edges or the 12-character key. jsdom has no layout."
  - test: "In a running stack (docker compose or dev servers, real Auth0 login as an editor), open Import Lite config, upload a real config_*.js sample, read the report, confirm, then switch to the new workspace"
    expected: "The report lists counts and warnings, the preview looks like Lite for that file, confirm creates a new workspace that is selected, the existing workspace is untouched, and the notice 'Imported {name} as a new workspace.' shows"
    why_human: "The import-vs-lite parity spec serves the preview as the workspace payload and the dialog flow is covered by jsdom and API tests, but no automated test drives dialog -> live API -> new workspace in a real browser."
  - test: "As an editor, delete a deliverable that has inbound and outbound dependencies, press Undo in the toast, then press Ctrl/Cmd+Z after a second edit"
    expected: "The deliverable returns with its milestones and dependencies (new id, at the end of its group per WR-02), the toast shows 'Change undone.', and the keyboard shortcut undoes the latest change only"
    why_human: "Toast popover top-layer behavior, hover/focus timer pause and keyboard shortcut are real-browser behaviors that jsdom only approximates."
---

# Phase 3: Change Engine, Manual Editing & Lite Import Verification Report

**Phase Goal:** Editors can build and maintain a roadmap in the browser, or bring in an existing Lite roadmap, through one validated, role-checked write path
**Verified:** 2026-12-05
**Status:** human_needed
**Re-verification:** No, initial verification

## Goal Achievement

The goal is achieved in code. There is exactly one roadmap write path (`POST /workspaces/:workspaceId/changesets`), the legacy project write routes are gone, and the import route builds a new workspace from a literal-only parse of the uploaded file. I re-ran the suites myself (see Behavioral Spot-Checks). The status is `human_needed` only because Step 8 produced three real-browser items, one of which is an open WINDOWS.md entry. There are no failed truths and no blockers.

### Observable Truths (ROADMAP success criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | An editor can create, edit and delete deliverables in a side panel, create/rename/reorder/delete groups, set or change milestone dates per workflow step, and changes persist and render on the timeline | ✓ VERIFIED | `DeliverablePanel.tsx` (797 lines, edit and add modes, delete via `ConfirmDialog`), `GroupsDialog.tsx` (545), `AllDeliverablesDialog.tsx`, all mounted in `DashboardPage.tsx` behind `can('editor')`. Every write goes through `useChangeSet` -> `api.postChangeSet`. API tests in `changesets.test.js` pass for `task.create/update/delete`, `milestone.set` (date saved, version 2), `group.create/rename/move/delete`, settings widening. After a save, `invalidateQueries` refetches the snapshot, which `apiToRoadmap` renders in `LiteRoadmapView`. Parity suite renders the same page against Lite (100 pass). |
| 2 | An editor can add and remove dependencies with a picker, a loop at milestone granularity is rejected with a clear message, and the editor can drag milestone dates on the timeline | ✓ VERIFIED | `DependencyPicker.tsx` (From/To milestone pickers) shows core's `formatCycleMessage` text from an `applyOps` dry run, and the server's 422 CYCLE in the same place. API: `D-09: an edge that closes a loop answers 422 CYCLE ... and writes nothing`, and `two parallel edges that together form a loop: one 200 and one 422 CYCLE`. Drag: `useMilestoneDrag.ts` + `useOptimisticChangeSet` post one `milestone.set` with the loaded version; rollback and a conflict toast on error. `interactions.spec.ts` (real Chromium) asserts one `milestone.set` with a later date and nothing else moving. |
| 3 | An editor can undo a delete or edit from a toast, and a concurrent change is surfaced as "refresh" rather than silently overwritten | ✓ VERIFIED (with warnings WR-01, WR-02, WR-05) | `UndoToast.tsx` / `useUndoToast.ts` post the API-returned `inverse` through the same endpoint with the same version check. API: `the inverse of a delete, posted back, recreates the deliverable ... and its milestones`; `group.delete ... its inverse restores group and memberships`; `D-13 ... inverse restores both edges`. Conflict: `stale expected version: 409 CONFLICT ... no rows or audit rows change`, `two parallel change sets on one deliverable: exactly one 200, one 409, version rises by one`, workspace row `FOR UPDATE` lock test. UI: `DeliverablePanel.tsx:235` detects `409 CONFLICT` and shows "Someone else changed this {noun}. Refresh to see their version."; the drag path shows the same via `showError`. Prohibition (no silent overwrite) holds because `applyChangeSet` runs `checkVersions: true` and a 4xx rolls back. Fidelity gaps are logged under Anti-Patterns. |
| 4 | A viewer sees a read-only UI, and the API rejects the viewer's writes | ✓ VERIFIED | UI: `SaasHeader.tsx` renders `ViewOnlyBadge` instead of the editing buttons for non-editors; `DashboardPage.tsx` passes no `editing` prop and mounts no panel, dialogs or import for viewers; the parity viewer/editor matrix covers it. API: `changesets.js`, `imports.js` (both routes) use `fastify.requireRole('editor')`. Tests: `viewer posting a change set: 403 and nothing changes`, `a viewer gets 403 from the preview route`, `a viewer gets 403 from confirm and no workspace is created`, `the role is read per request, so a member demoted to viewer gets 403 on the next write`. Old `routes/projects.js` no longer exists, so no side door remains. |
| 5 | A user can upload a Lite `config.js` and see a preview with a validation report without the file ever being executed, and on confirm gets a new roadmap that renders identically to Lite | ✓ VERIFIED | Evaluator `services/liteImport/evaluate.js` parses with `acorn` and walks a whitelist (object, list, text, number, true/false/null, signed number); `__proto__`, `constructor`, `prototype` keys rejected; depth, node and error caps. No `eval`, `new Function` or `vm` in `packages/*/src` (grep clean). `import-malicious.test.js`: 40+ hostile sources (IIFE, `process.exit`, dynamic import, getters, spread, computed keys, tagged templates, `module.exports`) each refused with a reported error and a sentinel never written. `tests/guards/no-exec-import.test.js` passes in root `npm test`. Preview and confirm routes are editor-only. `imports.test.js`: `confirm ... the saved workspace equals the preview` for `config_base.js`, the minimal and the complex fixtures; a client-sent model is never read. Rendering: `ImportDialog.tsx` shows the report and a read-only `LiteRoadmapView variant="preview"`; `import-vs-lite.spec.ts` compares 3 configs x 2 themes against Lite with a frozen today. Accepted scope decision: 500-op cap (`TOO_LARGE`), not a gap. |

**Score:** 5/5 truths verified (0 present-but-behavior-unverified)

All behavior-dependent truths (cancellation, version bump, rollback, inverse, concurrency ordering) have a named passing test, so none is left at `PRESENT_BEHAVIOR_UNVERIFIED`.

### Plan-level must-haves spot-checked (03-06, the central engine)

| Truth | Status | Evidence |
|-------|--------|----------|
| Single write path: authenticate -> setRequestContext -> requireRole('editor') -> engine on `request.dbClient` | ✓ | `routes/changesets.js` preHandler chain and `applyChangeSet(request.dbClient, ...)`; no `pool` import in the file |
| `SELECT ... FOR UPDATE` on the workspace row; snapshot scoped by `workspace_id`; `rowCount` asserted | ✓ | `changeEngine.js` `applyChangeSet`, `loadSnapshot` (every query filters on `workspace_id`), `runExpecting` |
| 200/404/409/422 body shapes with `code` | ✓ | `statusOf`, `errorBody`; tests above |
| Stray 23505 answers 422 DUPLICATE_NAME | ✓ | `catch (err) { if (err.code === '23505') ... }`; test `a stray unique violation (WR-06)` |
| Audit rows carry the change set id | ✓ | `set_config('app.current_change_set_id', ...)` and test `audit rows carry the change set id` |

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `packages/core/src/applyOps.js` (1211 lines), `ops.js`, `editModel.js`, `cycles.js` | Op vocabulary, reducer, inverse, cycle detection | ✓ VERIFIED | Substantive; imported by `changeEngine.js` and by the app's `useChangeSet` (optimistic dry run) |
| `packages/api/src/services/changeEngine.js` | `loadSnapshot`, `writeResolved`, `bumpVersions`, `applyChangeSet` | ✓ VERIFIED | Wired from `routes/changesets.js` and from the import service |
| `packages/api/src/routes/changesets.js`, `imports.js` | Write and import routes | ✓ VERIFIED | Registered; tests exercise them through the server |
| `packages/api/src/services/liteImport/evaluate.js`, `index.js` | Literal-only parse, preview, confirm | ✓ VERIFIED | Wired from `imports.js`; core `buildLiteImport` used |
| `V14__groups_versions_audit.sql`, `V15__drop_project_group_name.sql` | Groups table, versions, audit, drop legacy column | ✓ VERIFIED (see WR-03) | Applied by the test DB wrapper; `migration-v14.test.js` passes |
| `packages/app/src/components/edit/*` | Panel, picker, groups, all-deliverables, import, toast, confirm, tooltip | ✓ VERIFIED | All imported and mounted in `DashboardPage` / `DeliverablePanel` |
| `packages/app/src/hooks/useChangeSet.ts`, `useMilestoneDrag.ts`, `useUndoToast.ts` | Write, drag, undo | ✓ VERIFIED | Used by panel, page and Lite grid |

### Key Link Verification

| From | To | Via | Status |
|------|----|-----|--------|
| `routes/changesets.js` | `services/changeEngine.js` | `applyChangeSet(request.dbClient` | WIRED |
| `changeEngine.js` | `@roadmapsnap/core` | `applyOps, payloadToModel` | WIRED |
| `DeliverablePanel.tsx` | `useUndoToast` | `undoToast.show({ ... inverse })` | WIRED |
| `useUndoToast.ts` | change set endpoint | undo posts `inverse` | WIRED |
| `DashboardPage.tsx` | `useOptimisticChangeSet` -> `onMoveMilestone` -> `LiteRoadmapView editing` | drag | WIRED |
| `ImportDialog.tsx` | `api.previewLiteImport` / `api.confirmLiteImport` | useMutation | WIRED |
| `SaasHeader.tsx` | role | `useRole().can('editor')` | WIRED |

### Data-Flow Trace (Level 4)

| Artifact | Data | Source | Real Data | Status |
|----------|------|--------|-----------|--------|
| `LiteRoadmapView` in `DashboardPage` | `config` | `useWorkspaceProjects` -> `GET /workspaces/:id/projects` -> `loadSnapshot` SQL -> `apiToRoadmap` | Yes (DB queries) | FLOWING |
| `ImportDialog` preview | `config` | `POST /imports/lite/preview` -> `previewLiteImport` -> `buildLiteImport` | Yes (parsed file) | FLOWING |
| `DeliverablePanel` | `project`, `payload` | the same snapshot query, refetched after each write | Yes | FLOWING |

### Behavioral Spot-Checks (run by this verifier on the final tree)

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Root Lite and core suite | `npm test` | 773 pass / 0 fail | ✓ PASS |
| App suite | `npm test -w @roadmapsnap/app` | 450 pass (22 files) | ✓ PASS |
| API suite against Docker Postgres | `sh packages/api/scripts/with-test-db.sh npm test -w @roadmapsnap/api` | 295 pass / 0 fail | ✓ PASS |
| Engine, import and malicious fixtures | `node --test tests/changesets.test.js tests/imports.test.js tests/import-malicious.test.js` | 78 pass / 0 fail | ✓ PASS |
| Core and app typecheck | `npm run typecheck -w @roadmapsnap/core` / `-w @roadmapsnap/app` | exit 0 both | ✓ PASS |
| Config validation | `npm run validate` | "Config is valid" | ✓ PASS |
| Lite-vs-SaaS parity, import, viewer/editor and real drag | `npm -w @roadmapsnap/parity run test:docker` | 100 passed | ✓ PASS |

`npm run build` was not re-run by me; the orchestrator reports it green.

### Probe Execution

No `probe-*.sh` scripts are declared by this phase. Step 7c: not applicable.

### Requirements Coverage

Every ID from the phase and every PLAN `requirements:` field is accounted for. `REQUIREMENTS.md` maps no extra ID to Phase 3, so there are no orphans.

| Requirement | Source Plans | Description | Status | Evidence |
|-------------|--------------|-------------|--------|----------|
| EDIT-01 | 03-01, 03-06, 03-07, 03-09, 03-10, 03-11, 03-12, 03-14, 03-18, 03-19 | Create, edit, delete deliverables in a side panel | ✓ SATISFIED | Truth 1 |
| EDIT-02 | 03-05, 03-07, 03-15, 03-16 | Create, rename, reorder, delete groups (first-class table) | ✓ SATISFIED | V14, group ops, `GroupsDialog`, group API tests incl. concurrency |
| EDIT-03 | 03-01, 03-12, 03-17 | Set and change milestone dates per workflow step | ✓ SATISFIED | `milestone.set` tests, panel date inputs, drag |
| EDIT-04 | 03-05, 03-15, 03-16 | Dependency picker, cycles rejected at milestone granularity | ✓ SATISFIED | `cycles.js`, `DependencyPicker`, API CYCLE tests |
| EDIT-05 | 03-17, 03-19 | Drag milestone dates | ✓ SATISFIED | `useMilestoneDrag`, real-browser spec |
| EDIT-06 | 03-01, 03-14, 03-15, 03-16, 03-17 | Undo from a toast | ✓ SATISFIED (warnings WR-01, WR-02, WR-05) | Truth 3 |
| EDIT-07 | 03-01, 03-06, 03-09, 03-12, 03-14, 03-17 | Conflict detected, user told to refresh | ✓ SATISFIED | 409 tests, banner, toast |
| EDIT-08 | 03-06, 03-09, 03-10, 03-11, 03-12, 03-13, 03-18, 03-19 | Viewers read-only UI, API rejects writes | ✓ SATISFIED | Truth 4 |
| IMP-01 | 03-08, 03-13, 03-18 | Upload `config.js`, preview and validation report, never executed | ✓ SATISFIED | Truth 5 |
| IMP-02 | 03-13, 03-18, 03-19 | Confirm creates a new roadmap that renders like Lite | ✓ SATISFIED | Truth 5 |

### Anti-Patterns and Open Review Findings

Debt-marker scan (`TBD|FIXME|XXX`) over `packages/core/src`, `packages/api/src`, `packages/app/src` (non-test): none found. No stubs, hollow props or `eval`-class calls found. `03-REVIEW.md` reports 0 critical, 5 warnings, 6 info, all open. I confirmed the following against the code; none breaks a success criterion.

| Finding | Severity | Verified in code | Impact on goal |
|---------|----------|------------------|----------------|
| WR-01 `group.move` + `group.delete` in one set: undo restores wrong order | ⚠️ Warning | Review reproduction accepted; UI only sends single-op group sets today | Latent until Phase 5 sends multi-op sets. Fix before Phase 5 prompt work. |
| WR-02 undone delete re-creates at end of group with a new id and version 1 | ⚠️ Warning | Confirmed: `task.create` sets `displayOrder = max + 1` (`applyOps.js:396-397`); inverse has no order field | D-13 explicitly allows new ids, so EDIT-06 holds; order is not restored and the toast says "Change undone." |
| WR-03 V15 drops `group_name` / `group_order` with no guard that V14 backfilled | ⚠️ Warning | Confirmed: `V15` has no guard | Only bites when migrating as a non-superuser owner; data-loss risk on that path |
| WR-04 Import button disabled while the org has no workspace | ⚠️ Warning | Confirmed: `SaasHeader.tsx` `disabled={!hasWorkspace}`; `NoWorkspaces` offers nothing | Import works whenever a workspace exists. The zero-workspace first run is ORG-02 in Phase 6 ("create with AI, import Lite config, or start blank"), so this is covered later |
| WR-05 failed undo is silent if the toast was replaced or dismissed mid-flight | ⚠️ Warning | Review analysis accepted | Server still refuses the write (no overwrite), but the user may believe it was undone |
| IN-01 to IN-06 | ℹ️ Info | Not individually re-verified | Fidelity and robustness notes |
| WINDOWS.md #2 `unrun-verify` (drag tooltip flip, 12-char key) | ⚠️ Warning | Open in ledger | Routed to human verification below. With `workflow.windows_enforce`, `/gsd-ship` blocks while it is open. |

Also noted: `deferred-items.md` records the Phase 2 `PageStates` error titles using `text-danger` (low contrast on dark). It is a styling follow-up, not a Phase 3 truth.

### Deferred Items

| # | Item | Addressed In | Evidence |
|---|------|--------------|----------|
| 1 | Guided empty state for an org with no workspace (import or start blank) | Phase 6 | ROADMAP Phase 6 SC4 / ORG-02 |

### Human Verification Required

### 1. Drag tooltip at viewport edges and with a 12-character key

**Test:** Drag a marker near the left and right edges of the viewport, and on a deliverable whose milestone key is 12 characters.
**Expected:** The tooltip flips to stay on screen, the long key does not clip, and the marker lands on the dropped date.
**Why human:** WINDOWS.md #2 (open). jsdom has no layout and the parity specs do not cover these two cases.

### 2. End-to-end import in a real browser against the live API

**Test:** As an editor, upload a real `js/config_*.js` sample, review the report, confirm, and switch to the new workspace.
**Expected:** The report and preview match the file, a new workspace is created and selected, the existing one is untouched, and the "Imported {name} as a new workspace." notice appears.
**Why human:** The parity spec serves the preview as the payload, and the dialog is covered only by jsdom and API tests, so nothing drives dialog -> API -> new workspace in one real run.

### 3. Undo toast in a real browser

**Test:** Delete a deliverable that has dependencies, press Undo, then edit again and press Ctrl/Cmd+Z.
**Expected:** The deliverable and its dependencies return, "Change undone." shows, and the shortcut undoes only the latest change.
**Why human:** Popover top-layer behavior, hover/focus timer pause and the keyboard shortcut are real-browser behaviors.

### Gaps Summary

No gaps. All five roadmap success criteria and all ten requirement IDs are backed by code and by tests I ran myself. The write path is single and role-checked, the legacy project routes are removed, import never executes uploaded code (malicious-fixture and guard tests pass), and versioned writes return 409 rather than overwriting.

Before Phase 5 builds on this, address WR-01 and WR-02 (undo fidelity) and WR-03 (migration guard). WR-04 is deferred to Phase 6, and WR-05 is a small robustness fix. The three human items above need a real browser run, and closing WINDOWS.md #2 is what unblocks `/gsd-ship` under `windows_enforce`.

---

_Verified: 2026-12-05_
_Verifier: Claude (gsd-verifier)_
