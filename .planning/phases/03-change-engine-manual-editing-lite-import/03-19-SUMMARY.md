---
phase: 03-change-engine-manual-editing-lite-import
plan: 19
subsystem: testing
tags: [playwright, parity, pixelmatch, lite-import, acorn, drag, docker]

requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: "buildLiteImport and the API parseConfigSource evaluator (03-08, 03-13); marker drag, panel and header (03-12, 03-14, 03-17); ImportDialog (03-18)"
  - phase: 02-saas-read-only-view
    provides: "the Lite-vs-SaaS parity harness (openLite, openSaas, comparePngs, MAX_DIFF_RATIO)"
provides:
  - "import-vs-lite.spec.ts: frozen-today pixel parity of the import preview against Lite for config_base, minimal and complex, light and dark"
  - "saas-vs-lite.spec.ts runs the whole matrix and every state in the viewer and the editor role (53 cases), asserting data-editable per role"
  - "interactions.spec.ts: real-Chromium marker drag, overlap, viewer no-op, panel open/close and header layout checks"
  - "harness options: openSaas payload and now, openLite now, todayOf(config), a change-set stub that records bodies and applies milestone.set"
affects: [phase-04, phase-05, verify-work, ship]

actuals:
  tokens: 8600
  tasks: 3
  commits: 4
plan_head_before: 71f52d1fa7036906ddc32b1a1ac847d91532f84c
plan_head_after: 571d42d3b4ec877c4a0d8cb8550c8abe9443e598
commits: 4

tech-stack:
  added: ["acorn 8.19.0 (parity devDependency, same exact version as the API)"]
  patterns:
    - "Lite is the oracle: the import spec renders the RAW config in Lite and the import preview in SaaS, both with the clock frozen on the config's own TIMELINE.TODAY"
    - "The preview is served as the workspace GET payload with only the server-assigned workspace id and slug added"
    - "Specs assert their own case counts so a skipped config, theme, role or state cannot pass silently"

key-files:
  created:
    - packages/parity/tests/import-vs-lite.spec.ts
  modified:
    - packages/parity/lib/saas.ts
    - packages/parity/lib/lite.ts
    - packages/parity/package.json
    - package-lock.json
    - packages/parity/tests/saas-vs-lite.spec.ts
    - packages/parity/tests/interactions.spec.ts
    - packages/app/src/components/lite/LiteDependencyArrows.tsx
    - packages/app/src/components/lite/LiteDependencyArrows.test.tsx

key-decisions:
  - "The import preview is compared as the workspace payload the GET returns after save (preview plus a server-assigned id and slug), not through the import dialog: the dialog's own flow is covered by 03-18, this proves what the saved workspace looks like"
  - "The overlap backstop uses two markers just over Lite's 2% cluster threshold on a 1024px page, because Lite keeps one marker of any cluster closer than 2% and so two markers of a row can never share a date"
  - "The change-set stub applies milestone.set to its served snapshot, so the refetch after a save shows the saved state instead of snapping the marker back"

patterns-established:
  - "Wait for document.getAnimations() to finish before a screenshot that follows a hover (a KPI card fading out of its hover style produced a flaky 0.1% diff)"
  - "Document-level click rules decide dialog membership from event.composedPath(), not from target.closest(), because a control that closes its own panel is already detached when the document listener runs"

requirements-completed: [IMP-02, EDIT-05, EDIT-08, EDIT-01]

coverage:
  - id: D1
    description: "Import previews of js/config_base.js (parsed by the real API evaluator), config.minimal and config.complex render pixel-identical to Lite with the clock frozen at each config's TODAY, in light and dark"
    requirement: IMP-02
    verification:
      - kind: automated_ui
        ref: "packages/parity/tests/import-vs-lite.spec.ts (6 cases + case-count + parse tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "The Phase 2 Lite-vs-SaaS matrix (2 fixtures x 8 themes and every state) passes unchanged in the viewer and the editor role; data-editable is present only for editors"
    requirement: EDIT-01
    verification:
      - kind: automated_ui
        ref: "packages/parity/tests/saas-vs-lite.spec.ts (53 passed)"
        status: pass
    human_judgment: false
  - id: D3
    description: "In Chromium an editor drag sends exactly one milestone.set with a later snapped date and moves no other marker or other row's bar; a viewer drag sends nothing and shows no grab cursor"
    requirement: EDIT-05
    verification:
      - kind: automated_ui
        ref: "packages/parity/tests/interactions.spec.ts#EDIT-05 and #as a viewer"
        status: pass
    human_judgment: false
  - id: D4
    description: "Opening the panel from a row name and closing it leaves the Lite view state and the Lite area screenshot unchanged"
    requirement: EDIT-08
    verification:
      - kind: automated_ui
        ref: "packages/parity/tests/interactions.spec.ts#D-01"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/lite/LiteDependencyArrows.test.tsx#ignores a click on a control of a dialog that the click itself removes"
        status: pass
    human_judgment: false
  - id: D5
    description: "Backstops: overlapping markers grab the topmost and move exactly one; at 768px and 1024px the header wraps with no horizontal scroll and the filter bar sticks at 10px"
    verification:
      - kind: automated_ui
        ref: "packages/parity/tests/interactions.spec.ts#overlapping markers and #at 768px / 1024px"
        status: pass
    human_judgment: false
  - id: D6
    description: "Drag tooltip flip at viewport edges and a 12-character milestone key are not exercised in a browser"
    verification: []
    human_judgment: true
    rationale: "Not covered by the parity specs; recorded as an open unrun-verify entry (WINDOWS.md id 2)"

duration: 11 min
completed: 2026-12-05
status: complete
---

# Phase 3 Plan 19: Browser-level parity proof for import, roles and drag Summary

**Frozen-today pixel parity of import previews against Lite, the full Lite-vs-SaaS matrix in viewer and editor roles, and real-Chromium drag, panel and header checks; the run found and fixed a side-panel click that cleared the Lite status filter.**

## Performance

- **Duration:** about 11 min
- **Started:** about 2026-12-05T06:55Z
- **Completed:** 2026-12-05T07:07Z
- **Tasks:** 3
- **Files modified:** 9 (plus package-lock.json)

## Accomplishments

- Import previews of config_base, minimal and complex render within MAX_DIFF_RATIO of Lite, light and dark, with no baselines and no changes to `liteImport.js` needed.
- The whole Phase 2 matrix and every state run as viewer and editor (53 cases); each run asserts `data-editable` matches the role, so edit affordances are proven invisible.
- Real-browser checks: one `milestone.set` per drag, nothing else moves, overlap grabs the topmost, viewer sends nothing, panel open/close leaves the Lite area as it was, header wraps at 768px and 1024px with the filter bar at 10px.
- Full parity suite: 100 passed. Phase gate (npm test 773, core typecheck, API 295, app typecheck, app 450, validate, build) is green.

## Task Commits

1. **Task 1: Tracer, import preview parity with a frozen today** - `926efe3` (test)
2. **Task 2: Matrix in the viewer and the editor role** - `73893e7` (test)
3. **Task 3: Real-browser drag, panel and header checks** - `571d42d` (test); bug fix found by it `ba4a486` (fix)

**Plan metadata:** the docs commit that follows this file.

## Files Created/Modified

- `packages/parity/tests/import-vs-lite.spec.ts` - import preview vs Lite, 3 configs x 2 themes, with case-count and parse tests
- `packages/parity/lib/saas.ts` - `payload` and `now` options; change-set stub that records bodies (`recordedChangeSets`) and applies `milestone.set`
- `packages/parity/lib/lite.ts` - `todayOf(config)` and a `now` option on `openLite`
- `packages/parity/package.json`, `package-lock.json` - acorn 8.19.0 devDependency (root lockfile only)
- `packages/parity/tests/saas-vs-lite.spec.ts` - role parameterization and data-editable assertions
- `packages/parity/tests/interactions.spec.ts` - drag, overlap, viewer, panel and header specs
- `packages/app/src/components/lite/LiteDependencyArrows.tsx` and `.test.tsx` - dialog membership from the event path

## Decisions Made

See key-decisions. In short: the preview is compared as the saved workspace payload; overlap is tested just over Lite's 2% cluster threshold at 1024px; the change-set stub applies `milestone.set` so refetches stay consistent.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] A click on a side-panel control cleared the Lite status filter**
- **Found during:** Task 3 (panel open/close check)
- **Issue:** After the panel's Close button was clicked, the active status filter was cleared and 12 rows showed instead of 3. The document-level outside-click rule decided dialog membership with `target.closest('dialog')`, but the Close button is removed from the DOM by React before the document listener runs, so the dialog was not found and the click counted as an outside click. The same hole existed for every panel control that closes or re-renders itself, and for the graph-close rule. This violates D-01 (the panel must not change Lite view state).
- **Fix:** `LiteDependencyArrows` reads the dialog from `event.composedPath()` (fixed at dispatch), falling back to `closest`.
- **Files modified:** `packages/app/src/components/lite/LiteDependencyArrows.tsx`, `LiteDependencyArrows.test.tsx` (new test fails without the fix)
- **Verification:** unit test; the D-01 parity spec; full app suite (450 passed)
- **Committed in:** `ba4a486`

**2. [Rule 1 - Plan assumption] "Two markers on the same date" cannot occur in one row**
- **Found during:** Task 3 (overlap backstop)
- **Issue:** Lite's `buildMilestoneMarkers` keeps only the last marker of any cluster closer than 2% of the track, so two markers of a row never share a date and the plan's fixture variant rendered a single marker.
- **Fix:** The spec places API Gateway's M2 12 days (2.2%) after M1 and loads the page at 1024px so the two markers overlap in pixels, then asserts the topmost in DOM order (M2) is grabbed and exactly one moves. Not a product change.
- **Files modified:** `packages/parity/tests/interactions.spec.ts`
- **Committed in:** `571d42d`

**3. [Rule 3 - Blocking] The preview payload is not loadable as-is**
- **Found during:** Task 1
- **Issue:** `buildLiteImport(...).preview` carries an empty workspace id and no slug (the server assigns them on create); the page treats a non-UUID id as unloadable.
- **Fix:** the spec serves the preview plus an assigned id and slug (`servedAfterSave`); everything the Lite area draws is the preview's own.
- **Committed in:** `926efe3`

**4. [Rule 1 - Test flake] Screenshot taken mid hover-fade**
- **Found during:** Task 3
- **Fix:** wait for `document.getAnimations()` to finish before the before/after screenshots. Verified 4 consecutive runs.
- **Committed in:** `571d42d`

---

**Total deviations:** 4 auto-fixed (1 product bug, 3 test or harness adaptations)
**Impact on plan:** the product fix was necessary for the D-01 truth; the rest adapt the specs to how Lite and the import actually behave. No scope creep.

## Issues Encountered

- The first drag spec picked a marker under 2% of the track, which Lite draws as a small dot; moving it changed its size and y. The spec now drags the second marker of the row.

## Known Stubs

None.

## Threat Flags

None. The acorn devDependency is pinned to the API's exact version (T-03-SC); the stub payload is produced by the same `buildLiteImport` and `parseConfigSource` the routes use (T-03-32).

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Phase 3 plans are complete; the phase is ready for verification.
- `.planning/WINDOWS.md`: entry 1 (marker drag not run in a real browser) is fixed by these specs; entry 2 (drag tooltip flip at viewport edges and a 12-character milestone key) stays open.

## Self-Check: PASSED

- Created files exist; commits `926efe3`, `73893e7`, `ba4a486`, `571d42d` are on the branch.
- Acceptance criteria re-run: import-vs-lite 8 passed (6 cases, case-count, parse); saas-vs-lite 53 passed; interactions and full parity 100 passed.
- Plan verification: `npm test` 773 pass; core typecheck; API 295 pass; app typecheck; app 450 pass; `npm run validate`; `npm run build`.

---
*Phase: 03-change-engine-manual-editing-lite-import*
*Completed: 2026-12-05*
