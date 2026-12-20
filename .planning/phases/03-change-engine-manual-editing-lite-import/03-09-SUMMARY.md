---
phase: 03-change-engine-manual-editing-lite-import
plan: 09
subsystem: ui
tags: [react, tanstack-query, native-dialog, change-set, lite-parity, tdd]

requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: "POST /workspaces/:id/changesets (03-06), snapshot GET with version, group_id, groups, task_id (03-07), core applyOps and ops contract (03-04, 03-05)"
provides:
  - "DeliverablePanel: right-anchored native dialog, edit and add modes, one change set per Save, Discard changes sends nothing"
  - "api.postChangeSet, ChangeSetBody and ChangeSetResult, ApiGroup, ApiProject.group_id/version, ProjectDependency.task_id"
  - "ApiError.code and ApiError.details read from the API's JSON error body"
  - "useChangeSet(workspaceId) mutation that refetches the workspace snapshot"
  - "layout/chromeClasses.ts shared class strings"
  - "LiteTimelineGrid editable/onEditRow and LiteRoadmapView editing props; data-editable on .lite-area"
affects: [03-11 header and interim-modal removal, 03-12 panel fields and banners, 03-17 drag, 03-15 undo toast]

tech-stack:
  added: []
  patterns:
    - "Edit affordances are attributes and handlers only: with editing absent the Lite area renders Phase 2's markup byte for byte"
    - "Panel draft keyed on the deliverable id, so a background refetch never wipes what the user is typing"
    - "dialogShell carries only the shared surface; each dialog adds its own placement, size, radius and border width so no two utilities of one property compete"

key-files:
  created:
    - packages/app/src/components/edit/DeliverablePanel.tsx
    - packages/app/src/components/edit/DeliverablePanel.test.tsx
    - packages/app/src/hooks/useChangeSet.ts
    - packages/app/src/components/layout/chromeClasses.ts
  modified:
    - packages/app/src/api/client.ts
    - packages/app/src/api/client.test.ts
    - packages/app/src/components/lite/LiteTimelineGrid.tsx
    - packages/app/src/components/lite/LiteTimelineGrid.test.tsx
    - packages/app/src/components/lite/LiteRoadmapView.tsx
    - packages/app/src/pages/DashboardPage.tsx
    - packages/app/src/pages/DashboardPage.test.tsx
    - packages/app/src/index.css

key-decisions:
  - "Save in edit mode with an unchanged name closes without a request, so no empty change set or undo entry is created"
  - "The panel shows a bare role=alert line with the API message on failure; the conflict, deleted and forbidden banners and the dirty-close bar are left to 03-12 as planned"
  - "The slide-in is a small @keyframes block in index.css gated by prefers-reduced-motion: no-preference (UI-SPEC shell requirement); the affordance CSS (cursor, hover, focus ring) stays with 03-11"
  - "The tracer commit left the error-body parsing out of request() so Task 2's code and details tests had a genuine RED; the parsing landed in Task 2's GREEN commit"

patterns-established:
  - "New chrome components import button, field and dialog classes from components/layout/chromeClasses.ts"
  - "ApiError consumers branch on code, never on message text"

requirements-completed: [EDIT-01, EDIT-08]

actuals:
  tokens: 11500
  tasks: 2
  commits: 3
plan_head_before: cafe981683f45bd51cd89d895e016cb00879cd58
plan_head_after: 60a8640a365565836180346f29562603bec285f2
commits: 3

coverage:
  - id: D1
    description: "An editor clicks a deliverable's row name or Gantt bar and the edit side panel opens on it; group header, dependency icon, info link, status and risk indicators never open it"
    requirement: EDIT-01
    verification:
      - kind: unit
        ref: "packages/app/src/components/lite/LiteTimelineGrid.test.tsx#LiteTimelineGrid edit entry points (D-01, D-04)"
        status: pass
      - kind: integration
        ref: "packages/app/src/pages/DashboardPage.test.tsx#DashboardPage editing entry points (D-01, D-04) opens the side panel from a row name and saves a rename as one change set"
        status: pass
    human_judgment: false
  - id: D2
    description: "Save sends exactly one change set { ops, expected } with the loaded version; Discard changes sends nothing; add mode posts task.create { ref: 'new', name, group: null } with expected {}"
    requirement: EDIT-01
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/DeliverablePanel.test.tsx"
        status: pass
    human_judgment: false
  - id: D3
    description: "Viewers get no editing prop: no data-editable, no roles or tab stops on rows, clicks do nothing; with editable absent the grid keeps Phase 2's golden markup"
    requirement: EDIT-08
    verification:
      - kind: integration
        ref: "packages/app/src/pages/DashboardPage.test.tsx#gives viewers Lite as is: no data-editable, no roles on names, nothing opens"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/lite/LiteTimelineGrid.test.tsx#LiteTimelineGrid golden markup (unchanged, 12 cases)"
        status: pass
    human_judgment: false
  - id: D4
    description: "ApiError carries the API's machine code and errors array; the CR-02 guarantees (204 body, failed request) are tested through postChangeSet"
    requirement: EDIT-01
    verification:
      - kind: unit
        ref: "packages/app/src/api/client.test.ts#request (through postChangeSet)"
        status: pass
    human_judgment: false
  - id: D5
    description: "The panel looks right (right-anchored, 480px, slide-in, focus ring) in a real browser"
    requirement: EDIT-01
    human_judgment: true
    rationale: "jsdom has no layout or animation; the visual shell is for the user to eyeball with the phase UAT (affordance CSS lands in 03-11)"

duration: 20 min
completed: 2026-11-29
status: complete
---

# Phase 3 Plan 09: Deliverable side panel and change-set client Summary

**An editor clicks a deliverable's name or bar, renames it in a right-anchored native-dialog panel and saves one `task.update` change set with the loaded version; ApiError now carries the API's code and errors, and viewers keep Lite's plain markup.**

## Performance

- **Duration:** about 20 min
- **Completed:** 2026-11-29
- **Tasks:** 2 (a tracer, then a TDD task)
- **Files modified:** 12 (4 created, 8 modified)

## Accomplishments

- `DeliverablePanel` (edit and add modes) over the new `useChangeSet` hook and `api.postChangeSet`; the add mode reads "Add deliverable" and posts `task.create { ref: 'new', name, group: null }` with `expected: {}` for the header button wired in 03-11.
- `LiteTimelineGrid` takes `editable`/`onEditRow`: the row name becomes a keyboard-reachable button named "Edit {name}", each `.gantt-bar` opens the panel on a mouse click. `LiteRoadmapView` takes `editing` and sets `data-editable` on `.lite-area`. A structural test shows editing adds attributes and handlers only (same elements, same text), and the 12 golden-markup cases pass unchanged.
- `DashboardPage` passes `editing` only when `can('editor')`; names resolve to the payload project (unique names, D-16) and the panel stays mounted so the dialog can animate.
- `ApiError` gained `code` and `details`; `request()` reads them from the error body, with the message, error, statusText fallback chain unchanged. The CR-02 tests moved onto `postChangeSet`, so `client.test.ts` no longer calls any Phase 2 single-project method.
- `chromeClasses.ts` exports `primaryButton`, `secondaryButton`, `dangerButton`, `textDangerButton`, `fieldInput`, `fieldLabel`, `dialogShell`.

## Task Commits

1. **Task 1: Tracer, row name click, rename in the panel, one change set** - `29ae46a` (feat)
2. **Task 2 RED: failing tests for ApiError code and details** - `b0064eb` (test)
3. **Task 2 GREEN: ApiError carries the API's code and details** - `60a8640` (feat)

No refactor commit (nothing to clean up).

## TDD Notes (Task 2)

- **RED:** the 409 CONFLICT and 422 CYCLE cases in `client.test.ts` failed on `code` being `undefined` (the planned assertion). `gsd-tools check tdd-red-evidence` returned `RED_EVIDENCE_OK` on the tap-flat report. Semantic assessment: both targets ran and failed on the code and errors assertions because `request()` did not read them.
- **GREEN:** the parsing in `request()`; 218 app tests pass.
- To get that RED honestly, the tracer commit kept `request()` unchanged while the `ApiError` constructor and `postChangeSet` shipped with it.

## Files Created/Modified

- `packages/app/src/components/edit/DeliverablePanel.tsx` and `.test.tsx` - the panel and its request-body tests
- `packages/app/src/hooks/useChangeSet.ts` - mutation, invalidates `['workspace', id, 'projects']`
- `packages/app/src/components/layout/chromeClasses.ts` - shared class strings
- `packages/app/src/api/client.ts` and `.test.ts` - DTOs, `postChangeSet`, error code and details
- `packages/app/src/components/lite/LiteTimelineGrid.tsx`, `LiteRoadmapView.tsx` and the grid tests - editing props
- `packages/app/src/pages/DashboardPage.tsx` and `.test.tsx` - panel wiring and the editor and viewer cases
- `packages/app/src/index.css` - panel slide-in keyframes

## Decisions Made

See `key-decisions` above. The ones to remember: an unchanged name sends nothing, failures show a plain alert line until 03-12's banners, and `dialogShell` is surface-only.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] Panel draft survived refetches**
- **Found during:** Task 1
- **Issue:** Resetting the draft whenever the `project` object changed would have wiped a name being typed on every background refetch.
- **Fix:** The reset effect is keyed on `project.id`, not the object.
- **Files modified:** `packages/app/src/components/edit/DeliverablePanel.tsx`
- **Commit:** `29ae46a`

**2. [Rule 3 - Blocking] dialogShell cannot hold size and radius**
- **Found during:** Task 1
- **Issue:** The side panel needs a different width, radius and border than a centered dialog, and two Tailwind utilities of one property resolve by stylesheet order, not class order.
- **Fix:** `dialogShell` carries only fill, text, shadow, backdrop and border color; each dialog adds its own placement.
- **Files modified:** `packages/app/src/components/layout/chromeClasses.ts`
- **Commit:** `29ae46a`

**3. [Plan sequencing] Error-body parsing moved from Task 1 to Task 2**
- Task 1's action lists the parsing; it was committed in Task 2's GREEN so that task's RED was genuine rather than an unexpected green. End state matches the plan.

**4. [Plan scope] Slide-in keyframes added to `index.css`**
- Not in `files_modified`; the UI-SPEC shell requires the 200ms slide with a reduced-motion opt-out and the panel is where it belongs. The affordance CSS stays with 03-11.

**Total deviations:** 4 (1 missing-critical, 1 blocking, 2 sequencing or scope notes). **Impact:** none on behavior.

## Issues Encountered

- A test asserting "no dialog at all" for viewers failed because the Phase 2 header dialogs are always in the DOM; it now asserts no `dialog[open]`.

## Known Stubs

None. The panel intentionally has only the Name field; the remaining fields, the dirty-close bar and the banners are 03-12's scope, not stubs.

## Threat Flags

None. T-03-19 (editing props only for editors, API still answers 403) and T-03-20 (names as React text and attributes only, no `dangerouslySetInnerHTML` for tenant data) are implemented as planned.

## Verification

- `npm run typecheck -w @roadmapsnap/app`: pass
- `npm test -w @roadmapsnap/app`: 16 files, 218 tests pass
- `npm run build -w @roadmapsnap/app`: pass
- `npm test` (Lite): 759 pass, 0 fail
- `! grep -nwE "(create|update|delete)Project" packages/app/src/api/client.test.ts`: succeeds

## Next Phase Readiness

03-11 can add the header Add deliverable button (mode `add`), the View only badge and the affordance CSS, and retire the Phase 2 modals and single-project client methods (no test now calls them). 03-12 fills the panel's fields and banners, keyed off `ApiError.code`.

## Self-Check: PASSED

- All four created files exist on disk; commits `29ae46a`, `b0064eb`, `60a8640` are ancestors of HEAD.
