---
phase: 03-change-engine-manual-editing-lite-import
plan: 11
subsystem: ui
tags: [react, header, rbac-chrome, lite-parity, css, change-set]

requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: "DeliverablePanel add mode, useChangeSet, api.postChangeSet, chromeClasses.ts, data-editable on .lite-area (03-09); retired API project write routes (03-10)"
provides:
  - "SaasHeader: Add deliverable (primary, editors and admins) or the View only badge (viewers); onAddDeliverable prop"
  - "ViewOnlyBadge: 24px plain-text chip with the D-04 title"
  - "DashboardPage: header Add deliverable opens DeliverablePanel in add mode; UI-SPEC empty-workspace notices per role"
  - "Phase 2 interim project modals, useProjectMutations and the three single-project write methods removed; postChangeSet is the app's only roadmap write method"
  - "packages/tokens/components.css section 'Edit affordances: SaaS only, inert in Lite' under .lite-area[data-editable=\"true\"]"
affects: [03-12 add-mode fields on the same panel, 03-13 header Import Lite config / All deliverables / Add group buttons, 03-17 drag marker cursors]

tech-stack:
  added: []
  patterns:
    - "Role-specific header chrome: can('editor') picks the action, otherwise the badge; the API still enforces roles"
    - "Edit affordance CSS lives in tokens components.css, scoped to the data-editable attribute, limited to cursor, :hover underline and :focus-visible outline"
    - "Golden parity test for editors: normalize away role, tabindex, aria and data attributes and require equality with the editable-false and Lite markup"

key-files:
  created:
    - packages/app/src/components/edit/ViewOnlyBadge.tsx
  modified:
    - packages/app/src/components/layout/SaasHeader.tsx
    - packages/app/src/components/layout/SaasHeader.test.tsx
    - packages/app/src/components/layout/PageStates.tsx
    - packages/app/src/pages/DashboardPage.tsx
    - packages/app/src/pages/DashboardPage.test.tsx
    - packages/app/src/api/client.ts
    - packages/app/src/test/pageIsolation.test.tsx
    - packages/tokens/components.css
    - packages/app/src/components/lite/LiteTimelineGrid.test.tsx
  deleted:
    - packages/app/src/components/projects/ProjectFormModal.tsx
    - packages/app/src/components/projects/DeleteProjectModal.tsx
    - packages/app/src/components/projects/ProjectsDialog.tsx
    - packages/app/src/components/projects/ProjectModals.test.tsx
    - packages/app/src/hooks/useProjectMutations.ts

key-decisions:
  - "While /auth/me is loading, useRole defaults to viewer, so the badge shows briefly and then swaps to Add deliverable for editors; the safe default was kept over hiding the slot"
  - "Header and empty-notice copy are literal 'deliverable' strings as the plan specifies; the entity_labels helper from the UI-SPEC is not part of this plan"
  - "The unused ProjectRow type was removed with the dialogs it existed for; the Project DTO and all read methods stay"
  - "The header's Add deliverable only sets a page flag (adding); DeliverablePanel's mode follows it, so 03-12 extends the same form"

patterns-established:
  - "Chrome components import button classes from layout/chromeClasses.ts; PageStates and SaasHeader no longer define their own"

requirements-completed: [EDIT-01, EDIT-08]

actuals:
  tokens: 15800
  tasks: 3
  commits: 3
plan_head_before: 93f47932f3b7ced286fd554cda1633f9568b433c
plan_head_after: e0d575ee1f5a2d82988595a755ec5598ea88e89c
commits: 3

coverage:
  - id: D1
    description: "Editors see Add deliverable in the header (disabled until a workspace is selected) and no badge; it opens the add-mode panel and the added deliverable posts one task.create change set and renders after the refetch"
    requirement: EDIT-01
    verification:
      - kind: unit
        ref: "packages/app/src/components/layout/SaasHeader.test.tsx#shows Add deliverable and no badge to an editor, and reports the click"
        status: pass
      - kind: integration
        ref: "packages/app/src/pages/DashboardPage.test.tsx#lets an editor add a deliverable from the header and shows the new row after the refetch"
        status: pass
    human_judgment: false
  - id: D2
    description: "Viewers see only the View only badge (title 'You can view this roadmap but not change it.', not a button) and no header actions"
    requirement: EDIT-08
    verification:
      - kind: unit
        ref: "packages/app/src/components/layout/SaasHeader.test.tsx#shows a viewer the View only badge with its title and no header actions"
        status: pass
      - kind: integration
        ref: "packages/app/src/pages/DashboardPage.test.tsx#gives a viewer the View only badge and no Add deliverable button"
        status: pass
    human_judgment: false
  - id: D3
    description: "Empty-workspace notices read per role (editors: Add deliverable / Import Lite config copy; viewers: short copy)"
    requirement: EDIT-01
    verification:
      - kind: integration
        ref: "packages/app/src/pages/DashboardPage.test.tsx#DashboardPage empty states"
        status: pass
    human_judgment: false
  - id: D4
    description: "The Phase 2 project modals, their hook and the single-project write methods are gone; postChangeSet is the only app write method"
    requirement: EDIT-01
    verification:
      - kind: other
        ref: "npm run typecheck/test/build -w @roadmapsnap/app plus ! grep -rnwE '(create|update|delete)Project|CreateProjectBody' packages/app/src"
        status: pass
    human_judgment: false
  - id: D5
    description: "Editor affordance CSS is scoped to .lite-area[data-editable=\"true\"] and cannot change the Lite area at rest; editable LiteTimelineGrid markup equals the editable-false and Lite markup after attribute normalization"
    requirement: EDIT-08
    verification:
      - kind: unit
        ref: "packages/app/src/components/lite/LiteTimelineGrid.test.tsx#with editable differs from the editable-false markup in attributes only"
        status: pass
      - kind: integration
        ref: "npm test (759 Lite tests) and node --test tests/ui/liteHtml.test.js"
        status: pass
    human_judgment: false
  - id: D6
    description: "The header wraps cleanly below 1280px and the pointer cursor, hover underline and focus ring look right in a real browser"
    requirement: EDIT-01
    human_judgment: true
    rationale: "jsdom has no layout or hover rendering; the visual result is for the phase UAT"

duration: 5 min
completed: 2026-11-29
status: complete
---

# Phase 3 Plan 11: Role-specific header chrome and retired interim modals Summary

**Editors add deliverables from a header Add deliverable button that opens the add-mode panel (one task.create change set), viewers get a plain View only badge, Phase 2's project modals and write client are deleted, and editor affordances in the Lite area are cursor/hover/focus CSS scoped to `data-editable`.**

## Performance

- **Duration:** about 5 min
- **Started:** 2026-11-29T16:01:00Z
- **Completed:** 2026-11-29T16:06:00Z
- **Tasks:** 3 (a tracer, then two auto tasks)
- **Files modified:** 15 (1 created, 9 modified, 5 deleted)

## Accomplishments

- SaasHeader shows Add deliverable (primary, disabled without a workspace) for editors and admins or ViewOnlyBadge for viewers; Manage projects, Add project, the projects prop and both interim dialogs are gone; the header wraps with `flex-wrap` and `min-h-12`.
- DashboardPage wires the header button to DeliverablePanel in add mode and renders the UI-SPEC empty notices per role; the integration test posts a change set whose only op is a `task.create` with the typed name and `expected: {}`, then sees the new row after the refetch.
- Five interim files deleted and `createProject`, `updateProject`, `deleteProject`, `CreateProjectBody` and `ProjectRow` removed from the API client; the grep gate is clean and the full app suite, typecheck and build pass.
- `components.css` gets the "Edit affordances: SaaS only, inert in Lite" section (cursor, hover underline, focus ring on `.source-name-text`; pointer on `.gantt-bar`), and golden tests prove editable markup equals the plain markup across 12 fixture and state combinations.

## Task Commits

1. **Task 1: Tracer: header Add deliverable, View only badge, empty notices** - `4221148` (feat)
2. **Task 2: Retire the Phase 2 interim project modals and their write client** - `cb0fe95` (refactor)
3. **Task 3: Lite-area edit affordances stay attribute- and CSS-only** - `e0d575e` (feat)

**Plan metadata:** committed with this SUMMARY (docs).

Tracer feedback gate: the tracer `<verify>` is automated-only, so it was re-run after the commit and passed; logged "Tracer verified end-to-end, expanding".

## Files Created/Modified

- `packages/app/src/components/edit/ViewOnlyBadge.tsx` - the viewer badge chip
- `packages/app/src/components/layout/SaasHeader.tsx` - role-specific actions, `onAddDeliverable` prop, chromeClasses
- `packages/app/src/components/layout/PageStates.tsx` - uses `primaryButton` from chromeClasses
- `packages/app/src/pages/DashboardPage.tsx` - add-mode wiring and empty notices
- `packages/app/src/api/client.ts` - write methods and body type removed
- `packages/tokens/components.css` - editor affordance section
- Tests: `SaasHeader.test.tsx` (rewritten), `DashboardPage.test.tsx`, `LiteTimelineGrid.test.tsx`, `pageIsolation.test.tsx`

## Decisions Made

See `key-decisions` in the frontmatter. The main ones: the viewer badge is the loading default because `useRole` defaults to viewer; the copy stays literal rather than reading `entity_labels`; `ProjectRow` was removed along with the dialogs.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] pageIsolation test waited on the removed Manage projects button**
- **Found during:** Task 2 (full app suite)
- **Issue:** `src/test/pageIsolation.test.tsx` used `findByRole('button', { name: 'Manage projects' })` as its "header rendered" signal, so it failed once Task 1 removed the button.
- **Fix:** Wait on the always-present `Account menu` button instead.
- **Files modified:** `packages/app/src/test/pageIsolation.test.tsx` (not in the plan's files_modified)
- **Verification:** full app suite passes (206, then 218 tests)
- **Committed in:** `cb0fe95`

**2. [Rule 3 - Blocking] Removed the now-unused ProjectRow type**
- **Found during:** Task 2
- **Issue:** `ProjectRow` existed only for the deleted dialogs; leaving it would keep a misleading "what the project dialogs read" export.
- **Fix:** Deleted it with the other dialog-only types; `Project` and all read methods are untouched.
- **Files modified:** `packages/app/src/api/client.ts`
- **Committed in:** `cb0fe95`

---

**Total deviations:** 2 auto-fixed (2 Rule 3)
**Impact on plan:** Both were direct consequences of removing the dialogs; no scope creep.

## Issues Encountered

None. A stale comment in `packages/app/src/hooks/useTheme.test.tsx` (line 174) still mentions "Add project"; it is a code comment, not behavior, and was left alone as out of scope.

## User Setup Required

None - no external service configuration required.

## Known Stubs

None.

## Threat Flags

None. T-03-35 is mitigated (actions render only for `can('editor')`; the viewer test asserts only the account menu button remains) and T-03-36 is mitigated (interim write path deleted, grep gate clean).

## Next Phase Readiness

- 03-12 can add the remaining add-mode fields to the same panel; the header test asserts only op kind, name and expected, so the added fields will not break it.
- 03-13 can add Import Lite config, All deliverables and Add group beside Add deliverable in the same header.
- Visual check of header wrapping and the hover/focus affordances is left to the phase UAT (coverage D6).

---
*Phase: 03-change-engine-manual-editing-lite-import*
*Completed: 2026-11-29*

## Self-Check: PASSED

- Created file present: `packages/app/src/components/edit/ViewOnlyBadge.tsx`
- Deleted files absent: all five in files_deleted
- Commits present on HEAD: 4221148, cb0fe95, e0d575e
- Acceptance criteria re-run: header has no `../projects/` import; grep gate for removed write methods clean; plan verification (typecheck, app suite 218 tests, app build, `npm test` 759 pass, `liteHtml` 18 pass) green
