---
phase: 03-change-engine-manual-editing-lite-import
verified: 2026-12-20T18:30:00Z
status: passed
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
  - "packages/api/tests/migration-v15.test.js"
  - "packages/app/src/components/edit/AllDeliverablesDialog.tsx"
  - "packages/app/src/components/edit/ConfirmDialog.tsx"
  - "packages/app/src/components/edit/DeliverablePanel.tsx"
  - "packages/app/src/components/edit/DependencyPicker.tsx"
  - "packages/app/src/components/edit/DragTooltip.tsx"
  - "packages/app/src/components/edit/GroupsDialog.tsx"
  - "packages/app/src/components/edit/ImportDialog.tsx"
  - "packages/app/src/components/edit/UndoToast.test.tsx"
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
  - "packages/core/tests/applyOps.test.js"
  - "packages/core/tests/inverse.test.js"
  - "tests/guards/no-exec-import.test.js"
covered_digest: "v3:sha256:839aad5ae342a38cb9ea332b8d81221250f5752029e6d318e8ac57c3407064ab"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 5/5
  gaps_closed: []
  gaps_remaining: []
  regressions: []
advisory:
  - finding: "WR-01 (incremental review): hoistGroupRestores in packages/core/src/applyOps.js moves a group's group.create ahead of the group.move undo ops when one change set contains group.delete G, group.move, and task.delete of a member of G. The inverse then restores the wrong group order. No UI path builds such a set (every UI group/task delete sends a single op). Reachable only by a direct API caller and by the Phase 5 multi-op AI sets."
    category: other
    reason: "Reproduced by this verifier (scratchpad min.mjs: groups come back Platform, Ops, Data instead of Platform, Data, Ops). Not a success-criterion failure: no data is lost, the write is still version-checked, and only the order of groups after an undo is wrong. Fix before Phase 5 sends multi-op change sets."
    evidence_status: "reproduced"
  - finding: "IN-01: the V15 guard aborts for any migrating role that is neither superuser nor BYPASSRLS, including on a fresh empty database."
    category: other
    reason: "Intentional trade-off documented in migrations/README.md. Affects only a deploy that migrates as a plain non-bypass owner. Fix is optional (skip check 1 when no data could be hidden) or name the role in deploy notes."
    evidence_status: "code read; migration-v15 test passes"
  - finding: "IN-02: a late undo failure (WR-05 path) replaces a newer undo toast shown for a second change."
    category: other
    reason: "Follows from the last-change-only rule (D-12). Untested and unstated; optional comment or test."
    evidence_status: "code read"
---

# Phase 3: Change Engine, Manual Editing & Lite Import Verification Report

**Phase Goal:** Editors can build and maintain a roadmap in the browser, or bring in an existing Lite roadmap, through one validated, role-checked write path
**Verified:** 2026-12-20
**Status:** passed
**Re-verification:** Yes. Refresh of the 2026-12-05 report after review-fix commits (WR-01/02/03/05) changed four source files, with the three human checks now resolved by UAT.

## Goal Achievement

The goal is achieved. There is one roadmap write path (`POST /workspaces/:workspaceId/changesets`); the old `routes/projects.js` no longer exists; import builds a new workspace from a literal-only parse of the uploaded file. The prior report was `human_needed` because of three real-browser items. `03-UAT.md` (status `complete`, 3 passed, 0 issues, 0 gaps) now covers all three, so Step 8 produces no remaining items.

I re-ran the suites on the current tree (below) and re-read the four files changed by the review-fix commits. One residual defect in the WR-01 fix was found by the incremental code review and reproduced by me. It is outside every UI-reachable path and outside the roadmap success criteria, so it is recorded as an advisory warning, not a gap (see "Review findings weighed").

### Observable Truths (ROADMAP success criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | An editor can create, edit and delete deliverables in a side panel, create/rename/reorder/delete groups, set or change milestone dates per workflow step, and changes persist and render on the timeline | ✓ VERIFIED | `DeliverablePanel.tsx`, `GroupsDialog.tsx`, `AllDeliverablesDialog.tsx` mounted in `DashboardPage.tsx` behind `can('editor')`. Writes go through `useChangeSet` to the change-set endpoint. `changesets.test.js` passes in the 298/298 API run. No regressions from the review-fix commits: the `task.create` `displayOrder` field is validated (`ops.js` kind `order`, 0..2,000,000,000) and the engine persists `display_order` (`changeEngine.js:188-224`). |
| 2 | An editor can add and remove dependencies with a picker, a loop at milestone granularity is rejected with a clear message, and the editor can drag milestone dates | ✓ VERIFIED | `DependencyPicker.tsx`, `cycles.js`, API `422 CYCLE` tests, `useMilestoneDrag.ts`. Unchanged by the fix commits. UAT test 1 (drag tooltip edges and 12-character key) passed in a real browser. |
| 3 | An editor can undo a delete or edit from a toast, and a concurrent change is surfaced as "refresh" rather than silently overwritten | ✓ VERIFIED | `useUndoToast.ts` still posts the API-returned `inverse` through the same endpoint with the same version check. WR-05 fix confirmed in the diff: `mutateAsync` in an async `run`, `mountedRef` guard, `sentRef` still stops a double send; 26 `UndoToast.test.tsx` tests pass (two new ones cover replaced and dismissed toasts). WR-02 fix confirmed: `task.delete` inverse now carries `displayOrder`, and `opTaskCreate` honors it. UAT test 3 passed in a real browser (delete with dependencies, Undo, Ctrl/Cmd+Z). The residual WR-01 case is not reachable from the UI (see below). Conflict path unchanged: `checkVersions` stays on, 409 CONFLICT shows "refresh". |
| 4 | A viewer sees a read-only UI, and the API rejects the viewer's writes | ✓ VERIFIED | `SaasHeader.tsx` `ViewOnlyBadge`, `fastify.requireRole('editor')` on `changesets.js` and both `imports.js` routes, API viewer-403 tests in the passing 298. Unchanged by the fix commits. |
| 5 | A user can upload a Lite `config.js`, see a preview with a validation report without the file being executed, and on confirm gets a new roadmap that renders identically to Lite | ✓ VERIFIED | Acorn whitelist evaluator `evaluate.js`; `no-exec-import.test.js` passes (3/3); grep of `packages/*/src` for `eval(`, `new Function`, `node:vm` is clean; `import-malicious.test.js` and `imports.test.js` in the passing API run. UAT test 2 passed (import end to end in a real browser: report, confirm, new workspace selected, existing workspace untouched, notice shown). The 03-19 parity run covered render fidelity against Lite. |

**Score:** 5/5 truths verified (0 present-but-behavior-unverified)

Behavior-dependent truths (undo inverse, version bump, rollback, concurrency) each have a named passing test, plus the real-browser UAT for the toast and keyboard undo.

### Review findings weighed (affect-goal decision)

| Finding | Source | Verdict |
|---------|--------|---------|
| WR-01 residual: group order wrong after undoing `group.delete G` + `group.move` + `task.delete` (member of G) in one set | 03-REVIEW.md, **reproduced by me** with the fixture (`min.mjs`: result Platform, Ops, Data; expected Platform, Data, Ops; inverse order shows `group.create` hoisted ahead of `group.move G1 -> 0`). `hoistGroupRestores` at `applyOps.js:1044-1056` is as the review describes. | Warning, not a gap. Every UI producer sends a single-op set (`DeliverablePanel.tsx:393`, `GroupsDialog.tsx:280` and `:303`), so no toast in the shipped UI can hit it. A direct API editor, or Phase 5 AI change sets, can. Impact is order only; no row is lost and the inverse stays version-checked. The success criterion (undo from a toast, no silent overwrite) holds. Must be fixed before Phase 5 builds multi-op sets; the review supplies a fix and says to add `task.delete` to the random-walk test (which currently never emits it, so the suite cannot see this). |
| IN-01: V15 guard blocks a fresh install for a non-superuser, non-BYPASSRLS migrator | 03-REVIEW.md; guard text read in `V15__drop_project_group_name.sql:15-24` | Info. Intentional safety trade-off (irreversible drop), documented in the migrations README. `migration-v15.test.js` passes inside the 298. |
| IN-02: late undo failure replaces a newer undo toast | 03-REVIEW.md; `useUndoToast.ts` read | Info. Follows from D-12 (last change only); the failure is reported rather than lost. |
| WR-04 (Import disabled with zero workspaces) | 03-REVIEW-DISPOSITION.md `skipped` | Deferred to Phase 6 (ORG-02), see Deferred Items. |
| IN-03 to IN-06 | 03-REVIEW-DISPOSITION.md `open` | Info only, not individually re-verified, none touches a success criterion. |

### Deferred Items

| # | Item | Addressed In | Evidence |
|---|------|--------------|----------|
| 1 | Guided empty state for an org with no workspace (import or start blank) | Phase 6 | ROADMAP Phase 6 SC4 / ORG-02 |

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `packages/core/src/applyOps.js`, `ops.js`, `editModel.js`, `cycles.js` | Op vocabulary, reducer, inverse, cycle detection | ✓ VERIFIED | Substantive; core typecheck exit 0; 781 root tests include core suites. Fix-commit changes read and consistent with their tests. |
| `packages/api/src/services/changeEngine.js`, `routes/changesets.js`, `routes/imports.js` | Single write path and import routes | ✓ VERIFIED | Wired; `request.dbClient` only. |
| `packages/api/src/services/liteImport/*` | Literal-only parse, preview, confirm | ✓ VERIFIED | Wired from `imports.js`. |
| `V14__groups_versions_audit.sql`, `V15__drop_project_group_name.sql` | Groups table, versions, audit; drop legacy columns behind a guard | ✓ VERIFIED | `migration-v15.test.js` passes. |
| `packages/app/src/components/edit/*`, `hooks/useChangeSet.ts`, `useMilestoneDrag.ts`, `useUndoToast.ts` | Panel, picker, groups, import, toast, drag, undo | ✓ VERIFIED | Imported and mounted in `DashboardPage` / `DeliverablePanel`; app typecheck exit 0. |

### Key Link Verification

| From | To | Via | Status |
|------|----|-----|--------|
| `routes/changesets.js` | `services/changeEngine.js` | `applyChangeSet(request.dbClient` | WIRED |
| `changeEngine.js` | `@roadmapsnap/core` | `applyOps, payloadToModel` | WIRED |
| `DeliverablePanel.tsx` / `GroupsDialog.tsx` | `useUndoToast` | `undoToast.show({ ... inverse })` | WIRED |
| `useUndoToast.ts` | change set endpoint | `mutateAsync(inverse)` | WIRED |
| `DashboardPage.tsx` | `useOptimisticChangeSet` -> drag -> `LiteRoadmapView editing` | drag | WIRED |
| `ImportDialog.tsx` | `api.previewLiteImport` / `confirmLiteImport` | useMutation | WIRED |
| `SaasHeader.tsx` | role | `useRole().can('editor')` | WIRED |

### Data-Flow Trace (Level 4)

| Artifact | Data | Source | Real Data | Status |
|----------|------|--------|-----------|--------|
| `LiteRoadmapView` in `DashboardPage` | `config` | `GET /workspaces/:id/projects` -> `loadSnapshot` SQL -> `apiToRoadmap` | Yes | FLOWING |
| `ImportDialog` preview | `config` | `POST /imports/lite/preview` -> `buildLiteImport` | Yes | FLOWING |
| undo toast `inverse` | `inverse` | engine response of the delete/edit change set | Yes | FLOWING |

### Behavioral Spot-Checks (run by this verifier on the current tree)

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Root Lite and core suites | `npm test` | 781 pass / 0 fail | ✓ PASS |
| App suite | `npm test -w @roadmapsnap/app` | 452 pass (22 files) | ✓ PASS |
| API suite on Docker Postgres (includes changesets, imports, import-malicious, migration-v15) | `sh packages/api/scripts/with-test-db.sh npm test -w @roadmapsnap/api` | 298 pass / 0 fail | ✓ PASS |
| Core typecheck | `npm run typecheck -w @roadmapsnap/core` | exit 0 | ✓ PASS |
| App typecheck | `npm run typecheck -w @roadmapsnap/app` | exit 0 | ✓ PASS |
| No-exec import guard | `node --test tests/guards/no-exec-import.test.js` | 3 pass / 0 fail | ✓ PASS |
| WR-01 residual repro | `node .../scratchpad/min.mjs` | group order `Platform, Ops, Data` (expected `Platform, Data, Ops`) | ⚠️ CONFIRMED (advisory) |

Not re-run by me: the Playwright parity suite (`test:docker`, 100 passed on 2026-12-05; none of the fix commits touch a rendering file) and `npm run build` / `npm run validate`.

### Probe Execution

No `probe-*.sh` scripts are declared by this phase. Step 7c: not applicable.

### Requirements Coverage

Every ID in the phase list and in every PLAN `requirements:` field (EDIT-01 to EDIT-08, IMP-01, IMP-02) appears in `REQUIREMENTS.md`, marked `[x]` and `Complete` in the traceability table for Phase 3. `REQUIREMENTS.md` maps no other ID to Phase 3, so there are no orphans.

| Requirement | Source Plans | Description | Status | Evidence |
|-------------|--------------|-------------|--------|----------|
| EDIT-01 | 03-01, 03-06, 03-07, 03-09 to 03-12, 03-14, 03-18, 03-19 | Create, edit, delete deliverables in a side panel | ✓ SATISFIED | Truth 1 |
| EDIT-02 | 03-05, 03-07, 03-15, 03-16 | Groups: create, rename, reorder, delete | ✓ SATISFIED | V14, group ops, `GroupsDialog`, API group tests |
| EDIT-03 | 03-01, 03-12, 03-17 | Set and change milestone dates per workflow step | ✓ SATISFIED | `milestone.set` tests, panel, drag |
| EDIT-04 | 03-05, 03-15, 03-16 | Dependency picker; milestone-level cycle rejection | ✓ SATISFIED | `cycles.js`, `DependencyPicker`, CYCLE tests |
| EDIT-05 | 03-17, 03-19 | Drag milestone dates | ✓ SATISFIED | `useMilestoneDrag`; UAT test 1 |
| EDIT-06 | 03-01, 03-14 to 03-17 | Undo from a toast | ✓ SATISFIED (advisory: WR-01 residual, IN-02) | Truth 3; UAT test 3 |
| EDIT-07 | 03-01, 03-06, 03-09, 03-12, 03-14, 03-17 | Conflict detected, user told to refresh | ✓ SATISFIED | 409 tests, panel banner, drag toast |
| EDIT-08 | 03-06, 03-09 to 03-13, 03-18, 03-19 | Viewer read-only UI; API rejects writes | ✓ SATISFIED | Truth 4 |
| IMP-01 | 03-08, 03-13, 03-18 | Upload `config.js`, preview and report, never executed | ✓ SATISFIED | Truth 5; UAT test 2 |
| IMP-02 | 03-13, 03-18, 03-19 | Confirm creates a new roadmap that renders like Lite | ✓ SATISFIED | Truth 5; UAT test 2 |

### Anti-Patterns Found

Debt-marker scan (`TBD|FIXME|XXX`) over `packages/{core,api,app}/src` (non-test): none. `eval(`, `new Function`, `node:vm`: none. No stubs or hollow props in the changed files.

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| `packages/core/src/applyOps.js` | 1044-1056 | `hoistGroupRestores` reorders group restores relative to `group.move` undo ops | ⚠️ Warning | Wrong group order after undo of a combined multi-op set; not reachable from the shipped UI. Tracked as advisory, fix before Phase 5. |
| `packages/core/tests/inverse.test.js` | random-walk | Random walk never emits `task.delete` or `task.update` | ℹ️ Info | Why the suite did not catch the WR-01 residual. |

### Broken Windows Ledger

`.planning/WINDOWS.md` entry 2 (`unrun-verify`, `DragTooltip.tsx`: tooltip flip at viewport edges and the 12-character key) is still `open` in the ledger, though UAT test 1 passed on 2026-12-20 and covers exactly that. The evidence is in place; the ledger row just needs marking: `gsd-tools windows fixed 2`. I did not edit the ledger. `workflow.windows_enforce` is not set in `.planning/config.json`, so it is not currently blocking, but the row should be closed for the record.

### Human Verification Required

None. The three items from the previous report (drag tooltip edges and 12-character key, Lite import end to end, delete / undo toast / keyboard undo) all passed in `03-UAT.md` on 2026-12-20.

### Gaps Summary

No gaps. All five roadmap success criteria and all ten requirement IDs are backed by code and by tests I ran on the current tree. The review-fix commits WR-02, WR-03 and WR-05 are confirmed in the diff and their tests pass. WR-01 is fixed for the single-op sets the UI sends and for the combinations the new tests cover, but the incremental review's finding is real (I reproduced it): a set that deletes a group, moves another group, and deletes a member of the deleted group restores the wrong group order on undo. Carry this forward as a required fix before Phase 5 starts sending multi-op change sets, together with a `task.delete`/`task.update` extension of the random-walk test.

---

_Verified: 2026-12-20_
_Verifier: Claude (gsd-verifier)_
