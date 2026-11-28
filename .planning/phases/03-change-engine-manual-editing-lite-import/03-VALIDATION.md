---
phase: "3"
slug: "change-engine-manual-editing-lite-import"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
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
| EDIT-01 | task create/update/delete ops; panel flow | unit + API + component | `node --test packages/core/tests/applyOps.test.js`; `NODE_ENV=test node --test packages/api/tests/changesets.test.js` | ❌ W0 | ⬜ pending |
| EDIT-02 | group create/rename/move/delete; members to NULL; undo restores | unit + API + component | same + `GroupsDialog.test.tsx` | ❌ W0 | ⬜ pending |
| EDIT-03 | `milestone.set` valid/invalid/clear; order warning | unit | `applyOps.test.js` | ❌ W0 | ⬜ pending |
| EDIT-04 | cycle detection at milestone granularity; 422 `CYCLE` | unit + API + component | `cycles.test.js`; `changesets.test.js`; `DependencyPicker.test.tsx` | ❌ W0 | ⬜ pending |
| EDIT-05 | `positionToDate` inverse across TZs; drag | unit + e2e | `timeline.test.js` under two TZs; parity `interactions.spec.ts` | ❌ W0 | ⬜ pending |
| EDIT-06 | inverse round trip per op; toast undo; undo refused after intervening edit | unit + API + component | `inverse.test.js`; `changesets.test.js`; `UndoToast.test.tsx` | ❌ W0 | ⬜ pending |
| EDIT-07 | stale `expected` → 409, zero rows written; parallel change sets → one 200, one 409 | API + component | `changesets.test.js` | ❌ W0 | ⬜ pending |
| EDIT-08 | viewer writes → 403; read-only UI | API + component + tenant matrix | `changesets.test.js`; `tenant-isolation.test.js`; `SaasHeader.test.tsx` | partial | ⬜ pending |
| IMP-01 | malicious fixtures never execute; non-literal syntax reported with line | API + guard | `import-malicious.test.js`; `import-parse.test.js`; `tests/guards/no-exec-import.test.js` | ❌ W0 | ⬜ pending |
| IMP-02 | import round trip; preview and created workspace render identically to Lite | unit + API + parity | `liteImport.test.js`; `import.test.js`; parity `import-vs-lite.spec.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `packages/core/tests/{ops,applyOps,cycles,inverse,editModel,liteImport,configValidator}.test.js` and fixtures; update `purity.test.js` (`EXPECTED_MODULES`) and the barrel
- [ ] `packages/api/tests/{changesets,import,import-malicious,import-parse}.test.js`; extend `tests/helpers/db.js`, `tenant-isolation.test.js`, `projects.test.js`
- [ ] `tests/guards/` no-exec-import guard and danger-text contrast guard over the eight themes
- [ ] `packages/app/src/components/edit/*.test.tsx`; Popover polyfill in `src/test/setup.ts`
- [ ] `packages/parity`: editor-role run, `import-vs-lite.spec.ts`, drag interaction spec
- [ ] Postgres 16 available locally with the `roadmapsnap_app` NOSUPERUSER role
- [ ] `npm install acorn ajv -w @roadmapsnap/api`

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Drag feel (snapping, cursor, cancel on Escape) | EDIT-05 | Gesture feel is not captured by pixel or unit tests | Drag a milestone marker in the SaaS timeline as an editor; confirm the date previews, snaps to a day, and Escape cancels |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 120s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
