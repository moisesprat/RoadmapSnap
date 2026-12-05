---
phase: 03-change-engine-manual-editing-lite-import
plan: 15
subsystem: ui
tags: [react, combobox, aria, dependencies, cycle-detection, vitest]

# Dependency graph
requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: "03-14 DeliverablePanel with undo toast and delete; 03-12 panel draft, dry run and banners; core applyOps dependency.add/remove and the cycle rule (03-05/03-06)"
provides:
  - "DependencyPicker: Depends on rows with From/To milestone selects, summary line, Remove, and a searchable combobox"
  - "Draft.dependencies and buildChangeSet diff of the loaded inbound edges into dependency.remove then dependency.add ops, in the panel's one change set"
  - "Inline loop and duplicate messages mapped from the applyOps dry run to the row that produced them; the server's 422 CYCLE shown in the same place"
  - "Read-only Blocks section in edit mode"
affects: [03-16, 03-17, groups dialog, milestone drag]

# Actuals (#2632)
actuals:
  tokens: 12170
  tasks: 3
  commits: 5
plan_head_before: 39fae3c483672ace0743c62db02bf5053331e51e
plan_head_after: df86988d2978ab2091ec1ac7645d17e61e845149
commits: 5

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Dry-run errors map to draft rows through BuiltChangeSet.dependencyRows (op index to row index), so a CYCLE or DUPLICATE_DEPENDENCY error lands on the row that produced it"
    - "Loaded edges are matched one to one against draft rows: unmatched loaded edges become dependency.remove, unmatched rows become dependency.add, so a repeated row is sent as an add and core refuses it as a duplicate"
    - "A server 422 CYCLE is read from the mutation error's details by code and op index, and retired by any change to the rows"

key-files:
  created:
    - packages/app/src/components/edit/DependencyPicker.tsx
    - packages/app/src/components/edit/DependencyPicker.test.tsx
  modified:
    - packages/app/src/components/edit/DeliverablePanel.tsx
    - packages/app/src/components/edit/DeliverablePanel.test.tsx
    - packages/app/src/components/edit/deliverableDraft.ts

key-decisions:
  - "Dependency ops are emitted with explicit fromMilestone/toMilestone null for the Lite default endpoints, the same shape core's inverse uses, so Undo and the original compare equal"
  - "Removes are sent before adds, so changing a row's From/To never collides with its own old edge"
  - "Loops are checked by core applyOps in the dry run (rejectCycles is its default), so the browser and the API share one rule and one message (formatCycleMessage); nothing in the picker re-implements it"
  - "A server CYCLE keeps Save disabled until a row changes, because resending the same change set can only get the same answer; changing any row calls changeSet.reset()"
  - "Option lists render at most 8 candidates; typing narrows the rest (no extra 'showing 8 of n' copy, which the UI-SPEC copy table does not have)"
  - "Blocks is built from the loaded model's inbound edges that name this deliverable, with core's Last/First defaults, and truncates each summary line with the full text in title"

patterns-established:
  - "Combobox: input role=combobox with aria-expanded/aria-controls/aria-activedescendant, in-flow listbox (not absolutely positioned, so the scrolling panel body never clips it), Enter and Escape always handled and prevented so the surrounding form and dialog never see them"
  - "A press inside the listbox is prevented on mousedown so focus stays in the combobox until the pick lands"

requirements-completed: [EDIT-04]

coverage:
  - id: D1
    description: "An editor picks a blocker by name and Save sends dependency.add (null From/To) in the panel's one change set with the deliverable's loaded version; removing an existing edge sends dependency.remove with its exact keys; add mode addresses the new deliverable by its ref"
    requirement: EDIT-04
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/DependencyPicker.test.tsx#DependencyPicker tracer (EDIT-04): pick a blocker by name and Save stores it"
        status: pass
    human_judgment: false
  - id: D2
    description: "Each row has From milestone and To milestone selects defaulting to Last/First milestone (key) stored as null, then every workflow milestone and never a state, with the {blocker} ({from}) → {this} ({to}) summary"
    requirement: EDIT-04
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/DependencyPicker.test.tsx#DependencyPicker milestones (D-08)"
        status: pass
    human_judgment: false
  - id: D3
    description: "A row that closes a loop shows the danger border and the exact core message 'Would create a loop: A (M3) → B (M1) → A' as an alert, aria-invalid and aria-describedby, and disables Save until the row is changed or removed; a duplicate blocker with identical keys blocks Save, different keys are allowed; a server 422 CYCLE shows in the same place"
    requirement: EDIT-04
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/DependencyPicker.test.tsx#DependencyPicker loops (D-09)"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/edit/DependencyPicker.test.tsx#DependencyPicker duplicates"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/edit/DependencyPicker.test.tsx#DependencyPicker server loop answer (D-09)"
        status: pass
    human_judgment: false
  - id: D4
    description: "The combobox filters case-insensitively, shows at most 8 options in a max-h-48 scrolling list, never offers the deliverable itself, moves with the arrow keys, picks with Enter without submitting, closes the list then the combobox with Escape, and keeps focus after a pick"
    requirement: EDIT-04
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/DependencyPicker.test.tsx#DependencyPicker combobox"
        status: pass
    human_judgment: false
  - id: D5
    description: "Empty states (no rows, no match, no other deliverable), the read-only Blocks list with its empty copy and helper line, 300-character name truncation, and a scrolling body with 30 rows"
    requirement: EDIT-04
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/DependencyPicker.test.tsx#DependencyPicker empty states"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/edit/DependencyPicker.test.tsx#Blocks (read only, edit mode)"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/edit/DependencyPicker.test.tsx#DependencyPicker long text and overflow"
        status: pass
    human_judgment: false
  - id: D6
    description: "In a real browser, Escape inside the combobox closes the list or the combobox without closing the native dialog, the listbox scrolls and highlights as expected, the danger border and messages read across the eight themes, and the panel body (not header or footer) scrolls with many rows"
    requirement: EDIT-04
    verification: []
    human_judgment: true
    rationale: "jsdom has no layout, no scrolling and does not dispatch the dialog's cancel event from a keydown; the tests assert the keydown default is prevented and the scroll container classes, but real focus, the native Escape/cancel interplay and the visual result need a browser."

# Metrics
duration: 8min
completed: 2026-12-05
status: complete
---

# Phase 3 Plan 15: Dependency picker Summary

**Searchable Depends-on picker in the deliverable panel: From/To milestones with Lite's defaults, loops and duplicates caught inline by the same core applyOps rule the API repeats, a keyboard-complete combobox, and a read-only Blocks list**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-05T06:12:13Z
- **Completed:** 2026-12-05T06:20:00Z
- **Tasks:** 3
- **Files modified:** 5 (2 created, 3 modified)

## Accomplishments

- An editor adds a blocker by typing part of its name, and removes one with Remove. Save diffs the loaded inbound edges against the draft rows: removed edges become `dependency.remove` (exact keys), new ones `dependency.add` (null From/To for the defaults), in the same change set as every other edit, carrying the deliverable's loaded version. Add mode addresses the new deliverable by its ref.
- Each row has `From milestone` and `To milestone` selects (`Last milestone (M3)` / `First milestone (M1)` defaults stored as null, then each workflow milestone, never a state) and the 12px summary `{blocker} ({from}) → {this} ({to})`.
- After every change the panel's core `applyOps` dry run reports loops (`CYCLE`) and repeats (`DUPLICATE_DEPENDENCY`); each error maps to the draft row that produced it. The row gets `border-danger`, the exact core message as `role="alert"`, `aria-invalid` and `aria-describedby` on its selects, and Save is disabled with `aria-describedby` on the same message. The A/B fixture reads `Would create a loop: A (M3) → B (M1) → A`.
- A server 422 `CYCLE` renders its message under the matching row, or under the section when no row matches, instead of the generic failure banner; Save stays disabled until a row changes.
- The combobox follows the ARIA pattern, filters by case-insensitive substring, shows at most 8 options in a `max-h-48` scrolling list, never offers the deliverable itself, and handles Arrow keys, Enter (never submits the panel) and a two-step Escape. Empty copy for no rows, no match and no other deliverable. Edit mode lists what depends on this deliverable under `Blocks`, with the helper line.

## TDD record

Task 1 is a tracer (no RED commit). Tasks 2 and 3 followed RED then GREEN. `workflow.tdd_mode` is off, so the machine RED classifier was not run; the semantic assessment is below.

- **Task 2 RED** (`d2ddaf9`): 10 of 15 tests failed, each on a planned assertion (`Unable to find a label with the text of: From milestone` and `To milestone`, no `role="alert"` row message, no summary line, no loop or 422 text under the row). The 5 tracer tests still passed. No import, syntax or fixture fault.
- **Task 2 GREEN** (`2ba2cd8`): one test expectation was wrong and fixed in the same commit (after removing a looping row with nothing else changed, Save is enabled, since an edit with no ops simply closes; the test had asserted disabled). 15/15, app suite 320/320.
- **Task 3 RED** (`9d8eb7f`): 13 of 31 tests failed on planned assertions (12 options instead of 8, no `aria-activedescendant` movement, Enter and Escape default not prevented, missing empty copy, no `Blocks` heading). Regression locks that already passed: case-insensitive filter, reopening after Escape (strengthened to assert `aria-expanded` false first), truncation, Blocks absent in add mode, and the style-scale check, now extended to the picker source.
- **Task 3 GREEN** (`df86988`): two test queries needed scoping, because a native `<select>` also has role `combobox` (the Group select), so `queryByRole('combobox')` matched it; they now name `Search deliverables`. App suite 336/336, root `npm test` 773/773, app build passes.

## Task Commits

1. **Task 1: Tracer, pick a blocker by name and Save stores the dependency** - `47da604` (feat)
2. **Task 2: From/To milestones, duplicates and inline loop detection** - `d2ddaf9` (test, RED), `2ba2cd8` (feat, GREEN)
3. **Task 3: Combobox keyboard and ARIA, empty states, Blocks and overflow** - `9d8eb7f` (test, RED), `df86988` (feat, GREEN)

Tracer gate: HUMAN_VERIFY_MODE is `end-of-phase` and the tracer's `<verify>` is automated only, so it was re-run (typecheck plus the tracer tests, then the full app suite) and passed before expansion.

**Plan metadata:** committed with this SUMMARY (docs).

## Files Created/Modified

- `packages/app/src/components/edit/DependencyPicker.tsx` - rows, selects, summary, row and section messages, combobox
- `packages/app/src/components/edit/DependencyPicker.test.tsx` - 31 tests at panel level (stubbed fetch, so request bodies are asserted)
- `packages/app/src/components/edit/DeliverablePanel.tsx` - picker wiring, server CYCLE handling, Blocks section, Save and `aria-describedby` rules
- `packages/app/src/components/edit/deliverableDraft.ts` - `DraftDependency`, `Draft.dependencies`, edge diff in `buildChangeSet`, `BuiltChangeSet.dependencyRows`, `groupErrors(errors, built)`
- `packages/app/src/components/edit/DeliverablePanel.test.tsx` - style-scale check now covers the picker source

## Decisions Made

See `key-decisions` above. The two worth repeating: loops use the core dry run and its message verbatim (no second implementation of the rule), and a server CYCLE keeps Save disabled until the rows change.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Focus after Remove, and Enter/Escape isolation**
- **Found during:** Tasks 1 and 3
- **Issue:** Removing a row would drop focus to the dialog, and a bare Enter or Escape in the combobox would submit the panel form or reach the native dialog's cancel and close the panel.
- **Fix:** Remove hands focus to the Add dependency button (or the combobox when it is open); the combobox prevents and stops Enter and Escape itself.
- **Files modified:** `DependencyPicker.tsx`
- **Verification:** tests assert the keydown default is prevented and no change set is posted by Enter.
- **Committed in:** `df86988`

**2. [Rule 3 - Blocking] The picker needed props beyond the plan's list**
- **Found during:** Task 2
- **Issue:** The plan lists `draftDependencies, onChange, candidates, workflow, errorsByRow, thisName`. The panel also has to name each row's message on the disabled Save button and show a server loop that names no row.
- **Fix:** Added `errorIdFor`, `sectionError` and `sectionErrorId`; the plan's props are unchanged.
- **Files modified:** `DependencyPicker.tsx`, `DeliverablePanel.tsx`
- **Committed in:** `2ba2cd8`

---

**Total deviations:** 2 auto-fixed (1 missing critical, 1 blocking)
**Impact on plan:** Both needed for the accessibility and error-placement requirements. No scope creep.

## Issues Encountered

- A native `<select>` has the ARIA role `combobox`, so any test or query for the picker's combobox must name it (`Search deliverables`).
- The 8-option cap means a candidate beyond the eighth match is reachable only by typing more; the UI-SPEC has no "showing 8 of n" copy, so none was added.

## Known Stubs

None.

## Threat Flags

None. The only request path is the existing change-set endpoint, which repeats the role, version and loop checks (T-03-27 accepted: the dry run is one breadth-first search per added edge).

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- The panel now carries details, milestones, dependencies and delete in one change set with one undo entry. Surfaces that reuse `useChangeSet` and the toast (groups dialog, milestone drag) are unaffected.
- Needs a human look in a real browser (D6): Escape inside the combobox versus the native dialog's own Escape, the scrolling listbox and panel body, and the danger row styling across themes.

## Self-Check: PASSED

Created files exist; commits `47da604`, `d2ddaf9`, `2ba2cd8`, `9d8eb7f`, `df86988` are on the branch; `npm run typecheck -w @roadmapsnap/app`, `npm test -w @roadmapsnap/app` (336 tests), `npm run build -w @roadmapsnap/app` and root `npm test` (773 tests) pass.

---
*Phase: 03-change-engine-manual-editing-lite-import*
*Completed: 2026-12-05*
