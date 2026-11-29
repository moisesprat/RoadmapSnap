---
phase: 03-change-engine-manual-editing-lite-import
plan: 05
subsystem: core
tags: [change-engine, dependencies, cycles, groups, adapter, core]

requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: "applyOps reducer, ops vocabulary, edit model and versions (03-01)"
provides:
  - "cycles.js: buildMilestoneGraph, findLoop, findFirstLoop, formatCycleMessage (milestone-level loop detection, one shared message)"
  - "applyOps: dependency.add / dependency.remove with SELF_DEPENDENCY, DUPLICATE_DEPENDENCY, UNKNOWN_MILESTONE and CYCLE (error, or warning with rejectCycles false)"
  - "applyOps: group.create / rename / move / delete with contiguous positions, member nulling and by-name non-filterable upkeep"
  - "apiToRoadmap: GROUP_ORDER from payload.groups by position, NON_FILTERABLE_GROUPS from settings.non_filterable_groups"
affects: [03-06, 03-07, 03-09, 03-10, editing UI, import, Phase 5 AI ops]

actuals:
  tokens: 16600
  tasks: 2
  commits: 3
plan_head_before: c29f1de566882baa2d8f7fb92e42d943288970fa
plan_head_after: a5e0d5aeb4a922dca438e23e875eece89e801d95
commits: 3

tech-stack:
  added: []
  patterns:
    - "Loop detection runs once after all ops, adding the set's new edges to the graph one at a time so the reported edge is the one that closes the loop"
    - "Undo ops that name a deleted entity are re-pointed at its restore ref, and a restore that a later-listed group.create must precede is hoisted"
    - "Positions and non-filterable names are maintained by the reducer; position-only rewrites are resolved rows but never version bumps"

key-files:
  created:
    - packages/core/src/cycles.js
    - packages/core/tests/cycles.test.js
  modified:
    - packages/core/src/applyOps.js
    - packages/core/src/adapter.js
    - packages/core/src/index.js
    - packages/core/tests/applyOps.test.js
    - packages/core/tests/inverse.test.js
    - packages/core/tests/adapter.test.js
    - packages/core/tests/purity.test.js
    - packages/core/tests/helpers/editFixtures.js

key-decisions:
  - "Loops are checked against edges the set added that are still present at the end and were not in the starting model (D-24), so remove-then-re-add and add-then-remove are never checked"
  - "findFirstLoop is an extra export so applyOps can report the closing op index; findLoop wraps it and returns only the loop"
  - "group.delete's undo recreates the group under its starting-state name at its position at delete time; earlier undo ops that rename or move it are dropped"
  - "The order of settings.non_filterable_groups carries no meaning: rename replaces in place, delete removes, an undo of a delete appends"
  - "resolved.groups rows are { id, name, position }; update lists every surviving group whose name or position differs from the starting model"

patterns-established:
  - "Deliverable and group refs share one ref namespace (DUPLICATE_REF across kinds)"
  - "Group names follow the D-16 rules with their own messages (Enter a group name. / A group named \"X\" already exists.)"

requirements-completed: [EDIT-02, EDIT-04, EDIT-06]

duration: 9 min
completed: 2026-11-29
status: complete

coverage:
  - id: D1
    description: "A dependency that closes a loop at milestone granularity is refused with CYCLE, the loop as [{ name, key }] and the message 'Would create a loop: A (M3) → B (M1) → A'; explicit keys that avoid a loop stay valid; existing loops never block unrelated edits; rejectCycles false gives a warning"
    requirement: EDIT-04
    verification:
      - kind: unit
        ref: "packages/core/tests/cycles.test.js"
        status: pass
    human_judgment: false
  - id: D2
    description: "dependency.add stores keys as given (null for Lite defaults), refuses SELF_DEPENDENCY and DUPLICATE_DEPENDENCY (NULL equals NULL), and dependency.remove of a missing edge is NOT_FOUND; only the blocked task is version-checked and bumped"
    requirement: EDIT-04
    verification:
      - kind: unit
        ref: "packages/core/tests/applyOps.test.js#dependency.add"
        status: pass
    human_judgment: false
  - id: D3
    description: "group.create / rename / move / delete keep positions contiguous, bump only directly targeted groups, null the members of a deleted group (bumping their versions) and maintain settings.non_filterable_groups by name"
    requirement: EDIT-02
    verification:
      - kind: unit
        ref: "packages/core/tests/applyOps.test.js#group"
        status: pass
    human_judgment: false
  - id: D4
    description: "All ten op kinds round-trip through their inverse, including group.delete with members and flags and task.delete with inbound and outbound edges"
    requirement: EDIT-06
    verification:
      - kind: unit
        ref: "packages/core/tests/inverse.test.js"
        status: pass
    human_judgment: false
  - id: D5
    description: "apiToRoadmap emits GROUP_ORDER from payload.groups by position (legacy settings.group_order only without groups) and NON_FILTERABLE_GROUPS from settings.non_filterable_groups; an empty group adds no timeline section; Phase 2 parity helpers unchanged"
    requirement: EDIT-02
    verification:
      - kind: unit
        ref: "packages/core/tests/adapter.test.js#apiToRoadmap"
        status: pass
    human_judgment: false
---

# Phase 3 Plan 05: Dependency and Group Ops Summary

**The op reducer now covers all ten v1 ops: dependencies with milestone-level loop detection (one shared message), group create/rename/move/delete with membership and non-filterable upkeep, round-tripping inverses, and an adapter that reads group order and non-filterable groups from their stored D-18 homes.**

## Performance

- **Duration:** 9 min
- **Started:** 2026-11-29T15:26:47Z
- **Completed:** 2026-11-29T15:35:00Z
- **Tasks:** 2
- **Files modified:** 10 (2 created)

## Accomplishments

- `cycles.js` builds a graph of (deliverable, milestone key) nodes with chain edges between consecutive workflow milestones and one edge per dependency (blocker's from key or last milestone to the blocked task's to key or first milestone). `A.M1 -> B.M1` plus `B.M2 -> A.M2` is valid; two default dependencies A on B and B on A are a loop.
- `applyOps` checks only the edges the set added, one at a time in op order, so the error's `opIndex` is the closing edge. With `rejectCycles` false the same fields come back as a `CYCLE` warning.
- Group ops keep positions 0..n-1, bump only the directly targeted group (shifted groups are position-only rows), set members to null on delete (members are touched, so their versions move), and keep `settings.non_filterable_groups` in step with create, rename and delete.
- Undo of `group.delete` recreates the group and re-joins every member; undo of `task.delete` restores inbound and outbound edges.
- `apiToRoadmap` takes `GROUP_ORDER` from `payload.groups` ordered by position and `NON_FILTERABLE_GROUPS` from settings; without `payload.groups` the legacy `settings.group_order` path is untouched.

## TDD Gate Compliance

Task 2 followed RED, GREEN with no refactor commit:

- RED `93d7d63` `test(03-05)`: 21 applyOps, 5 adapter and 11 inverse tests failed on their planned assertions (group ops answered "not supported yet", the adapter ignored `groups` and `non_filterable_groups`); the 91 existing applyOps tests ran and passed, so the failures were not load or syntax faults. Semantic assessment: the target tests executed and failed for the intended reason.
- GREEN `a5e0d5a` `feat(03-05)`: all of them pass.
- Task 1 was a tracer (`4b9795c`), implemented and tested together as the plan specifies; its `<verify>` was re-run end to end before Task 2 and passed.

## Task Commits

1. **Task 1: Tracer, dependency ops and milestone-level cycle refusal** - `4b9795c` (feat)
2. **Task 2 RED: failing tests for group ops, adapter groups and inverses** - `93d7d63` (test)
3. **Task 2 GREEN: group ops and adapter groups/non-filterable** - `a5e0d5a` (feat)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] task.delete undo restored edges the set itself had added**
- **Found during:** Task 1 (writing the dependency tests)
- **Issue:** `opTaskDelete` captured the deliverable's inbound and outbound edges from the current state, so a `dependency.add` earlier in the same set would have been re-added by the undo although the starting state never had it. Reachable only now that `dependency.add` exists.
- **Fix:** the captured edges are limited to edges present in the starting model (`isOriginalEdge`).
- **Files modified:** packages/core/src/applyOps.js
- **Verification:** inverse case "dependency.add then task.delete of the same deliverable" and the applyOps test "task.delete after dependency.add in one set restores only the edges the deliverable started with"
- **Commit:** 4b9795c

**2. [Rule 2 - Missing critical] Undo ordering and re-pointing when a group is deleted inside a larger set**
- **Found during:** Task 2
- **Issue:** the plan's inverse rules cover a lone `group.delete`. In a set where a group is renamed, moved or deleted around other ops, the undo named the old group id (gone after the undo's recreate), or listed a deliverable restore before the group it needs.
- **Fix:** undo ops that rename or move a deleted group are dropped (the recreate uses the starting-state name), `task.create`/`task.update` group fields naming a deleted group are re-pointed at its restore ref, and a `group.create` restore is hoisted ahead of the `task.create` that needs it. Covered by four extra inverse cases.
- **Files modified:** packages/core/src/applyOps.js, packages/core/tests/inverse.test.js
- **Commit:** a5e0d5a

**3. [Rule 3 - Blocking] Test helper normalized the settings list order**
- **Found during:** Task 2
- **Issue:** `normalized()` compared `settings` with deepEqual, so an undo of a group.create flagged non-filterable (empty list vs absent key) or a delete of one of several flagged groups (list order) would have reported a false difference.
- **Fix:** `normalized()` sorts `non_filterable_groups` and treats empty like absent (the list has no meaningful order). Added `payloadWithGroups()` fixture.
- **Files modified:** packages/core/tests/helpers/editFixtures.js
- **Commit:** 93d7d63

**Total deviations:** 3 auto-fixed (1 bug, 1 missing critical, 1 blocking). **Impact:** none on the plan's contract; all three are additive hardening inside the files the plan lists.

## Issues Encountered

None.

## Known Limits

- An undo of a `dependency.remove` or of a `task.delete` re-adds edges through `dependency.add`, which appends them at the end of the blocked task's list, so the dependency order shown in tooltips can differ from before. The op vocabulary has no position field.
- Undoing a delete into a model that already holds an unrelated loop through the restored edges is refused with `CYCLE` unless the caller passes `rejectCycles: false`.
- The `group.*` ops take UUIDs only (`group.create` is the only one with a ref), so a group created in a set cannot be renamed, moved or deleted in the same set from a client.

## Next Phase Readiness

Ready for 03-06 onward. The API writer (03-07) can apply `resolved.groups` rows `{ id, name, position }`, `resolved.settings.nonFilterableGroups` and `resolved.dependencies`; the GET snapshot should always emit `groups` so the legacy `settings.group_order` branch in `apiToRoadmap` can be removed.

## Self-Check: PASSED

- packages/core/src/cycles.js and packages/core/tests/cycles.test.js exist
- Commits 4b9795c, 93d7d63, a5e0d5a are ancestors of HEAD
- `node --test` on cycles, applyOps, inverse, adapter and purity: 187 pass, 0 fail; `npm test` 727 pass; `npm run typecheck -w @roadmapsnap/core`, `npm run validate`, `npm run build`, app typecheck and app tests green
