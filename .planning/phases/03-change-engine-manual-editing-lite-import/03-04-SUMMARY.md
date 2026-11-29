---
phase: 03-change-engine-manual-editing-lite-import
plan: 04
subsystem: core
tags: [timeline, drag, milestones, chrome-copy, core]

requires:
  - phase: 02-shared-core-lite-identical-view
    provides: "packages/core timeline math (calculatePosition, generateMonths), buildMilestoneMarkers, DEFAULT_ENTITY_LABELS"
provides:
  - "positionToDate(pct, months): inverse of calculatePosition for milestone drag (D-06)"
  - "milestone markers carry key and title (additive)"
  - "entityNouns(workspace): chrome nouns from entity_labels with Deliverable/Deliverables defaults"
affects: [03-09, 03-17, editing UI, chrome copy]

actuals:
  tokens: 4500
  tasks: 2
  commits: 2
plan_head_before: 52ee2cd99d84f48fe901ed1166b2dbfc3a00acf2
plan_head_after: ae0289816da2e9ca157624c5ed08bd1f908df092
commits: 2

tech-stack:
  added: []
  patterns:
    - "Inverse timeline math rounds to whole days so DST fractions in calculatePosition do not move the day"
    - "Tests that must hold in several time zones switch process.env.TZ inside the test and restore it"

key-files:
  created: []
  modified:
    - packages/core/src/timeline.js
    - packages/core/src/viewModel.js
    - packages/core/src/timelineModel.js
    - packages/core/src/defaults.js
    - packages/core/tests/timeline.test.js
    - packages/core/tests/viewModel.test.js
    - packages/core/tests/timelineModel.test.js
    - packages/core/tests/models.test.js
    - tests/core/characterization.test.js

key-decisions:
  - "positionToDate rounds pct/100*totalDays to a whole day and clamps to 0..totalDays-1; it never looks at neighboring milestones (D-07)"
  - "The round trip is tested under UTC and America/Los_Angeles inside the test (the file pins TZ to UTC at load, so an outer TZ= run alone would not exercise another zone)"
  - "The first-milestone marker title falls back to '' when the workflow has no definition for it, mirroring the 'GO' short fallback"
  - "entityNouns treats empty, blank and non-string labels as missing and falls back to the core defaults"

patterns-established:
  - "Chrome copy reads entity nouns through entityNouns(workspace), never entity_labels directly"

requirements-completed: [EDIT-05, EDIT-01]

duration: 5 min
completed: 2026-11-29
status: complete

coverage:
  - id: D1
    description: "positionToDate inverts calculatePosition for every day of 01/2025..12/2027 under UTC and America/Los_Angeles, clamps to the visible range and returns null for non-finite input or no months"
    requirement: EDIT-05
    verification:
      - kind: unit
        ref: "packages/core/tests/timeline.test.js#positionToDate"
        status: pass
    human_judgment: false
  - id: D2
    description: "Every marker from buildMilestoneMarkers carries key and title; Lite HTML snapshots are unchanged"
    requirement: EDIT-05
    verification:
      - kind: unit
        ref: "packages/core/tests/viewModel.test.js#every marker carries its workflow key and title"
        status: pass
      - kind: unit
        ref: "tests/ui/liteHtml.test.js"
        status: pass
    human_judgment: false
  - id: D3
    description: "entityNouns returns singular/plural and lowercase forms from entity_labels with Deliverable/Deliverables defaults"
    requirement: EDIT-01
    verification:
      - kind: unit
        ref: "packages/core/tests/models.test.js#entityNouns"
        status: pass
    human_judgment: false
---

# Phase 3 Plan 04: Timeline Drag and Chrome Copy Core Pieces Summary

**Core `positionToDate` (whole-day inverse of `calculatePosition`, DST-safe), milestone key/title on every timeline marker, and `entityNouns` for chrome copy, all additive with Lite HTML byte-identical.**

## Performance

- **Duration:** 5 min
- **Started:** 2026-11-29T15:19:00Z
- **Completed:** 2026-11-29T15:23:00Z
- **Tasks:** 2
- **Files modified:** 9

## Accomplishments

- `positionToDate(pct, months)` in `packages/core/src/timeline.js` converts a pointer percent on the track to the DD/MM/YYYY day Lite draws there. It snaps to a whole day, clamps to the first/last day of the visible range, and returns null for a non-finite percent or an empty month list (T-03-06).
- The round trip `positionToDate(calculatePosition(d, months), months) === d` holds for all 1095 days of 01/2025..12/2027 in both UTC and America/Los_Angeles; in Los Angeles `calculatePosition` yields fractional days (e.g. 77.958 for 78), which the rounding absorbs.
- `buildMilestoneMarkers` adds `key` and `title` to every marker (position, slotClass, short, date, hideLabel and the 2 percent collapse rule are unchanged); `timelineModel` row markers inherit them through its spread.
- `entityNouns(workspace)` in `packages/core/src/defaults.js` returns `{ singular, plural, singularLower, pluralLower }` with core defaults for a missing workspace, missing labels or empty labels.

## Task Commits

1. **Task 1: Tracer, a timeline percent converts back to the exact day Lite drew there** - `63e19ef` (feat)
2. **Task 2: Milestone markers carry key and title; entityNouns for chrome copy** - `ae02898` (feat)

**Plan metadata:** committed with this SUMMARY (docs: complete plan)

## Files Created/Modified

- `packages/core/src/timeline.js` - adds `positionToDate`, imports `formatDDMMYYYY`
- `packages/core/src/viewModel.js` - marker `key` and `title`
- `packages/core/src/timelineModel.js` - row marker typedef gains `key` and `title`
- `packages/core/src/defaults.js` - adds `entityNouns`
- `packages/core/tests/timeline.test.js` - round trip in two zones, zoom window, clamping, null cases
- `packages/core/tests/viewModel.test.js`, `tests/core/characterization.test.js` - marker deep-equals include `key` and `title`; new key/title test
- `packages/core/tests/timelineModel.test.js` - row marker key/title assertions
- `packages/core/tests/models.test.js` - `entityNouns` tests (custom, missing, empty, non-string, no mutation)

## Decisions Made

- Day-snapping with `Math.round` then a `0..totalDays-1` clamp, so pct 100 and above resolve to the last day rather than the day after.
- Per-test time zone switching (set and restore `process.env.TZ`) because `timeline.test.js` pins UTC at load; the plan's outer `TZ=America/Los_Angeles` run is still executed and passes.
- Start-marker `title` is `''` when the workflow lacks a definition for the first key.

## Deviations from Plan

None - plan executed exactly as written. (Two test-side corrections during Task 1: the expected day count of the 2025..2027 range is 1095, not 1096, and the BSD `sed -i` needed an empty suffix. Neither affected production code.)

**Total deviations:** 0
**Impact on plan:** None.

## Issues Encountered

None. `tests/fixtures/lite-html-snapshots.json` is unchanged (no diff); `npm test` passes 653 tests, `npm run typecheck -w @roadmapsnap/core`, `npm run typecheck -w @roadmapsnap/app` and `npm run validate` are green.

## Known Stubs

None.

## Threat Flags

None. T-03-06 is mitigated: non-finite input returns null and the result is clamped to the visible range.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Milestone drag (03-17) can map pointer percent to a day with `positionToDate` and identify the grabbed milestone via marker `key`/`title`; chrome strings (03-09 onward) can read entity nouns through `entityNouns`. Collapsed markers (closer than 2 percent) remain editable from the panel only, per UI-SPEC.

---
*Phase: 03-change-engine-manual-editing-lite-import*
*Completed: 2026-11-29*

## Self-Check: PASSED

- FOUND: packages/core/src/timeline.js, packages/core/src/viewModel.js, packages/core/src/defaults.js
- FOUND commits: 63e19ef, ae02898
