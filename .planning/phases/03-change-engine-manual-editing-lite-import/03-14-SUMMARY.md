---
phase: 03-change-engine-manual-editing-lite-import
plan: 14
subsystem: ui
tags: [react, popover-api, native-dialog, undo, tanstack-query, vitest]

# Dependency graph
requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: "03-12 DeliverablePanel with conflict, deleted and forbidden banners; 03-11 useChangeSet and the change-set endpoint with its inverse (03-06)"
provides:
  - "UndoToastProvider: one top-layer popover=manual toast, replaced by the next change"
  - "useUndoToast(): show({ message, name, workspaceId, inverse }) and showError({ message, onRefresh? })"
  - "ConfirmDialog: shared destructive confirm shell (safe button focused, Escape and backdrop choose it)"
  - "Panel save, add and delete raise the toast; Delete deliverable footer action with the dependency-count confirm"
  - "Popover API polyfill for jsdom in src/test/setup.ts"
affects: [03-15, 03-16, 03-17, groups dialog undo, milestone drag undo]

# Actuals (#2632)
actuals:
  tokens: 15102
  tasks: 3
  commits: 5
plan_head_before: 166423bd5523d20ae5ded5377cea478c4e120aab
plan_head_after: 54f81d60fbb0836145f4518b26b29f0922ef6d56
commits: 5

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Popover API host (popover=manual) appended to document.body through a portal, raised again by a MutationObserver whenever a dialog opens"
    - "Toast view keyed by toast id, so replacing the toast drops the previous inverse and its timers"
    - "Undo is a one-shot: a ref guard plus the phase state, so a double press or Ctrl+Z repeat cannot resend the inverse"
    - "Confirm dialogs stop cancel and close propagation, because React bubbles them through the component tree into the panel"

key-files:
  created:
    - packages/app/src/components/edit/UndoToast.tsx
    - packages/app/src/hooks/useUndoToast.ts
    - packages/app/src/components/edit/UndoToast.test.tsx
    - packages/app/src/components/edit/ConfirmDialog.tsx
    - packages/app/src/components/edit/ConfirmDialog.test.tsx
  modified:
    - packages/app/src/components/edit/DeliverablePanel.tsx
    - packages/app/src/components/edit/DeliverablePanel.test.tsx
    - packages/app/src/pages/DashboardPage.tsx
    - packages/app/src/api/client.ts
    - packages/app/src/test/setup.ts
    - packages/app/src/index.css
    - packages/app/src/components/layout/chromeClasses.ts
    - packages/app/src/components/layout/SaasHeader.tsx

key-decisions:
  - "ChangeSetResult.inverse is { ops, expected } (what the API returns and what changesets.test.js posts back), not unknown[]; Undo posts it unchanged"
  - "useUndoToast is a no-op without a provider, so surfaces and their tests render without setup; DashboardPage wraps its content in UndoToastProvider"
  - "An undo answered 409 CONFLICT becomes a role=alert toast with Refresh that stays until dismissed; any other failure reads 'Could not undo. Try again.'"
  - "After a delete, focus goes to the header Add deliverable button (ADD_DELIVERABLE_ID) once the panel dialog has closed, because the invoking row is gone"
  - "A 409 on delete refetches the workspace projects so the next open of the panel carries the current version"

patterns-established:
  - "Surfaces call useUndoToast().show with the inverse from result.inverse after a successful change set"
  - "Destructive actions open ConfirmDialog with a safe-first button pair and a pending and failure row"

requirements-completed: [EDIT-01, EDIT-06, EDIT-07]

coverage:
  - id: D1
    description: "After a panel save or add, a toast offers Undo for 10 seconds; Undo posts the inverse the API returned through the same endpoint, then shows Change undone. for 4 seconds with no Undo button"
    requirement: EDIT-06
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/UndoToast.test.tsx#Undo posts exactly the inverse the API returned, then reads Change undone. with no Undo button"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/edit/UndoToast.test.tsx#UndoToast lifetime"
        status: pass
    human_judgment: false
  - id: D2
    description: "Only the last change can be undone; a second Undo press or Ctrl+Z repeat cannot resend the inverse; a conflicting undo is refused and writes nothing"
    requirement: EDIT-06
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/UndoToast.test.tsx#UndoToast replacement (D-12: last change only)"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/edit/UndoToast.test.tsx#UndoToast refused and failed undo (T-03-26, EDIT-06)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Ctrl+Z and Cmd+Z press Undo outside text fields and do nothing while typing"
    requirement: EDIT-06
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/UndoToast.test.tsx#UndoToast keyboard path"
        status: pass
    human_judgment: false
  - id: D4
    description: "Deleting a deliverable asks once through ConfirmDialog with the dependency-count copy, posts task.delete with the loaded version, and Undo restores it with its milestones and edges"
    requirement: EDIT-07
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/DeliverablePanel.test.tsx#DeliverablePanel delete (D-12, D-13)"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/edit/ConfirmDialog.test.tsx#ConfirmDialog"
        status: pass
    human_judgment: false
  - id: D5
    description: "The toast stacks above native dialogs in a real browser (top layer through the Popover API), sits bottom-left, and reads correctly across the six themes"
    requirement: EDIT-06
    verification: []
    human_judgment: true
    rationale: "jsdom has no top layer or layout; the polyfill only records that showPopover was called. Stacking over the open panel and confirm dialog, and the visual placement, need a real browser."

# Metrics
duration: 8min
completed: 2026-11-29
status: complete
---

# Phase 3 Plan 14: Undo toast and delete confirm Summary

**Top-layer undo toast (popover=manual) that posts the API's inverse change set unchanged, a shared ConfirmDialog, and a panel delete flow whose Undo restores the deliverable, its milestones and its edges**

## Performance

- **Duration:** 8 min
- **Started:** 2026-11-29T16:23:37Z (commit ledger time)
- **Completed:** 2026-11-29T16:31:00Z
- **Tasks:** 3
- **Files modified:** 13 (5 created, 8 modified)

## Accomplishments

- Every panel save and add raises `Saved {name}.` or `Added {name}.` with Undo. Undo posts exactly the inverse the API returned through `useChangeSet` (same endpoint, role check and version check), shows `Undoing…`, then `Change undone.` for 4 s with no button, so the inverse cannot be sent twice.
- The toast lives in a `popover="manual"` host appended to `document.body`, is shown again whenever a dialog opens, lasts 10 s, pauses on pointer or focus and restarts in full on leave, never takes focus, and answers Ctrl+Z or Cmd+Z outside text fields.
- A conflicting undo (409 CONFLICT) is refused as a `role="alert"` toast with Refresh that stays until dismissed; nothing is overwritten. Any other failure reads `Could not undo. Try again.`
- `ConfirmDialog` is the shared destructive shell. The panel footer gets `Delete deliverable` (edit mode only), which opens it with the inbound plus outbound dependency count in the zero, one and many variants. Confirming posts `task.delete` with the loaded version, closes both, and shows `Deleted {name}.` with an Undo of the returned `task.create` plus `dependency.add` ops.

## TDD record

Task 1 is a tracer (no RED commit). Tasks 2 and 3 followed RED then GREEN.

- **Task 2 RED** (`07986c7`): 9 of 24 tests failed on the planned assertions (timer and pause, 4 s message, dialog re-raise, Ctrl+Z, Cmd+Z, Refresh button, motion CSS). The other 15 already passed and act as regression locks (replacement, failure texts, dismiss, focus). Semantic assessment: each failure was an assertion about missing behavior, not an import or fixture fault.
  - One RED correction before committing: `index.css?raw` returns an empty string under Vitest, which made the "no animation outside the media query" test pass vacuously. The test now reads the file with `node:fs` (the pattern `pageIsolation.test.tsx` uses) and has a guard test that fails if the stylesheet is empty.
- **Task 2 GREEN** (`eeac12d`): 24/24.
- **Task 3 RED** (`1cead17`): 13 new panel tests and 9 ConfirmDialog tests failed against an interface-only `ConfirmDialog` stub and no Delete button. The stub and `ADD_DELIVERABLE_ID` were committed with RED so the tests fail on assertions rather than on a missing module.
- **Task 3 GREEN** (`54f81d6`): full app suite 305/305.

## Task Commits

1. **Task 1: Tracer, panel save then Undo restores the old value** - `38a917f` (feat)
2. **Task 2: Toast lifetime, replacement, keyboard path, refused undo** - `07986c7` (test, RED), `eeac12d` (feat, GREEN)
3. **Task 3: Delete through ConfirmDialog and undo the delete** - `1cead17` (test, RED), `54f81d6` (feat, GREEN)

**Plan metadata:** committed with this SUMMARY (docs).

## Files Created/Modified

- `packages/app/src/components/edit/UndoToast.tsx` - provider, popover host, undo and error toast views, pause and keyboard handling
- `packages/app/src/hooks/useUndoToast.ts` - `useUndoToast`, the toast types, and `useToastUndo` (one-shot Undo through `useChangeSet`)
- `packages/app/src/components/edit/ConfirmDialog.tsx` - shared destructive confirm shell
- `packages/app/src/components/edit/DeliverablePanel.tsx` - toast after save and add, Delete footer action, confirm wiring, focus return
- `packages/app/src/pages/DashboardPage.tsx` - page content wrapped in `UndoToastProvider`
- `packages/app/src/api/client.ts` - `ChangeSetResult.inverse` typed as `ChangeSetBody`
- `packages/app/src/test/setup.ts` - Popover API polyfill (`showPopover`, `hidePopover`, `togglePopover`)
- `packages/app/src/index.css` - `.saas-toast` joins the chrome reset; fade-in only under `prefers-reduced-motion: no-preference`
- `packages/app/src/components/layout/chromeClasses.ts`, `SaasHeader.tsx` - `ADD_DELIVERABLE_ID` and the id on the header's Add deliverable button
- Tests: `UndoToast.test.tsx` (24), `ConfirmDialog.test.tsx` (10), `DeliverablePanel.test.tsx` (+17)

## Decisions Made

- Posted the inverse exactly as received (`{ ops, expected }`) and typed it that way, rather than rebuilding ops or ids on the client (T-03-26).
- `useUndoToast` is a no-op without a provider so existing panel tests and any standalone surface need no wrapper.
- Footer `Delete deliverable` is disabled while a conflict or deleted banner blocks the panel, since a stale-version delete could only 409.
- `ConfirmDialog` renders inside the panel's form but as a top-layer modal; its buttons are `type="button"`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] `ChangeSetResult.inverse` was typed `unknown[]` but the API returns `{ ops, expected }`**
- **Found during:** Task 1 (reading the engine and `changesets.test.js`, which posts `del.json().inverse` directly)
- **Issue:** The client type did not match the wire shape, so Undo could not have been typed against the real answer.
- **Fix:** Typed it as `ChangeSetBody`. Existing test stubs that answer `inverse: []` still work: the provider treats an inverse without ops as nothing to undo and shows the confirmation without an Undo button.
- **Files modified:** `packages/app/src/api/client.ts`
- **Committed in:** `38a917f`

**2. [Rule 3 - Blocking] The chrome reset did not cover the toast**
- **Found during:** Task 1
- **Issue:** Tailwind preflight is off; `index.css` restores box-sizing, border and button resets only for named chrome selectors, so toast buttons and text would have rendered unreset.
- **Fix:** Added `.saas-toast` to the scoped reset selectors.
- **Files modified:** `packages/app/src/index.css`
- **Committed in:** `38a917f`

**3. [Rule 1 - Bug] Escape on the nested confirm also closed the panel**
- **Found during:** Task 3 (a panel test failed on the second open of the confirm)
- **Issue:** React bubbles `cancel` and `close` through the component tree, so Escape on the confirm reached the panel's `onCancel`. A dirty draft then showed the unsaved-changes bar and replaced the footer.
- **Fix:** `ConfirmDialog` calls `stopPropagation` in `onCancel` and `onClose`. The panel test now asserts the unsaved bar does not appear.
- **Files modified:** `packages/app/src/components/edit/ConfirmDialog.tsx`, `DeliverablePanel.test.tsx`
- **Committed in:** `54f81d6`

**4. [Rule 2 - Missing critical] A refused delete left the panel on a stale version**
- **Found during:** Task 3
- **Issue:** A 403 on delete did not refresh the role, and a 409 left the loaded version stale with only a generic failure line.
- **Fix:** 403 invalidates `['me']` (as saves do); 409 invalidates the workspace projects so the next open carries the current version; footer Delete is disabled while a conflict or deleted banner is showing.
- **Files modified:** `packages/app/src/components/edit/DeliverablePanel.tsx`, `DeliverablePanel.test.tsx`
- **Committed in:** `54f81d6`

**5. [Rule 3 - Blocking] Files outside the plan's `files_modified` list**
- `index.css`, `client.ts`, `chromeClasses.ts` and `SaasHeader.tsx` were touched for items 1, 2 and the focus-return target (an id on the header's Add deliverable button). No behavior of the header changed.

---

**Total deviations:** 4 auto-fixed (2 bugs, 1 missing critical, 1 blocking) plus 1 scope note
**Impact on plan:** All needed for correctness. No scope creep beyond the small header id.

## Issues Encountered

- `?raw` imports of CSS are empty under Vitest, so the reduced-motion test reads `index.css` through `node:fs`, with a guard against an empty read.
- After a refused delete, retrying in the same confirm cannot succeed until the panel is reopened (the panel keeps the version it was opened on, D-10). The failure line follows the UI-SPEC text; the 409 refetch makes the reopen current.

## Known Stubs

None. `ConfirmDialog` began as an interface-only stub in the RED commit and was implemented in the GREEN commit.

## Threat Flags

None. The only new request path is Undo, which posts through the existing change-set endpoint with its role and version checks (T-03-26 mitigated; asserted by the refused-undo tests, which show exactly one request and no retry).

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plans that add undoable actions (groups dialog, milestone drag) call `useUndoToast().show` with `result.inverse`; `showError` covers their failure and conflict toasts.
- Needs a human look in a real browser: stacking of the toast above the open panel and confirm dialog (the top layer is not simulated by jsdom), and placement at 375, 768 and 1280 widths.

## Self-Check: PASSED

All created files exist; commits `38a917f`, `07986c7`, `eeac12d`, `1cead17`, `54f81d6` are on the branch; `npm run typecheck -w @roadmapsnap/app`, `npm test -w @roadmapsnap/app` (305 tests) and `npm run build -w @roadmapsnap/app` pass.

---
*Phase: 03-change-engine-manual-editing-lite-import*
*Completed: 2026-11-29*
