---
phase: 03-change-engine-manual-editing-lite-import
plan: 17
subsystem: ui
tags: [react, pointer-events, drag, optimistic-update, tanstack-query, vitest]

# Dependency graph
requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: "03-04 core positionToDate and marker key/title; 03-11 useChangeSet and the change-set endpoint; 03-12 DeliverablePanel focusKey; 03-14 undo toast and useUndoToast; 03-05 applyOps (MILESTONE_ORDER rule)"
provides:
  - "useMilestoneDrag and dateAtPointer: pointer state machine that turns a marker drag into one { name, key, date } commit, or a click that opens the panel"
  - "DragTooltip: aria-hidden portal on document.body driven through a ref, with the D-07 order note"
  - "useOptimisticChangeSet: applies a change set locally through core applyOps into the workspace cache, rolls back on error"
  - "LiteTimelineGrid onMarkerPointerDown and editor marker accessible names; LiteRoadmapView editing.onMoveMilestone / onOpenAtMilestone"
  - "components.css marker affordances scoped under .lite-area[data-editable=\"true\"]"
affects: [03-18, 03-19, parity guardrails, manual browser check for EDIT-05]

# Actuals (#2632)
actuals:
  tokens: 15900
  tasks: 3
  commits: 5
plan_head_before: 4e4b8446abbef6a15df247aab16d7818a87e4138
plan_head_after: 302ea0d1e43f7dd928c1a1d90c2c9cf238fd081a
commits: 5

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A drag moves the grabbed element by setting style.left from document pointer listeners; React sees one state change on release (no render per pointer move)"
    - "The tooltip is a forwardRef component with an imperative handle (show, move, hide); its text and position never go through React state"
    - "Optimistic mutations apply the same core applyOps the API runs to the cached payload (onMutate), restore the snapshot on error and invalidate on success"
    - "jsdom has no PointerEvent: tests dispatch MouseEvents named pointerdown/pointermove/pointerup (src/test/pointer.ts)"

key-files:
  created:
    - packages/app/src/hooks/useMilestoneDrag.ts
    - packages/app/src/hooks/useMilestoneDrag.test.ts
    - packages/app/src/components/edit/DragTooltip.tsx
    - packages/app/src/test/pointer.ts
  modified:
    - packages/app/src/components/lite/LiteTimelineGrid.tsx
    - packages/app/src/components/lite/LiteTimelineGrid.test.tsx
    - packages/app/src/components/lite/LiteRoadmapView.tsx
    - packages/app/src/pages/DashboardPage.tsx
    - packages/app/src/pages/DashboardPage.test.tsx
    - packages/app/src/hooks/useChangeSet.ts
    - packages/tokens/components.css

key-decisions:
  - "The date follows the marker's anchor, not the raw pointer: the offset between the press and the marker's style.left is kept, so pressing a marker off its center does not make it jump by up to about 11 days"
  - "onCommit may return false (no change, deliverable gone, a move still saving) and receives { revert }: the marker snaps back at once, or later when the save fails, independent of whether React ever rendered the optimistic state"
  - "A drop on the day the marker already has sends nothing; a drop while the previous move is still saving is refused, so the loaded version stays valid (no self-inflicted 409)"
  - "useOptimisticChangeSet invalidates only on success; on error it restores the snapshot taken in onMutate and does not refetch, so a network failure costs no extra request while Refresh stays available on a conflict"
  - "Markers get role=group plus the UI-SPEC aria-label only when the editing handler is passed; a div with aria-label and no role is not reliably exposed. No tabindex is added; the panel's date input is the keyboard path"
  - "The order note's rule lives in earlierThanPrevious (same nearest-earlier-dated-milestone rule as applyOps warnMilestoneOrder) and only advises the tooltip"

patterns-established:
  - "Interaction-only CSS for an editing gesture lives under .lite-area[data-editable=\"true\"] in components.css and is covered by a test that reads the stylesheet through fs (a ?raw import of CSS is empty under Vitest)"
  - "Tests that build months at module load must not run after loadLiteRenderers pins TZ to UTC; build them inside the test"

requirements-completed: [EDIT-05, EDIT-03, EDIT-06, EDIT-07]

duration: 10 min
completed: 2026-12-05
status: complete

coverage:
  - id: D1
    description: "Dragging a milestone marker saves exactly one milestone.set with the loaded version for the day the timeline draws at the release position, whole days, clamped to the visible range, vertical movement ignored, and shows 'Moved {key} for {name} to {date}.' with Undo"
    requirement: EDIT-05
    verification:
      - kind: unit
        ref: "packages/app/src/hooks/useMilestoneDrag.test.ts#useMilestoneDrag"
        status: pass
      - kind: integration
        ref: "packages/app/src/pages/DashboardPage.test.tsx#DashboardPage milestone drag (D-06)"
        status: pass
    human_judgment: false
  - id: D2
    description: "A press under 3px opens the side panel with that milestone's date input focused and sends nothing; a drop on the same day or while a move is saving sends nothing and the marker snaps back"
    requirement: EDIT-05
    verification:
      - kind: integration
        ref: "packages/app/src/pages/DashboardPage.test.tsx#DashboardPage milestone drag (D-06)"
        status: pass
    human_judgment: false
  - id: D3
    description: "The drag tooltip shows '{short} · {date}' (and 'Earlier than {previous}. This is allowed.' without blocking the drop) in an aria-hidden portal outside .lite-area; Escape restores the marker; only the grabbed marker changes"
    requirement: EDIT-05
    verification:
      - kind: unit
        ref: "packages/app/src/hooks/useMilestoneDrag.test.ts#useMilestoneDrag tooltip (D-06, D-07)"
        status: pass
      - kind: unit
        ref: "packages/app/src/hooks/useMilestoneDrag.test.ts#useMilestoneDrag cancel, clamp and isolation (D-06, D-07)"
        status: pass
      - kind: integration
        ref: "packages/app/src/pages/DashboardPage.test.tsx#moves only the grabbed marker mid-drag"
        status: pass
    human_judgment: false
  - id: D4
    description: "The drop applies optimistically through applyOps into the ['workspace', id, 'projects'] cache, refetches on success, and on a 5xx or 409 CONFLICT restores the cache and the marker with 'Could not move the milestone. Try again.' or 'Someone else changed {name}. Refresh to see their version.' plus Refresh"
    requirement: EDIT-06
    verification:
      - kind: unit
        ref: "packages/app/src/hooks/useMilestoneDrag.test.ts#useOptimisticChangeSet (D-06, UI-SPEC loading: marker drag save)"
        status: pass
      - kind: integration
        ref: "packages/app/src/pages/DashboardPage.test.tsx#optimistic drop (UI-SPEC: marker drag save)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Editors' markers carry the UI-SPEC accessible name and no tab stop; viewers' and editable-false markers carry nothing; the interaction CSS (grab, touch-action none, is-dragging outline) is scoped under data-editable and the editable-false golden markup is unchanged"
    requirement: EDIT-07
    verification:
      - kind: unit
        ref: "packages/app/src/components/lite/LiteTimelineGrid.test.tsx#LiteTimelineGrid marker accessibility and interaction CSS (D-06)"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/lite/LiteTimelineGrid.test.tsx#LiteTimelineGrid golden markup"
        status: pass
    human_judgment: false
  - id: D6
    description: "The drag feels right in a real browser: grab cursor, pointer capture, the date previewing and snapping to a day, the tooltip flipping below near the top edge and staying on one line for a 12-character key, Escape cancelling, Undo restoring"
    requirement: EDIT-05
    verification: []
    human_judgment: true
    rationale: "jsdom has no layout, pointer capture or viewport; VALIDATION.md lists the real-browser drag as the manual-only row for EDIT-05."
---

# Phase 3 Plan 17: Milestone marker drag Summary

**Editors drag a milestone marker along its row: the date follows the pointer through core positionToDate, a live aria-hidden tooltip warns (never blocks) on out-of-order dates, release saves one milestone.set optimistically with undo, and failures or conflicts roll the cache and the marker back with a clear toast**

## Performance

- **Duration:** 10 min
- **Started:** 2026-12-05T06:33:03Z
- **Completed:** 2026-12-05T06:42:50Z
- **Tasks:** 3
- **Files modified:** 11 (4 created, 7 modified)

## Accomplishments

- `useMilestoneDrag` is a pointer state machine on document listeners: a press records the marker, a move past 3px starts the drag and sets only that marker's `style.left` to the snapped day, release calls `onCommit({ name, key, date })` once, and a press under 3px calls `onClickOpen` (the page opens the panel with `focusKey`, so that milestone's date input has focus). `dateAtPointer` maps a pointer to ISO through the row's `.timeline-track` rect and core `positionToDate` (whole days, clamped to the visible range, vertical movement never read).
- `DragTooltip` is a portal on `document.body` (aria-hidden, never inside `.lite-area`) moved by the hook through a ref: `{short} · {date}`, 8px above the pointer, flipping below near the top edge, one line with ellipsis at most 240px wide, plus the neutral `Earlier than {previous}. This is allowed.` line from `earlierThanPrevious` (the applyOps nearest-earlier-dated rule). It never blocks the drop.
- Escape (or pointercancel) restores the marker and commits nothing. `is-dragging` and body `user-select: none` exist only while dragging. Dependency arrows are not touched mid-drag; they redraw when the optimistic cache re-renders the area after release.
- `useOptimisticChangeSet` (in `useChangeSet.ts`) applies the change set to the cached `['workspace', id, 'projects']` payload through core `applyOps` in `onMutate`, so the bar, KPI cards and arrows re-render at once; an error restores the snapshot and the page toasts `Could not move the milestone. Try again.`, or on `409 CONFLICT` `Someone else changed {name}. Refresh to see their version.` with Refresh. Success shows `Moved {key} for {name} to {date}.` with the API's inverse for Undo.
- Editors' markers get `role="group"` and the UI-SPEC accessible name with no tab stop; `components.css` adds grab cursor, `touch-action: none` and the `.is-dragging` outline, all under `.lite-area[data-editable="true"]`. The editable-false golden markup tests are unchanged and pass.

## TDD record

Task 1 is a tracer (no RED commit). Tasks 2 and 3 followed RED then GREEN. `workflow.tdd_mode` is off and the plan is `type: execute`; the classifier was still run for one target per task.

- **Task 2 RED** (`61e79f5`): 11 of 63 tests failed on planned assertions (tooltip not found, marker not restored on Escape, no `is-dragging`, no marker aria-label, no CSS rules). The clamp, vertical-movement and no-cascade cases passed on RED because the tracer already provides them (positionToDate clamps and rounds; only the grabbed element is touched); they stay as regression locks. Classifier: `RED_EVIDENCE_OK` (`target_test_failed`) for `restores the marker, hides the tooltip and commits nothing when Escape is pressed during a drag`. Semantic assessment: the target ran and failed because the hook has no Escape handling (marker stayed at the dragged 50.67% instead of 40%), not on an import, syntax or fixture fault. A no-op `DragTooltip` stub was committed with the tests so the failures are assertions, not a missing module.
- **Task 2 GREEN** (`a81c30f`): 63/63 for the two files, 408/408 for the app suite at the end, Lite `npm test` 773/773.
- **Task 3 RED** (`54f0d66`): 6 of 49 tests failed (cache never holds the optimistic payload, no failure or conflict toast, no early re-render). Classifier: `RED_EVIDENCE_OK` for `holds the locally applied payload in the cache while the request is still in flight` (cache kept `2026-06-01` instead of `2026-08-15`). Semantic assessment: `useOptimisticChangeSet` was a plain `useChangeSet` alias stub, so the target ran and failed on its planned assertion. The first classifier run was `INVALID_RED (invalid_record)` because Testing Library's `waitFor` error carries an unindented DOM dump in the TAP block; the cache waits were switched to `vi.waitFor` (a clean message) and nothing in the report was edited.
- **Task 3 GREEN** (`302ea0d`): app suite 408/408, typecheck and build pass.

## Task Commits

1. **Task 1: Tracer, dropping a dragged marker saves the date Lite draws at that position** - `ddfbed3` (feat)
2. **Task 2: Live tooltip, order warning, Escape cancel, clamping and interaction CSS** - `61e79f5` (test, RED), `a81c30f` (feat, GREEN)
3. **Task 3: Optimistic drop with rollback and conflict toasts** - `54f0d66` (test, RED), `302ea0d` (feat, GREEN)

**Plan metadata:** committed with this SUMMARY (docs).

Tracer feedback gate: `HUMAN_VERIFY_MODE` is `end-of-phase` and the tracer's `<verify>` is automated only, so it was re-run end to end (typecheck plus the drag and grid tests) after the commit and passed; expansion proceeded.

## Files Created/Modified

- `packages/app/src/hooks/useMilestoneDrag.ts` - `useMilestoneDrag`, `dateAtPointer`, `earlierThanPrevious`
- `packages/app/src/components/edit/DragTooltip.tsx` - portal tooltip with a `show`/`move`/`hide` handle
- `packages/app/src/hooks/useChangeSet.ts` - `useOptimisticChangeSet` and `applyLocally`
- `packages/app/src/components/lite/LiteTimelineGrid.tsx` - `onMarkerPointerDown`, editor marker role and aria-label
- `packages/app/src/components/lite/LiteRoadmapView.tsx` - drag wiring, tooltip portal, `editing.onMoveMilestone` / `onOpenAtMilestone`
- `packages/app/src/pages/DashboardPage.tsx` - move and open-at-milestone handlers, toasts, `focusKey` state
- `packages/tokens/components.css` - marker interaction rules under the Edit affordances section
- `packages/app/src/test/pointer.ts` - `firePointer` for jsdom
- Tests: `useMilestoneDrag.test.ts` (30), `LiteTimelineGrid.test.tsx` (+4), `DashboardPage.test.tsx` (+7)

## Decisions Made

See `key-decisions` above.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] Grab offset so pressing a marker off center does not make it jump**
- **Found during:** Task 1
- **Issue:** The plan maps the raw pointer position to the date. Markers are at least 22px wide and centered on their date, so a press 10px off center would shift the date by about 10 days on a one-year timeline the moment the drag starts.
- **Fix:** The hook keeps the offset between the press and the marker's `style.left` anchor and subtracts it from every pointer position. A press exactly on the anchor (the case in the plan's acceptance wording) gives the identical date, and a test covers the offset case.
- **Files modified:** `packages/app/src/hooks/useMilestoneDrag.ts`
- **Committed in:** `ddfbed3`

**2. [Rule 1 - Bug] Marker left could stay wrong when a save failed before React rendered the optimistic state**
- **Found during:** Task 3 design
- **Issue:** The hook leaves the dropped marker at its imperative `style.left`. If the request failed before React rendered the optimistic props, the rollback produces no prop change and React would never reset the style.
- **Fix:** `onCommit` receives `{ revert }`, and the page calls it on every failure; `onCommit` returning `false` reverts at once. Also refused: a drop while the previous move is still saving (the optimistic version would otherwise be sent and conflict at the server).
- **Files modified:** `packages/app/src/hooks/useMilestoneDrag.ts`, `packages/app/src/pages/DashboardPage.tsx`, `packages/app/src/components/lite/LiteRoadmapView.tsx`
- **Committed in:** `302ea0d`

**3. [Rule 3 - Blocking] The CSS check cannot use a `?raw` import**
- **Found during:** Task 2 GREEN
- **Issue:** `import css from '...components.css?raw'` is an empty string under Vitest's CSS handling, so the stylesheet assertions saw no rules.
- **Fix:** The test reads the file through a dynamic `node:fs` import, as `pageIsolation.test.tsx` already does. The first RED run of that case therefore failed on the empty string; once fixed it asserts the real rules.
- **Files modified:** `packages/app/src/components/lite/LiteTimelineGrid.test.tsx`
- **Committed in:** `a81c30f`

**4. [Rule 3 - Blocking] The hook test file keeps the `.ts` name the plan lists, so it builds elements with `createElement`**
- **Found during:** Task 1
- **Fix:** No JSX in `useMilestoneDrag.test.ts`; the harness uses `createElement`. Not a behavior change.

**5. [Rule 1 - Bug] The Task 3 RED commit does not typecheck on its own**
- **Found during:** Task 3 RED commit
- **Issue:** Two type errors in the new test code (an unused `waitFor` import and a bad cast) were found by `tsc` after the RED commit.
- **Fix:** Corrected in the GREEN commit. Every commit from `302ea0d` on typechecks.
- **Committed in:** `302ea0d`

---

**Total deviations:** 5 (1 missing-critical UX, 2 bugs, 2 blocking test-infrastructure). 
**Impact on plan:** No scope change. The marker `role="group"` and the `short` field added to `onMarkerPointerDown`'s target are additive and invisible to the golden-markup comparison.

## Issues Encountered

- `PointerEvent` is not defined in jsdom 25, and Testing Library's `fireEvent.pointer*` falls back to a plain `Event` that drops `clientX`. Tests dispatch `MouseEvent`s with the pointer event names instead.
- A page test built `generateMonths` at module load, before `loadLiteRenderers` pinned the time zone to UTC, and landed one day off. Months are built inside the test.

## Known Stubs

None. `DragTooltip` and `useOptimisticChangeSet` began as stubs in RED commits and were implemented in their GREEN commits.

## Threat Flags

None. The drag only posts to the existing change-set endpoint with its role and version checks. T-03-29 is mitigated as planned: the marker and tooltip move imperatively, and there is one state change and one request on release.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 03-18. The real-browser drag check (VALIDATION.md manual-only row for EDIT-05) is still to do and is recorded as an `unrun-verify` entry in `.planning/WINDOWS.md`. Touch has no drag alternative beyond the panel's date inputs (A-03-06).

## Self-Check: PASSED
