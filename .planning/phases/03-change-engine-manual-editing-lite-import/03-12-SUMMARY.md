---
phase: 03-change-engine-manual-editing-lite-import
plan: 12
subsystem: ui
tags: [react, native-dialog, core-applyops, change-set, optimistic-concurrency, wcag-contrast, tokens, tdd]

requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: "DeliverablePanel shell, useChangeSet, ApiError.code and details (03-09); core applyOps, payloadToModel, entityNouns, ops limits (03-04, 03-05); POST /workspaces/:id/changesets (03-06)"
provides:
  - "DeliverablePanel: Details (Name, Group, Tags, External link, three checkboxes), Milestones (one date row per workflow milestone), add mode, validation, conflict/deleted/forbidden/failure banners, dirty-close bar, focusKey"
  - "deliverableDraft.ts: draft, change-set builder and the core applyOps dry run (errors by field, D-07 order warnings)"
  - "--color-danger-text token (tokens.css, tokens.js, Tailwind text-danger-text and border-danger-text)"
  - "tests/guards/danger-text.test.js: WCAG 4.5:1 contrast guard over the eight themes, run by npm test"
  - "chromeClasses: textButton, fieldTextarea; textDangerButton now uses danger-text"
affects: [03-13 delete and dependencies in the panel, 03-15 undo toast, 03-17 marker press passes focusKey, any plan that shows danger-colored text]

tech-stack:
  added: []
  patterns:
    - "The panel's dialog stays mounted; its form (PanelForm) mounts per open, so each open starts from the values loaded at that moment and the version a Save sends cannot drift with background refetches"
    - "Validation is the core applyOps dry run in the browser (same code the API runs); order warnings come from a second dry run over a scratch deliverable so unchanged rows warn too"
    - "Save-failure UI keys only on ApiError status and code; a 404 is 'deleted' only when its error list names this deliverable"
    - "danger-colored text and icons use text-danger-text; --color-danger stays a fill"

key-files:
  created:
    - packages/app/src/components/edit/deliverableDraft.ts
    - tests/guards/danger-text.test.js
  modified:
    - packages/app/src/components/edit/DeliverablePanel.tsx
    - packages/app/src/components/edit/DeliverablePanel.test.tsx
    - packages/app/src/components/layout/chromeClasses.ts
    - packages/tokens/tokens.css
    - packages/tokens/tokens.js

key-decisions:
  - "Pure draft, change-set and dry-run logic lives in deliverableDraft.ts, not inside the component, so the component stays a view and the rules stay core's"
  - "The panel snapshots the deliverable and payload when it opens (and again on Refresh); Save always sends that snapshot's version (T-03-25), never the latest refetched one"
  - "Tags is a textarea (UI-SPEC says input): the long-text backstop asks for a wrapped, readable field and a 40-tag list does not fit one line"
  - "Name's message waits for blur or submit (D-16) but Save is disabled from the first error; submitting programmatically (Enter is blocked by the disabled button) shows every message and focuses the first invalid control in panel order"
  - "A 404 shows the deleted banner only when the error list names this deliverable or is empty; a 404 about a group is a plain failure with the API message"
  - "The 403 invalidation of ['me'] lives in the panel's mutate onError, leaving useChangeSet untouched (plan scope)"
  - "Unmapped copy added: 'Could not refresh. Try again.' under the conflict banner when the Refresh fetch itself fails, so a failed refresh is never silent"

patterns-established:
  - "Dialog content mounted per open, with the dialog's open effect calling a focus callback the form registers"
  - "Guard tests that read real stylesheets, apply them in import order, resolve var() and measure"

requirements-completed: [EDIT-01, EDIT-03, EDIT-07, EDIT-08]

actuals:
  tokens: 18300
  tasks: 3
  commits: 5
plan_head_before: c4c11c3eb0c42f9e7b662824b527f646bd3fc473
plan_head_after: 0f4eb9b0dee00d4644d5db73f520e5fa02bac7eb
commits: 5

coverage:
  - id: D1
    description: "Milestones section: one native date row per workflow milestone in order, labelled '{title} ({key})', min 2000-01-01 and max 2100-12-31, Clear date only when set, hint line; Save sends milestone.set ops (null when cleared) with the loaded version"
    requirement: EDIT-03
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/DeliverablePanel.test.tsx#DeliverablePanel milestones (EDIT-03, D-07)"
        status: pass
    human_judgment: false
  - id: D2
    description: "An out-of-order date warns (role=status, never blocks, compares only with the previous dated milestone); a year outside 2000..2100 shows the blocking message and disables Save with the error id on aria-describedby"
    requirement: EDIT-03
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/DeliverablePanel.test.tsx#DeliverablePanel milestones (EDIT-03, D-07) warns, without blocking Save, when a date is earlier than the previous milestone, and posts only milestone.set"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/edit/DeliverablePanel.test.tsx#DeliverablePanel milestones (EDIT-03, D-07) blocks Save on a year outside 2000..2100 and points the button at the error text"
        status: pass
    human_judgment: false
  - id: D3
    description: "Details form and add mode: prefill, Group with No group first (null), tags split and trimmed, link, flags; edit sends only changed fields in one task.update patch; add sends one task.create with milestone dates and expected {}; titles use the workspace entity noun"
    requirement: EDIT-01
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/DeliverablePanel.test.tsx#DeliverablePanel details form (EDIT-01, D-15, D-16)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Validation identical to the API's through the core dry run: empty, duplicate and too-long names, javascript: link; Save disabled, aria-describedby set, first invalid control focused on submit; pending labels disable every footer button"
    requirement: EDIT-01
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/DeliverablePanel.test.tsx#DeliverablePanel validation (D-16)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Dirty close: Escape, backdrop and close icon close a pristine panel at once; a dirty draft shows the unsaved-changes bar with Keep editing focused; footer Discard changes closes without asking"
    requirement: EDIT-01
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/DeliverablePanel.test.tsx#DeliverablePanel dirty close"
        status: pass
    human_judgment: false
  - id: D6
    description: "Conflict (409 CONFLICT) keeps the edits and blocks Save until Refresh, which replaces the draft and carries the new version; deleted banner (404 naming the deliverable, or gone after Refresh); forbidden banner invalidates ['me']; any other failure shows the failure line and the API message"
    requirement: EDIT-07
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/DeliverablePanel.test.tsx#DeliverablePanel conflict, deleted and forbidden banners (D-11, T-03-25)"
        status: pass
    human_judgment: false
  - id: D7
    description: "--color-danger-text in tokens.css and tokens.js; every danger-colored text, icon and the banner border use it; contrast of at least 4.5:1 against bg-white and bg-secondary in all eight themes, and the guard fails when the dark override is removed"
    requirement: EDIT-08
    verification:
      - kind: unit
        ref: "tests/guards/danger-text.test.js"
        status: pass
      - kind: unit
        ref: "packages/app/src/components/edit/DeliverablePanel.test.tsx#colors every error message with the danger-text token, never the danger fill color"
        status: pass
    human_judgment: false
  - id: D8
    description: "A 200-character name and a 40-tag list cause no horizontal scroll and the fields wrap readably"
    requirement: EDIT-01
    verification:
      - kind: unit
        ref: "packages/app/src/components/edit/DeliverablePanel.test.tsx#takes a 200-character name and 40 tags with no error and no horizontal overflow"
        status: pass
    human_judgment: true
    rationale: "Backstop truth. jsdom has no layout engine, so scrollWidth equals clientWidth trivially; the test proves the structure (textarea for tags, min-w-0 and break-words on the scrolling body) and a person must confirm the wrapping in a real browser during the phase UAT."

duration: 7 min
completed: 2026-11-29
status: complete
---

# Phase 3 Plan 12: Deliverable panel fields, validation and banners Summary

**An editor can now add or edit every deliverable field and each milestone date in the side panel, with validation taken from the same core applyOps the API runs, conflict, deleted and forbidden banners that keep their edits, and a danger-text token whose contrast is guarded in all eight themes.**

## Performance

- **Duration:** 7 min
- **Started:** 2026-11-29T16:11:09Z
- **Completed:** 2026-11-29T16:18:28Z
- **Tasks:** 3 (a tracer, then two TDD tasks)
- **Files modified:** 7 (2 created, 5 modified)

## Accomplishments

- **Milestones (EDIT-03):** one native date row per workflow milestone in workflow order, with `Clear date`, the 2000 to 2100 bounds and Lite's permissive ordering. The out-of-order warning is core's own: a scratch deliverable gets every valid dated milestone in workflow order, so a row is compared with the previous row that has a date whether or not that row changed.
- **Details and add mode (EDIT-01):** Name, Group (`No group` first, stored as null), Tags, External link, At risk, Descoped, Show in timeline. Edit sends one `task.update` with only the changed fields plus a `milestone.set` per changed date; add sends one `task.create` with only non-default fields and the dates, `expected: {}`.
- **Validation (D-16):** every message comes from the browser dry run of core `applyOps` (EMPTY_NAME, DUPLICATE_NAME, NAME_TOO_LONG, INVALID_LINK, INVALID_TAG, INVALID_DATE). Save is disabled while any error exists, the showing error's id is on the button's `aria-describedby`, and a submit with an error shows every message and focuses the first invalid control.
- **Dirty close:** a pristine panel closes at once on Escape, the backdrop and the close icon; a dirty one shows `You have unsaved changes.` in place of the footer with `Keep editing` focused.
- **Banners (D-11, EDIT-07, EDIT-08):** 409 CONFLICT keeps the edits and blocks Save until Refresh, which refetches and replaces the draft with the server version (so the next Save carries the new version); 404 naming the deliverable, or a refetch without it, shows the deleted banner with `Close panel`; 403 shows the forbidden banner and invalidates `['me']`; anything else shows the failure line with the API message in 12px text-light.
- **Danger text:** `--color-danger-text` (`:root` follows each theme's `--color-danger`, dark `#f87171`) in `tokens.css` and `tokens.js`, exposed as `text-danger-text` and `border-danger-text`. `tests/guards/danger-text.test.js` reads both stylesheets in import order, resolves `var()`, and asserts 4.5:1 on `--color-bg-white` and `--color-bg-secondary` for all eight themes (measured dark fill alone: 3.27:1; with the override: passes). Removing the dark override fails the guard, checked once.

## Task Commits

1. **Task 1: Tracer, milestone date, order warning, save** - `20d3c0e` (feat)
2. **Task 2 RED: failing tests for the details form, validation and dirty bar** - `077442b` (test)
3. **Task 2 GREEN: details form, add mode, validation, dirty-close bar** - `4b46d52` (feat)
4. **Task 3 RED: failing tests for the banners and the contrast guard** - `a7a0ae1` (test)
5. **Task 3 GREEN: banners and the danger-text token** - `0f4eb9b` (feat)

No refactor commits (nothing to clean up).

## TDD Notes

- **Tracer gate:** the tracer's `<verify>` (typecheck and the panel tests) re-ran green end to end before expansion; `HUMAN_VERIFY_MODE` is end-of-phase and the verify is automated only, so no checkpoint.
- **Task 2 RED:** 15 of 34 cases failed on the missing details form, validation messages and unsaved-changes bar. `gsd-tools check tdd-red-evidence` returned `RED_EVIDENCE_OK` for the target `renders the Group, Tags and External link controls and the three checkboxes` (run alone with `-t`, `NO_COLOR=1`, tap-flat). Semantic assessment: the target executed and failed on its planned assertion (all six controls missing); no import, syntax or fixture fault.
- **Task 3 RED:** the guard failed 9 of 11 cases because `--color-danger-text` was undefined (`RED_EVIDENCE_OK` for the dark-theme target, node TAP), and 8 panel cases failed on the missing banners. Semantic assessment: the guard parsed both stylesheets and resolved every other token; the only missing name was the new one.
- **Why a purpose-built RED target:** Testing Library's "Unable to find ..." errors are multi-line and the TAP classifier rejects the whole report as malformed when one appears, so each RED record targets a test whose failure is a single-line `expect(...).toBe('')`. Those tests are real tests (they list missing controls), not scaffolding.
- **GREEN:** Task 2 ended at 35 passing panel tests, Task 3 at 43; app suite 254, Lite suite 770.

## Files Created/Modified

- `packages/app/src/components/edit/DeliverablePanel.tsx` - dialog shell plus `PanelForm`: details, milestones, banners, dirty bar, refresh
- `packages/app/src/components/edit/deliverableDraft.ts` - draft, `buildChangeSet`, `dryRun`, `groupErrors`, `orderWarnings`, `isDirty`
- `packages/app/src/components/edit/DeliverablePanel.test.tsx` - 43 cases across milestones, details, validation, dirty close, banners, long text and the banned-utility check
- `packages/app/src/components/layout/chromeClasses.ts` - `textButton`, `fieldTextarea`, `textDangerButton` on danger-text
- `packages/tokens/tokens.css`, `packages/tokens/tokens.js` - the token
- `tests/guards/danger-text.test.js` - the contrast guard

## Decisions Made

See `key-decisions`. The two to remember: the panel's version comes from the snapshot taken when it opened (or last refreshed), never from a later refetch, and validation is core's dry run rather than UI rules.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] A background refetch could have changed the version a Save sends**
- **Found during:** Task 1
- **Issue:** Reading the version from the live `project` prop would let a refetch (someone else's save) advance the version silently, so a stale draft would overwrite their change and T-03-25's guarantee would not hold.
- **Fix:** `PanelForm` snapshots the deliverable and payload at mount (once per open) and only Refresh replaces them. The model, the dry run and `expected` all read the snapshot.
- **Files modified:** `packages/app/src/components/edit/DeliverablePanel.tsx`
- **Commit:** `20d3c0e`

**2. [Rule 1 - Bug] A 404 about a group would have shown "deleted by someone else"**
- **Found during:** Task 3
- **Issue:** The API answers 404 NOT_FOUND for any missing entity, so a group removed while the panel was open would have been reported as this deliverable being deleted.
- **Fix:** The deleted banner shows only when the error list names this deliverable (or is empty); otherwise it is the plain failure with the API message. Tested both ways.
- **Files modified:** `packages/app/src/components/edit/DeliverablePanel.tsx`
- **Commit:** `0f4eb9b`

**3. [Rule 2 - Missing critical functionality] Failed Refresh was silent**
- **Found during:** Task 3
- **Issue:** If the refetch itself fails, the conflict banner would just sit there with a re-enabled Refresh and no explanation.
- **Fix:** A 12px `Could not refresh. Try again.` line under the conflict banner (the only copy not in the UI-SPEC table).
- **Commit:** `0f4eb9b`

### Plan and scope notes

**4. [Scope] New module `deliverableDraft.ts`** (not in `files_modified`): draft, change-set builder and dry-run helpers pulled out of the component so they are pure and the 600-line component stays a view. Commit `20d3c0e`, extended in `4b46d52`.

**5. [Scope] `chromeClasses.ts` changed** (not in `files_modified`): added `textButton` (Clear date) and `fieldTextarea` (Tags), and moved `textDangerButton` to `text-danger-text` since it is danger-colored text the token exists for. Commits `20d3c0e`, `4b46d52`, `0f4eb9b`.

**6. [UI-SPEC reading] Tags is a textarea**, not a single-line input: the long-text backstop requires a wrapped, readable field and 40 tags do not fit one line.

**7. [Plan sequencing] `useChangeSet` left unchanged**: the 403 invalidation of `['me']` is in the panel's `mutate` `onError`, as the plan assigns it. A later surface (drag, undo) that needs the same can lift it into the hook.

**Total deviations:** 3 auto-fixed (2 missing-critical, 1 bug), 4 scope or reading notes. **Impact:** none on behavior beyond hardening the stale-version and 404 cases.

## Issues Encountered

- The existing add-mode test saved the name `Billing`, which became a duplicate once the fixture payload held another deliverable of that name; it now saves `Reporting`.
- `node:fs` is not typed in the app, so the banned-utility test reads the sources through Vite's `?raw` import.

## Known Stubs

None. The panel intentionally has no Delete, Depends on or Blocks sections: those are later plans' scope (03-13 onward), not stubs.

## Deferred Issues

- `PageStates.tsx` (Phase 2) still colors its error titles with `text-danger`, which fails contrast as text on the dark theme. Logged in `deferred-items.md`; out of this plan's scope.
- The long-text and visual shell checks (D8 above and 03-09's D5) need a real browser; they belong to the phase UAT.

## Threat Flags

None. T-03-25 (stale draft overwriting a newer version) is mitigated as planned: every save carries the version loaded when the panel opened, a 409 CONFLICT keeps the edits and blocks Save until Refresh, and the tests cover conflict, refresh and the next save's version. T-03-SC: no packages were installed.

## Verification

- `npm run typecheck -w @roadmapsnap/app`: pass
- `npm test -w @roadmapsnap/app`: 15 files, 254 tests pass (43 in the panel file)
- `npm run build -w @roadmapsnap/app`: pass (built CSS carries `.text-danger-text`, `.border-danger-text` and the token for `:root` and dark)
- `node --test tests/guards/danger-text.test.js`: 11 pass; with the dark override removed it fails on the dark ratio (3.27:1), checked once and restored
- `npm test` (Lite): 770 pass, 0 fail
- `npm run typecheck -w @roadmapsnap/core`, `npm run validate`, `npm run build`: pass
- `grep -nE "text-(xs|sm|base|lg)|font-(medium|bold|normal|semibold)|px-(3|5)|py-(1\.5|3)"` over `DeliverablePanel.tsx` and `deliverableDraft.ts`: no matches

## Next Phase Readiness

03-13 can add `Delete deliverable`, `Depends on` and `Blocks` to the same panel (`PanelForm` already has the snapshot model, the dry run and the banner slot); 03-17 can pass `focusKey` from a marker press; the undo toast (03-15) can reuse the `['me']` invalidation pattern.

## Self-Check: PASSED

- Created and modified files exist on disk (`deliverableDraft.ts`, `danger-text.test.js`, the panel, its test, `chromeClasses.ts`, `tokens.css`, `tokens.js`).
- Commits `20d3c0e`, `077442b`, `4b46d52`, `a7a0ae1`, `0f4eb9b` are ancestors of HEAD; the evaluation-scope resolver lists them for plan 03-12.
- All task acceptance criteria re-run and passing; plan-level verification commands pass.
