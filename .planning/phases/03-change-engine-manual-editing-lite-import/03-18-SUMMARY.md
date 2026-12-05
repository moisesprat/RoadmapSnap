---
phase: 03-change-engine-manual-editing-lite-import
plan: 18
subsystem: ui
tags: [react, lite-import, native-dialog, tanstack-query, read-only-preview, no-exec]

requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: "POST /imports/lite/preview and POST /imports/lite with the report, preview payload and the 500-op TOO_LARGE rule (03-13); marker drag, undo toast and header actions (03-14..03-17)"
provides:
  - "ImportDialog: choose, reading and review steps for importing a Lite config.js into a new workspace"
  - "api.previewLiteImport and api.confirmLiteImport with the LiteImportEntry, LiteImportReport and LiteImportPreview types"
  - "LiteRoadmapView variant 'preview' (no export controls, footers, data-editable or drag tooltip; own view state)"
  - "SaasHeader onImport and the Import Lite config button, first among the editor actions"
  - "DashboardPage selects the imported workspace and shows 'Imported {name} as a new workspace.'"
affects: [phase-04, phase-05, 03-19]

actuals:
  tokens: 19100
  tasks: 3
  commits: 5
plan_head_before: 8d41acf4014a71f18794b2a513221ecda15293ca
plan_head_after: 1bb73aefce8fde4c3d846c77a1c612b777c140ae
commits: 5

tech-stack:
  added: []
  patterns:
    - "The upload is data: File.text() then a JSON string; the preview renders the server's parsed payload through apiToRoadmap as React text"
    - "A second .lite-area (the import preview in a dialog) is scoped: LiteDependencyArrows takes its area and ignores clicks inside a dialog that does not hold it"
    - "Create and workspace-list refetch are one mutation, so the button stays busy until the new workspace can be selected"

key-files:
  created:
    - packages/app/src/components/edit/ImportDialog.tsx
    - packages/app/src/components/edit/ImportDialog.test.tsx
  modified:
    - packages/app/src/api/client.ts
    - packages/app/src/components/layout/SaasHeader.tsx
    - packages/app/src/components/layout/SaasHeader.test.tsx
    - packages/app/src/pages/DashboardPage.tsx
    - packages/app/src/components/lite/LiteRoadmapView.tsx
    - packages/app/src/components/lite/LiteRoadmapView.test.tsx
    - packages/app/src/components/lite/LiteDependencyArrows.tsx
    - packages/app/src/components/lite/LiteDependencyArrows.test.tsx
    - packages/app/src/components/edit/AllDeliverablesDialog.test.tsx
    - packages/app/src/components/edit/GroupsDialog.test.tsx

key-decisions:
  - "User decision honored: the 500-op cap stays in v1. A TOO_LARGE report error is a blocking Error item with the Fix n error line; a confirm 422 IMPORT_INVALID shows the API's own message as the alert instead of the generic create-failure line"
  - "The import dialog mounts from the page header fragment, so it opens over every page state (loading, error) and keeps its state across them; it mounts only for editors"
  - "The preview takes the page's theme and onThemeChange: the theme is a user preference, so the preview's theme select behaves like the page's, while filters, zoom, sort and the dependency graph stay in the preview's own view state"
  - "Counts are hidden when the report has errors (the server reports zeros for a file it could not map)"
  - "Location shows 'Line {n}' when the line is known, else the config path, as the UI-SPEC says 'or'"
  - "A read or request failure of the preview shows the API message only for 413 and 422 and the fixed 'Could not read the file. Try again.' otherwise, so no server text leaks for a 500"

patterns-established:
  - "Dialog-scoped Lite areas: pass area to LiteDependencyArrows; a click inside another dialog is not an outside click"
  - "Dialog Escape and close locks while a mutation runs, through a ref the dialog shell reads in onCancel"

requirements-completed: [IMP-01, IMP-02]

coverage:
  - id: D1
    description: "An editor sees Import Lite config first among the header actions (disabled until a workspace is selected); viewers do not see it"
    requirement: IMP-01
    verification:
      - kind: unit
        ref: "packages/app/src/components/layout/SaasHeader.test.tsx#orders the editor header buttons Import Lite config, All deliverables, Add group, Add deliverable and reports each click"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/layout/SaasHeader.test.tsx#shows a viewer the View only badge with its title and no header actions"
        status: pass
    human_judgment: false
  - id: D2
    description: "The chosen file is read with File.text() and sent as the exact text in { filename, source }; nothing is executed in the browser (no eval, script element or import)"
    requirement: IMP-01
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/ImportDialog.test.tsx#sends the chosen file text byte for byte as source and shows a read-only Lite preview"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/edit/ImportDialog.test.tsx#never executes the file in the browser: no eval, Function, script element or import of its text"
        status: pass
    human_judgment: false
  - id: D3
    description: "The review step shows the editable workspace name, singular and plural counts, the Errors-then-Warnings report with labels, icons and locations, and blocks confirm on errors or an empty name while warnings never block"
    requirement: IMP-02
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/ImportDialog.test.tsx#ImportDialog report (D-19, D-20)"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/edit/ImportDialog.test.tsx#ImportDialog counts, name and preview (D-20)"
        status: pass
    human_judgment: false
  - id: D4
    description: "With zero errors the preview is the real Lite area from the server payload, read-only, with its own view state, in a bordered max-h-[60vh] container inside the max-w-6xl dialog; the page's view state is never touched"
    requirement: IMP-02
    verification:
      - kind: unit
        ref: "packages/app/src/components/lite/LiteRoadmapView.test.tsx#renders the preview variant without export controls, footers, data-editable or a drag tooltip"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/lite/LiteDependencyArrows.test.tsx#LiteDependencyArrows area scoping"
        status: pass
    human_judgment: false
  - id: D5
    description: "Create workspace posts { name, filename, source }; on 201 the dialog closes, the list refetches, the new workspace is selected and the notice shows with no undo toast"
    requirement: IMP-01
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/ImportDialog.test.tsx#selects the returned workspace and shows the notice after Create workspace"
        status: pass
    human_judgment: false
  - id: D6
    description: "Choose, reading and failure states: dropzone copy and text-dark drag highlight, .js and 512 KB checks before any request, read failure, Reading line with aria-busy and reduced skeleton, create failure keeps the parse, 422 IMPORT_INVALID message shown as the blocking error, Creating… locks the dialog"
    requirement: IMP-01
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/ImportDialog.test.tsx#ImportDialog choose step (D-18)"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/edit/ImportDialog.test.tsx#ImportDialog reading step (UI-SPEC loading: import parsing)"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/edit/ImportDialog.test.tsx#ImportDialog review footer and create (D-21)"
        status: pass
    human_judgment: false
  - id: D7
    description: "The dialog's visual fit (max-w-6xl, 90vh body scroll, report and preview scroll areas, drag highlight) looks right in a real browser at desktop and narrow widths"
    verification: []
    human_judgment: true
    rationale: "jsdom has no layout; class names are asserted but scroll behavior and visual balance need a browser look (the frozen-today parity harness for the preview is outside this plan)"

duration: 9 min
completed: 2026-12-05
status: complete
---

# Phase 3 Plan 18: Browser Lite Import Summary

**An editor imports a Lite config.js from the header in one dialog: the file is read as text only, the server's report and Lite-identical read-only preview are shown, and confirming creates and selects a new workspace.**

## Performance

- **Duration:** 9 min
- **Started:** 2026-12-05T06:44:41Z
- **Completed:** 2026-12-05T06:53:31Z
- **Tasks:** 3 (1 tracer, 2 TDD)
- **Files modified:** 12 (2 created)

## Accomplishments
- `ImportDialog` has three steps in one native dialog (choose, reading, review). The file goes through `File.text()` and is sent as a JSON string. The preview is the server's payload rendered through `apiToRoadmap`, and every string in it is React text.
- The review step has an editable workspace name that blocks confirm when empty, singular and plural counts, an Errors-then-Warnings report scrolling at `max-h-60`, and the fix line that replaces the preview when errors exist. Warnings never block.
- `LiteRoadmapView variant="preview"` is read-only with its own view state: no export controls, footers, `data-editable` or drag tooltip.
- Header, page and notice wiring: `Import Lite config` is the first editor action. The page selects the new workspace after the list refetches and shows `Imported {name} as a new workspace.` with no undo toast.
- Per the user's decision, the 500-op cap stays in v1. A `TOO_LARGE` report error shows as a blocking Error item. A confirm 422 `IMPORT_INVALID` shows the API's message as the alert.

## Task Commits

1. **Task 1: Tracer, an editor imports a config.js and lands on the new workspace** - `b3b3f66` (feat)
2. **Task 2: Report, counts, name field and blocked confirm** - RED `ff93a3c` (test), GREEN `f59d148` (feat)
3. **Task 3: Choose and reading states, file limits, create failure, header order** - RED `fd583f6` (test), GREEN `1bb73ae` (feat)

**Tracer gate:** after `b3b3f66` the tracer's `<verify>` (typecheck plus the ImportDialog and LiteRoadmapView tests) was re-run end to end and passed before expansion (human_verify_mode end-of-phase, automated-only verify).

## TDD Gate Compliance

Both TDD tasks have a `test(03-18)` commit before their `feat(03-18)` commit. `workflow.tdd_mode` is off and the plan is not `type: tdd`, so the RED evidence was not run through `check tdd-red-evidence`. It was inspected by hand.

- **Task 2 RED (`ff93a3c`):** 11 of 12 new cases failed on assertions for the planned behavior: no `Import report` region, no `Errors (n)` headings, no counts text, no `Enter a workspace name.`, no Fix line. The view-state isolation case already held from the tracer and stays as a regression guard. No syntax, import or fixture failures.
- **Task 3 RED (`fd583f6`):** 12 of 35 cases failed on the missing dropzone, limits, reading, failure and message UI. Two cases first failed with `Cannot redefine property: text`, a test-helper fault. I fixed the helper (`configurable: true`) before the RED commit, so the recorded failures are all on the planned assertions.
- **REFACTOR:** none needed.

## Files Created/Modified
- `packages/app/src/components/edit/ImportDialog.tsx` - the three-step dialog, report list, review step and failure texts
- `packages/app/src/components/edit/ImportDialog.test.tsx` - 35 cases: tracer, report, counts, choose, reading, create and the page flow
- `packages/app/src/api/client.ts` - `previewLiteImport`, `confirmLiteImport` and the report types
- `packages/app/src/components/lite/LiteRoadmapView.tsx` - the `preview` variant; passes its area to the arrow overlay
- `packages/app/src/components/lite/LiteDependencyArrows.tsx` - optional `area` scoping
- `packages/app/src/components/layout/SaasHeader.tsx` - `onImport` and the Import Lite config button
- `packages/app/src/pages/DashboardPage.tsx` - dialog mount in the header fragment, import notice, selection of the new workspace
- Tests: `SaasHeader.test.tsx`, `LiteRoadmapView.test.tsx`, `LiteDependencyArrows.test.tsx`, `AllDeliverablesDialog.test.tsx` and `GroupsDialog.test.tsx` (the last two only gain the new required prop)

## Decisions Made
See `key-decisions` above. Two details:
- The dialog is mounted from the header fragment, so it shows over the loading and error states and survives the workspace switch that follows a successful import.
- Closing and Escape are locked only while the create runs. Reading can be closed at any time, and the dialog body unmounts so a late answer starts nothing.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The second Lite area in the dialog would have measured and reacted to the page's area**
- **Found during:** Task 1 (the preview as a second `.lite-area`)
- **Issue:** `LiteDependencyArrows` measures `document.querySelector('.roadmap-content')`, which returns the page's container, so opening a dependency graph in the preview would have drawn in the wrong place. Its document-level click rules would also have cleared the page's status filters and closed its graph on any click inside the dialog, which breaks "without affecting the page's view state".
- **Fix:** an optional `area` prop. The overlay measures inside it and ignores clicks inside a dialog that does not hold it. `LiteRoadmapView` passes its own area for both variants.
- **Files modified:** `packages/app/src/components/lite/LiteDependencyArrows.tsx`, `LiteRoadmapView.tsx`, and two new area-scoping tests in `LiteDependencyArrows.test.tsx`
- **Verification:** `LiteDependencyArrows area scoping` tests, full app suite
- **Committed in:** `b3b3f66`
- **Side effect:** a click in the deliverable side panel or the groups dialog no longer clears the page's status filters. Before, these clicks counted as outside clicks, which looks accidental since Lite has no dialogs.

**2. [Rule 3 - Blocking] Header test and other `SaasHeader` callers needed the new prop**
- **Found during:** Task 1
- **Issue:** `onImport` is required on `SaasHeader`, so the typecheck failed in `AllDeliverablesDialog.test.tsx` and `GroupsDialog.test.tsx`. The editor-order assertion in `SaasHeader.test.tsx` also had to change in the tracer commit, not in Task 3 as the plan lists, or the suite would be red between commits.
- **Fix:** added `onImport` to the callers and updated the order and disabled-state assertions to the final order (Import Lite config, All deliverables, Add group, Add deliverable).
- **Files modified:** the three test files above
- **Committed in:** `b3b3f66`

---

**Total deviations:** 2 auto-fixed (1 bug, 1 blocking)
**Impact on plan:** Both were needed for correctness and a green suite. No scope creep. The SaasHeader test update moved from Task 3 to the tracer commit.

## Issues Encountered
- jsdom's `File` has no `text()`, so the tests give each file an own `text` property (`makeFile` in `ImportDialog.test.tsx`). The first version was not configurable and could not be overridden. That is the test-helper fault noted under TDD Gate Compliance.
- The full app suite prints one more "not wrapped in act" warning than before (`LiteRoadmapArea`). The area element is kept as state so the overlay re-measures once it exists, and `DashboardPage` tests mount that area after an async fetch. Production is unaffected and all 449 tests pass.

## User Setup Required

None - no external service configuration required.

## Known Stubs

None.

## Threat Flags

None. T-03-30 is mitigated: the file is read with `File.text()` only, sent as a JSON string, and the preview renders the server's parsed payload as React text. A test asserts no eval, script element or global side effect. T-03-31 (CSV formula injection through imported names) is accepted and deferred as in Phase 2. Imported names flow into exports, so the verifier should re-check it.

## Next Phase Readiness
- Plan 03-19 (the last in the phase) can use the import flow: `Import Lite config` is live and `DashboardPage`'s empty-workspace notice already points to it.
- Deferred, not done here: the frozen-today parity harness for the import preview (D-21) and a real-browser look at the dialog's scroll areas (see coverage D7).

## Self-Check: PASSED

- Created files exist: `ImportDialog.tsx`, `ImportDialog.test.tsx`.
- Commits `b3b3f66`, `ff93a3c`, `f59d148`, `fd583f6`, `1bb73ae` are ancestors of HEAD.
- Plan verification re-run at the end: `npm run typecheck -w @roadmapsnap/app`, `npm test -w @roadmapsnap/app` (22 files, 449 tests) and `npm run build -w @roadmapsnap/app` all pass.

---
*Phase: 03-change-engine-manual-editing-lite-import*
*Completed: 2026-12-05*
