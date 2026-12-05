---
phase: "3"
slug: "change-engine-manual-editing-lite-import"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-11-28"
---

# Phase 3 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. Source: `03-RESEARCH.md` § Validation Architecture.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Node built-in runner (`node --test`) for core, Lite and API; Vitest 2.1 + jsdom 25 + Testing Library for the app; Playwright 1.64.1 (Docker) for parity |
| **Config file** | none for node:test; `packages/app/vite.config.ts` (test block, `src/test/setup.ts`); `packages/parity/playwright.config.ts` |
| **Quick run command** | core: `node --test packages/core/tests/<file>.test.js`; API: `NODE_ENV=test node --test packages/api/tests/<file>.test.js`; app: `npm test -w @roadmapsnap/app -- <file>` |
| **Full suite command** | `npm test && npm run typecheck -w @roadmapsnap/core && npm test -w @roadmapsnap/api && npm run typecheck -w @roadmapsnap/app && npm test -w @roadmapsnap/app && npm run validate && npm run build` |
| **Estimated runtime** | ~120 seconds (excluding the Docker parity suite) |

---

## Sampling Rate

- **After every task commit:** Run the single test file for the touched module
- **After every plan wave:** Run the full suite command
- **Before `/gsd-verify-work`:** Full suite plus `npm -w @roadmapsnap/parity run test:docker` (viewer and editor roles, import preview parity) must be green
- **Max feedback latency:** 120 seconds

---

## Per-Task Verification Map

Filled by the planner per task. Requirement → test map from research:

| Requirement | Behavior | Test Type | Automated Command | File Exists | Status |
|-------------|----------|-----------|-------------------|-------------|--------|
| EDIT-01 | task create/update/delete ops; panel flow | unit + API + component | `node --test packages/core/tests/applyOps.test.js`; `NODE_ENV=test node --test packages/api/tests/changesets.test.js` | ✅ | ✅ green |
| EDIT-02 | group create/rename/move/delete; members to NULL; undo restores | unit + API + component | same + `GroupsDialog.test.tsx` | ✅ | ✅ green |
| EDIT-03 | `milestone.set` valid/invalid/clear; order warning | unit | `applyOps.test.js` | ✅ | ✅ green |
| EDIT-04 | cycle detection at milestone granularity; 422 `CYCLE` | unit + API + component | `cycles.test.js`; `changesets.test.js`; `DependencyPicker.test.tsx` | ✅ | ✅ green |
| EDIT-05 | `positionToDate` inverse across TZs; drag | unit + e2e | `timeline.test.js` under two TZs; parity `interactions.spec.ts` | ✅ | ✅ green |
| EDIT-06 | inverse round trip per op; toast undo; undo refused after intervening edit | unit + API + component | `inverse.test.js`; `changesets.test.js`; `UndoToast.test.tsx` | ✅ | ✅ green |
| EDIT-07 | stale `expected` → 409, zero rows written; parallel change sets → one 200, one 409 | API + component | `changesets.test.js` | ✅ | ✅ green |
| EDIT-08 | viewer writes → 403; read-only UI | API + component + tenant matrix | `changesets.test.js`; `tenant-isolation.test.js`; `SaasHeader.test.tsx` | ✅ | ✅ green |
| IMP-01 | malicious fixtures never execute; non-literal syntax reported with line | API + guard | `import-malicious.test.js`; `import-parse.test.js`; `tests/guards/no-exec-import.test.js` | ✅ | ✅ green |
| IMP-02 | import round trip; preview and created workspace render identically to Lite | unit + API + parity | `liteImport.test.js`; `imports.test.js`; parity `import-vs-lite.spec.ts` | ✅ | ✅ green |

### Per-task commands (from the plans)

`DB` below stands for `sh packages/api/scripts/with-test-db.sh` (created in 03-02 Task 1; mirrors api-ci.yml locally). Every task creates its own test file, so no `MISSING — Wave 0` sentinel is needed.

Plan ids follow the 2026-11-29 revision (19 plans): the old 03-02 split into 03-02 (V14, test DB) and 03-03 (image, CI); the old 03-06 into 03-07 (read shape) and 03-10 (route removal, V15, review triage); the old 03-08 into 03-09 (panel tracer, client) and 03-11 (header, badge, interim modals removed, affordance CSS). The other plans were renumbered: old 03-03..03-05 are 03-04..03-06, old 03-07 is 03-08, old 03-09 is 03-13, old 03-10 is 03-12, old 03-11..03-16 are 03-14..03-19.

| Task | Wave | Requirement | Automated Command | Status |
|------|------|-------------|-------------------|--------|
| 03-01 T1 | 1 | EDIT-03, EDIT-07 | `node --test packages/core/tests/applyOps.test.js packages/core/tests/dates.test.js packages/core/tests/purity.test.js && npm test && npm run typecheck -w @roadmapsnap/core` | ✅ green |
| 03-01 T2 | 1 | EDIT-01, EDIT-06 | `node --test packages/core/tests/applyOps.test.js packages/core/tests/inverse.test.js && npm test && npm run typecheck -w @roadmapsnap/core` | ✅ green |
| 03-02 T1 | 1 | EDIT-02, EDIT-07 | `DB node --test packages/api/tests/migration-v14.test.js packages/api/tests/rls-catalog.test.js packages/api/tests/seed-fresh.test.js` | ✅ green |
| 03-02 T2 | 1 | EDIT-02, EDIT-04 | `DB node --test packages/api/tests/helpers-db.test.js && DB npm test -w @roadmapsnap/api` | ✅ green |
| 03-03 T1 | 1 | IMP-01, EDIT-01 | `node --test tests/guards/ci-config.test.js && docker build -f packages/api/Dockerfile -t roadmapsnap-api:phase3 . && docker run ...` (see plan) | ✅ green |
| 03-03 T2 | 1 | IMP-01 | `node --test tests/guards/ci-config.test.js && npm test` | ✅ green |
| 03-04 T1 | 1 | EDIT-05 | `TZ=UTC node --test packages/core/tests/timeline.test.js && TZ=America/Los_Angeles node --test packages/core/tests/timeline.test.js && npm test && npm run typecheck -w @roadmapsnap/core` | ✅ green |
| 03-04 T2 | 1 | EDIT-05, EDIT-01 | `node --test packages/core/tests/viewModel.test.js packages/core/tests/timelineModel.test.js packages/core/tests/models.test.js tests/core/characterization.test.js tests/ui/liteHtml.test.js && npm test && npm run typecheck -w @roadmapsnap/core` | ✅ green |
| 03-05 T1 | 2 | EDIT-04 | `node --test packages/core/tests/cycles.test.js packages/core/tests/applyOps.test.js packages/core/tests/purity.test.js && npm test && npm run typecheck -w @roadmapsnap/core` | ✅ green |
| 03-05 T2 | 2 | EDIT-02, EDIT-06 | `node --test packages/core/tests/applyOps.test.js packages/core/tests/inverse.test.js packages/core/tests/adapter.test.js && npm test && npm run typecheck -w @roadmapsnap/core` | ✅ green |
| 03-06 T1 | 2 | EDIT-03, EDIT-08 | `DB node --test packages/api/tests/changesets.test.js packages/api/tests/tenant-isolation.test.js` | ✅ green |
| 03-06 T2 | 2 | EDIT-01, EDIT-06, EDIT-07 | `DB node --test packages/api/tests/changesets.test.js && DB npm test -w @roadmapsnap/api` | ✅ green |
| 03-07 T1 | 3 | EDIT-02, EDIT-04, EDIT-06 | `DB node --test packages/api/tests/changesets.test.js packages/api/tests/workspaces.test.js` (`projects.test.js` was retired in 03-10 with the project write routes) | ✅ green |
| 03-07 T2 | 3 | EDIT-02 | `npm test && npm run typecheck -w @roadmapsnap/core && DB node --test packages/api/tests/seed-dev.test.js && npm run typecheck -w @roadmapsnap/app && npm test -w @roadmapsnap/app` | ✅ green |
| 03-08 T1 | 3 | IMP-02 | `node --test tests/core/liteImportRoundTrip.test.js packages/core/tests/purity.test.js && npm test && npm run typecheck -w @roadmapsnap/core` | ✅ green |
| 03-08 T2 | 3 | IMP-01 | `node --test packages/core/tests/liteImport.test.js tests/core/configValidator.test.js tests/core/liteImportRoundTrip.test.js packages/core/tests/purity.test.js && npm test && npm run validate && npm run typecheck -w @roadmapsnap/core` | ✅ green |
| 03-09 T1 | 3 | EDIT-01, EDIT-08 | `npm run typecheck -w @roadmapsnap/app && npm test -w @roadmapsnap/app -- src/components/edit/DeliverablePanel.test.tsx src/components/lite/LiteTimelineGrid.test.tsx src/pages/DashboardPage.test.tsx` | ✅ green |
| 03-09 T2 | 3 | EDIT-07 | `npm run typecheck -w @roadmapsnap/app && npm test -w @roadmapsnap/app -- src/api/client.test.ts` | ✅ green |
| 03-10 T1 | 4 | EDIT-08, EDIT-01 | `DB npm test -w @roadmapsnap/api` | ✅ green |
| 03-10 T2 | 4 | EDIT-02 | `DB npm test -w @roadmapsnap/api` | ✅ green |
| 03-10 T3 | 4 | EDIT-01, EDIT-02 (Phase 2 WR triage) | `node -e "..."` triage check over `02-REVIEW-DISPOSITION.md` (see plan) | ✅ green |
| 03-11 T1 | 4 | EDIT-01, EDIT-08 | `npm run typecheck -w @roadmapsnap/app && npm test -w @roadmapsnap/app -- src/components/layout/SaasHeader.test.tsx src/pages/DashboardPage.test.tsx` | ✅ green |
| 03-11 T2 | 4 | EDIT-08 | `npm run typecheck -w @roadmapsnap/app && npm test -w @roadmapsnap/app && npm run build -w @roadmapsnap/app` plus the deletion and grep checks (see plan) | ✅ green |
| 03-11 T3 | 4 | EDIT-01, EDIT-08 | `npm test -w @roadmapsnap/app -- src/components/lite/LiteTimelineGrid.test.tsx && npm test && node --test tests/ui/liteHtml.test.js` | ✅ green |
| 03-12 T1 | 4 | EDIT-03 | `npm run typecheck -w @roadmapsnap/app && npm test -w @roadmapsnap/app -- src/components/edit/DeliverablePanel.test.tsx` | ✅ green |
| 03-12 T2 | 4 | EDIT-01 | same as 03-12 T1 | ✅ green |
| 03-12 T3 | 4 | EDIT-07, EDIT-08 | `npm test -w @roadmapsnap/app -- src/components/edit/DeliverablePanel.test.tsx && node --test tests/guards/danger-text.test.js && npm test && npm run typecheck -w @roadmapsnap/app && npm run build -w @roadmapsnap/app` | ✅ green |
| 03-13 T1 | 5 | IMP-01, EDIT-08 | `DB node --test packages/api/tests/imports.test.js packages/api/tests/tenant-isolation.test.js` | ✅ green |
| 03-13 T2 | 5 | IMP-01 | `DB node --test packages/api/tests/import-malicious.test.js packages/api/tests/import-parse.test.js && node --test tests/guards/no-exec-import.test.js && npm test` | ✅ green |
| 03-13 T3 | 5 | IMP-02 | `DB node --test packages/api/tests/imports.test.js packages/api/tests/tenant-isolation.test.js && DB npm test -w @roadmapsnap/api` | ✅ green |
| 03-14 T1 | 5 | EDIT-06 | `npm run typecheck -w @roadmapsnap/app && npm test -w @roadmapsnap/app -- src/components/edit/UndoToast.test.tsx src/components/edit/DeliverablePanel.test.tsx` | ✅ green |
| 03-14 T2 | 5 | EDIT-06, EDIT-07 | `npm test -w @roadmapsnap/app -- src/components/edit/UndoToast.test.tsx` | ✅ green |
| 03-14 T3 | 5 | EDIT-01, EDIT-06 | `npm run typecheck -w @roadmapsnap/app && npm test -w @roadmapsnap/app -- src/components/edit/ConfirmDialog.test.tsx src/components/edit/DeliverablePanel.test.tsx && npm test -w @roadmapsnap/app` | ✅ green |
| 03-15 T1-T3 | 6 | EDIT-04 | `npm test -w @roadmapsnap/app -- src/components/edit/DependencyPicker.test.tsx` (T3: full app suite + typecheck) | ✅ green |
| 03-16 T1-T3 | 6 | EDIT-02, EDIT-01 | `npm test -w @roadmapsnap/app -- src/components/edit/GroupsDialog.test.tsx` (T3: full app suite, typecheck, build) | ✅ green |
| 03-17 T1 | 7 | EDIT-05 | `npm run typecheck -w @roadmapsnap/app && npm test -w @roadmapsnap/app -- src/hooks/useMilestoneDrag.test.ts src/components/lite/LiteTimelineGrid.test.tsx` | ✅ green |
| 03-17 T2 | 7 | EDIT-05, EDIT-03 | `npm test -w @roadmapsnap/app -- src/hooks/useMilestoneDrag.test.ts src/components/lite/LiteTimelineGrid.test.tsx && npm test` | ✅ green |
| 03-17 T3 | 7 | EDIT-05, EDIT-07 | `npm run typecheck -w @roadmapsnap/app && npm test -w @roadmapsnap/app && npm run build -w @roadmapsnap/app` (+ human-check: drag feel) | ✅ green |
| 03-18 T1-T3 | 8 | IMP-01, IMP-02 | `npm test -w @roadmapsnap/app -- src/components/edit/ImportDialog.test.tsx src/components/lite/LiteRoadmapView.test.tsx` (T3: full app suite, typecheck, build) | ✅ green |
| 03-19 T1 | 9 | IMP-02 | `npm -w @roadmapsnap/parity run test:docker -- tests/import-vs-lite.spec.ts` | ✅ green |
| 03-19 T2 | 9 | EDIT-08, EDIT-01 | `npm -w @roadmapsnap/parity run test:docker -- tests/saas-vs-lite.spec.ts` | ✅ green |
| 03-19 T3 | 9 | EDIT-05 | `npm -w @roadmapsnap/parity run test:docker -- tests/interactions.spec.ts && npm -w @roadmapsnap/parity run test:docker` | ✅ green |

The Docker parity runs (03-19) and the image build (03-03 T1) exceed the 120 s feedback target; they run once per task, not per commit.

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `packages/core/tests/{ops,applyOps,cycles,inverse,editModel,liteImport,configValidator}.test.js` and fixtures; update `purity.test.js` (`EXPECTED_MODULES`) and the barrel
- [x] `packages/api/tests/{changesets,helpers-db,imports,import-malicious,import-parse}.test.js`; extend `tests/helpers/db.js` and `tenant-isolation.test.js`; `projects.test.js` is retired in 03-10 after its link coverage moves to `changesets.test.js` (03-07)
- [x] `tests/guards/` no-exec-import guard and danger-text contrast guard over the eight themes
- [x] `packages/app/src/components/edit/*.test.tsx`; Popover polyfill in `src/test/setup.ts`
- [x] `packages/parity`: editor-role run, `import-vs-lite.spec.ts`, drag interaction spec
- [x] Postgres 16 available locally with the `roadmapsnap_app` NOSUPERUSER role
- [x] `npm install acorn ajv -w @roadmapsnap/api`

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Drag feel (snapping, cursor, cancel on Escape) | EDIT-05 | Gesture feel is not captured by pixel or unit tests | Drag a milestone marker in the SaaS timeline as an editor; confirm the date previews, snaps to a day, and Escape cancels |
| Drag tooltip flip at viewport edges and with a 12-character milestone key | EDIT-05 | jsdom has no layout; parity specs do not cover edge flip (WINDOWS.md entry 2) | See 03-UAT.md test 1 |
| Lite import end to end against the live API with real Auth0 login | IMP-01, IMP-02 | No automated test drives dialog → live API → new workspace in a real browser | See 03-UAT.md test 2 |
| Undo toast top-layer stacking, hover/focus timer pause, Ctrl/Cmd+Z | EDIT-06 | Popover top layer and real keyboard focus are only approximated in jsdom | See 03-UAT.md test 3 |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 120s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** validated 2026-12-05 (Nyquist audit: 0 gaps; root 781, app 452, API 298, parity 100 green)

## Validation Audit 2026-12-05

| Metric | Count |
|---|---|
| Gaps found | 0 |
| Resolved | 0 |
| Escalated | 0 |
