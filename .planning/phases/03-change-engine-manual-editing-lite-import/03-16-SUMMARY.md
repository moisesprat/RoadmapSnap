---
phase: 03-change-engine-manual-editing-lite-import
plan: 16
subsystem: ui
tags: [react, native-dialog, groups, undo, tanstack-query, vitest]

# Dependency graph
requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: "03-14 ConfirmDialog, useUndoToast and the toast provider; 03-11 useChangeSet and the change-set endpoint; 03-05 group ops in core applyOps"
provides:
  - "GroupsDialog: add, rename, move and delete groups from one native dialog, each action its own change set with an undo toast"
  - "AllDeliverablesDialog: searchable list of every deliverable (hidden ones included) with Edit opening the side panel"
  - "SaasHeader props onAddGroup and onShowAll; editor header order All deliverables, Add group, Add deliverable"
  - "iconButton chrome class for icon-only 32px actions"
affects: [03-17, 03-18, import button placement in the header]

# Actuals (#2632)
actuals:
  tokens: 21000
  tasks: 3
  commits: 5
plan_head_before: d53a020a898c90f3b4959dc68ea6c095fb4338d2
plan_head_after: f74dc1016ed9d251c9fc5bba38c7ab32df721cb0
commits: 5

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Dialog content mounts per open (the form is a child rendered only while open), so each open starts clean and registers a focus callback the parent calls after showModal"
    - "A dialog's close request goes through a ref the form owns, so Escape can keep an inline rename first and nothing closes while a change is saving (the toast callbacks live on the form's mutation)"
    - "Group actions read the version of the row as displayed; a delete confirm snapshots id, name, version and member count when it opens"
    - "A conflict on a delete closes the confirm and shows the dialog's conflict banner instead of a delete-specific failure"

key-files:
  created:
    - packages/app/src/components/edit/GroupsDialog.tsx
    - packages/app/src/components/edit/GroupsDialog.test.tsx
    - packages/app/src/components/edit/AllDeliverablesDialog.tsx
    - packages/app/src/components/edit/AllDeliverablesDialog.test.tsx
  modified:
    - packages/app/src/components/layout/SaasHeader.tsx
    - packages/app/src/components/layout/SaasHeader.test.tsx
    - packages/app/src/components/layout/chromeClasses.ts
    - packages/app/src/pages/DashboardPage.tsx

key-decisions:
  - "Add group and All deliverables open dialogs that are mounted by the page only for editors; the header buttons are cosmetic gates and the API still answers 403 to a viewer's write"
  - "Client name checks (empty, case-insensitive duplicate) are a courtesy: the dialog posts nothing when they trip, and the engine stays authoritative (it compares without case folding)"
  - "Renaming a group to its own current name posts nothing and creates no undo entry; changing only its case is allowed because the group itself is left out of the duplicate check"
  - "The dialog refuses to close while a change is saving, because the undo toast is raised from the form's mutation callbacks and would be lost if the form unmounted first"
  - "The dialog never touches settings.non_filterable_groups: rename and delete go through group ops, which maintain the list (T-03-28)"

patterns-established:
  - "Surfaces with several small single-entity actions use one useChangeSet for edits and a second one for the destructive action, so a failed delete reads in its confirm"
  - "Icon-only actions use iconButton from chromeClasses with an aria-label that names the object"

requirements-completed: [EDIT-02, EDIT-01, EDIT-06, EDIT-07]

coverage:
  - id: D1
    description: "An editor adds a group from the header: one group.create with expected {}, an Added group toast, the group listed in the dialog and offered in the panel's Group select after the refetch"
    requirement: EDIT-02
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/GroupsDialog.test.tsx#GroupsDialog tracer: add a group from the header"
        status: pass
    human_judgment: false
  - id: D2
    description: "Rename is inline with Save name (Enter) and Keep name (Escape), posts group.rename with the loaded version, and refuses empty and case-insensitive duplicate names without posting"
    requirement: EDIT-02
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/GroupsDialog.test.tsx#GroupsDialog rename"
        status: pass
    human_judgment: false
  - id: D3
    description: "Move up and Move down post one group.move per press with the loaded version and are disabled at the ends"
    requirement: EDIT-02
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/GroupsDialog.test.tsx#GroupsDialog reorder"
        status: pass
    human_judgment: false
  - id: D4
    description: "Deleting a group asks with the D-14 copy for 0, 1 and many deliverables, Keep group has focus, confirming posts group.delete and Undo posts the returned inverse unchanged"
    requirement: EDIT-07
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/GroupsDialog.test.tsx#GroupsDialog delete (D-14)"
        status: pass
    human_judgment: false
  - id: D5
    description: "A 409 CONFLICT shows the group conflict banner with Refresh; any other failure shows 'Could not update groups. Try again.' with the API message in a role=alert"
    requirement: EDIT-01
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/GroupsDialog.test.tsx#GroupsDialog failures"
        status: pass
    human_judgment: false
  - id: D6
    description: "All deliverables lists every deliverable with its group or No group and Hidden from timeline, searches by case-insensitive substring, and Edit {name} closes the dialog and opens the panel on that deliverable (a hidden one included)"
    requirement: EDIT-01
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/AllDeliverablesDialog.test.tsx#AllDeliverablesDialog"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/edit/AllDeliverablesDialog.test.tsx#All deliverables from the header"
        status: pass
    human_judgment: false
  - id: D7
    description: "Editors see All deliverables, Add group, Add deliverable in that order (Import Lite config joins before them in 03-18); viewers see none of them"
    requirement: EDIT-01
    verification:
      - kind: unit
        ref: "packages/app/src/components/layout/SaasHeader.test.tsx#SaasHeader"
        status: pass
    human_judgment: false
  - id: D8
    description: "The undo toast's Undo stays reachable while a groups dialog (a modal) is open, and the dialogs read correctly at 375, 768 and 1280 widths across the six themes"
    requirement: EDIT-06
    verification: []
    human_judgment: true
    rationale: "jsdom has no top layer, inert handling or layout. Whether a popover shown after a modal dialog stays clickable is browser behavior (the keyboard path Ctrl+Z / Cmd+Z works regardless), and the max-h-[80vh] scroll, truncation and theme rendering need a real browser."

# Metrics
duration: 8min
completed: 2026-12-05
status: complete
---

# Phase 3 Plan 16: Groups dialog and All deliverables Summary

**Header-opened Groups dialog (add, rename, reorder, delete, each its own change set with undo, D-14 confirm and conflict banner) plus an All deliverables dialog that reaches rows the timeline hides**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-05T06:21:58Z
- **Completed:** 2026-12-05T06:29:39Z
- **Tasks:** 3
- **Files modified:** 8 (4 created, 4 modified)

## Accomplishments

- `GroupsDialog` opens from the editors' `Add group` header button with `New group name` focused. Adding posts exactly one `group.create` with `expected {}`, raises `Added group {name}.` with the API's inverse, and the list and the panel's Group select pick the group up from the refetched payload.
- Each row has `Move {name} up` / `Move {name} down` (disabled at the ends, one position and one change set per press), inline `Rename {name}` with `Save name` (Enter) and `Keep name` (Escape), and `Delete group {name}`. Every action sends the loaded group version, saves at once, and raises its undo toast (`Renamed group to {name}.`, `Moved group {name}.`, `Deleted group {name}.`).
- Delete uses the shared `ConfirmDialog` with the D-14 copy for zero, one and many deliverables, `Keep group` focused. Undo posts the inverse unchanged. A 409 closes the confirm and shows `Someone else changed this group. Refresh to see their version.` with Refresh; other failures show `Could not update groups. Try again.` plus the API message.
- `AllDeliverablesDialog` (`All deliverables ({n})`) lists every deliverable regardless of Lite filters with its group or `No group` and `Hidden from timeline`, filters by case-insensitive name substring (`No deliverables match "{query}".`), and `Edit {name}` closes it and opens the side panel on that deliverable.
- Header order for editors is `All deliverables`, `Add group`, `Add deliverable`; viewers get none of them.

## TDD record

Task 1 is a tracer (no RED commit). Tasks 2 and 3 followed RED then GREEN.

- **Task 2 RED** (`9d92c4f`): 15 of 22 tests failed, all on planned assertions: `Unable to find role="button" and name "Rename Platform"`, `Move Mobile up`, `Delete group Data`, and the missing duplicate message. The 7 that passed are the tracer tests plus regression locks for behavior Task 1 already built (counts, truncation, scroll classes, the empty-name add message). Classifier: `RED_EVIDENCE_OK` (`target_test_failed`) for `GroupsDialog rename > swaps the name for a focused Group name field and posts group.rename ...`. Semantic assessment: the target ran and failed because the row has no Rename action yet, not on an import, fixture or syntax fault.
  - Evidence note: the `tap-flat` report was refused by the classifier (`invalid_record`, "Non-TAP data in report") because Testing Library error text puts unindented "Ignored nodes" lines inside the YAML block. The same run with the JUnit reporter (`--reporter=junit`, `DEBUG_PRINT_LIMIT=0 NO_COLOR=1`) was accepted, so that report is the evidence. Nothing was edited to make it parse.
- **Task 2 GREEN** (`b4bd42d`): 22/22, then 359/359 for the app suite.
- **Task 3 RED** (`3a72fae`): 13 of 26 tests failed on planned assertions (dialog and `All deliverables` header button not found) against an interface-only `AllDeliverablesDialog` stub committed with the tests. Classifier: `RED_EVIDENCE_OK`. Semantic assessment: failures are missing-behavior assertions; the stub exists so the failure is not a missing module.
- **Task 3 GREEN** (`f74dc10`): app suite 373/373, typecheck and build pass.

## Task Commits

1. **Task 1: Tracer, add a group from the header and pick it in the panel** - `9a201a9` (feat)
2. **Task 2: Rename, reorder and delete groups** - `9d92c4f` (test, RED), `b4bd42d` (feat, GREEN)
3. **Task 3: All deliverables dialog** - `3a72fae` (test, RED), `f74dc10` (feat, GREEN)

**Plan metadata:** committed with this SUMMARY (docs).

Tracer feedback gate: the tracer's `<verify>` (typecheck plus the dialog test) was re-run end to end before expansion and passed (auto mode, automated-only verify), so expansion proceeded.

## Files Created/Modified

- `packages/app/src/components/edit/GroupsDialog.tsx` - groups manager: add row, inline rename, move, delete confirm, conflict and failure banner, focus and close handling
- `packages/app/src/components/edit/AllDeliverablesDialog.tsx` - searchable list of every deliverable with Edit
- `packages/app/src/components/layout/SaasHeader.tsx` - editor buttons `All deliverables` and `Add group` (props `onShowAll`, `onAddGroup`)
- `packages/app/src/pages/DashboardPage.tsx` - state and wiring for both dialogs, closed on workspace change
- `packages/app/src/components/layout/chromeClasses.ts` - `iconButton`
- Tests: `GroupsDialog.test.tsx` (23), `AllDeliverablesDialog.test.tsx` (11), `SaasHeader.test.tsx` (+3 and a viewer assertion)

## Decisions Made

See `key-decisions` above. Two worth repeating: the dialog refuses to close while a change is saving (the toast is raised from the form's mutation callbacks), and the rename to an unchanged name is a no-op rather than an empty change set.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `iconButton` added to `chromeClasses.ts`, which is outside the plan's `files_modified`**
- **Found during:** Task 2
- **Issue:** The move arrows are icon-only 32px actions and no shared class existed; retyping a class string in the dialog is the drift `chromeClasses.ts` exists to prevent.
- **Fix:** Added `iconButton` (the same focus ring and disabled treatment as the other chrome buttons).
- **Files modified:** `packages/app/src/components/layout/chromeClasses.ts`
- **Committed in:** `b4bd42d`

**2. [Rule 1 - Bug] Test data in the Task 3 search case matched two deliverables**
- **Found during:** Task 3 GREEN
- **Issue:** The RED test searched `PORT` expecting only `Billing Portal`, but `Legacy Export` also contains "port". A second test looked up the closed dialog by role, which Testing Library excludes once it loses `open`.
- **Fix:** The search now uses `PORTAL`, and the closed-state assertion uses `queryByRole(...) toBeNull()`. Both were test mistakes, not behavior bugs.
- **Files modified:** `packages/app/src/components/edit/AllDeliverablesDialog.test.tsx`
- **Committed in:** `f74dc10`

**3. [Rule 3 - Blocking] `GroupsDialog.test.tsx` harness needed the new `onShowAll` header prop**
- **Found during:** Task 3 GREEN (typecheck)
- **Fix:** The harness passes `onShowAll={() => {}}` to `SaasHeader`.
- **Committed in:** `f74dc10`

---

**Total deviations:** 3 auto-fixed (1 bug in a test, 2 blocking) plus no behavior change to the plan.
**Impact on plan:** None on scope. The RED commit of Task 3 does not typecheck on its own (its tests pass `onShowAll`, which the header gains in the GREEN commit); the GREEN commit and every commit after it do.

## Issues Encountered

- The classifier could not read the vitest `tap-flat` report when a failure carries a Testing Library DOM dump; the JUnit report was used instead (see TDD record).
- Header comment in `SaasHeader.tsx` was reflowed to keep lines within the file's width.

## Known Stubs

None. `AllDeliverablesDialog` began as an interface-only stub in the RED commit and was implemented in the GREEN commit.

## Threat Flags

None. Both dialogs only use the existing change-set and snapshot endpoints with their role and version checks. T-03-28 is mitigated as planned: renames and deletes go through core group ops, and the dialog never writes `settings.non_filterable_groups`.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- 03-18 can add `Import Lite config` as a secondary header button before `All deliverables`; the header test already pins the order of the three buttons this plan owns.
- Needs a human look in a real browser: whether the undo toast's Undo button stays clickable while a modal dialog (groups or panel) is open, the `max-h-[80vh]` scroll and truncation, and the dialogs at 375, 768 and 1280 widths across themes. Ctrl+Z / Cmd+Z presses Undo outside text fields either way.

## Self-Check: PASSED

All four created files exist; commits `9a201a9`, `9d92c4f`, `b4bd42d`, `3a72fae`, `f74dc10` are on the branch (`commits: 5` measured from the ledger). `npm run typecheck -w @roadmapsnap/app`, `npm test -w @roadmapsnap/app` (373 tests) and `npm run build -w @roadmapsnap/app` pass.

---
*Phase: 03-change-engine-manual-editing-lite-import*
*Completed: 2026-12-05*
