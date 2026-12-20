---
phase: 03-change-engine-manual-editing-lite-import
plan: 01
subsystem: core
tags: [change-set, ops, applyOps, optimistic-concurrency, undo, iso-dates, node-test]

# Dependency graph
requires:
  - phase: 02-shared-core-lite-identical-view
    provides: "packages/core flat modules, purity guard, apiToRoadmap adapter, markup.safeHttpUrl, workflow helpers"
provides:
  - "ops.js: OP_TYPES (ten frozen D-22 names), LIMITS, ERROR_CODES, WARNING_CODES, REF_PATTERN, UUID_PATTERN, OPS_JSON_SCHEMA, validateOps"
  - "editModel.js: emptyModel, payloadToModel, modelToPayload (EditPayload round trip, the GET /workspaces/:id/projects shape)"
  - "applyOps.js: pure reducer for task.create, task.update, task.delete and milestone.set with versions, warnings, D-25 range widening and inverse change sets"
  - "dates.js: isIsoDate (calendar-real, year 2000..2100) and liteToIso (strict DD/MM/YYYY, no rollover)"
affects: [03-05 dependency and group ops, 03-06 changeset endpoint, 03-08 Lite import, 03-12 deliverable panel, 03-17 drag, Phase 5 AI]

# Actuals (#2632): chars/4 over the files actually changed
actuals:
  tokens: 26600
  tasks: 2
  commits: 3
plan_head_before: 568b76cfcd9b8cc1908418406efeaec49bc59dcd
plan_head_after: 44d6a3e1443fa9628641db6fe2052d62e3cfa18e
commits: 3

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Table-driven op specs: validateOps and OPS_JSON_SCHEMA are both generated from one field table so they cannot drift"
    - "Per-op handlers return their own inverse ops; the set inverse is the reversed concatenation with expected taken from predicted post-versions"
    - "Refs are poisoned when their creating op fails, so one bad op does not cascade into UNKNOWN_REF noise"
    - "Plain-object maps are rebuilt with Object.fromEntries so keys like __proto__ stay ordinary own keys"

key-files:
  created:
    - packages/core/src/ops.js
    - packages/core/src/editModel.js
    - packages/core/src/applyOps.js
    - packages/core/tests/applyOps.test.js
    - packages/core/tests/inverse.test.js
    - packages/core/tests/helpers/editFixtures.js
  modified:
    - packages/core/src/dates.js
    - packages/core/src/index.js
    - packages/core/tests/dates.test.js
    - packages/core/tests/purity.test.js

key-decisions:
  - "validateOps returns an array of { code: 'INVALID_OP', opIndex, message } (empty means valid); body-level problems carry opIndex null"
  - "Ids are lowercase UUIDs only (UUID_PATTERN has no case-insensitive flag), so an uppercase id is INVALID_OP rather than a silent NOT_FOUND"
  - "The expected-version check runs before the reducer: a MISSING_VERSION or CONFLICT returns only the version errors, never semantic errors computed against stale data"
  - "A failed applyOps returns the untouched input model, empty resolved, null inverse and no warnings"
  - "touched lists existing entities that get +1; created entities (version 1) and deleted ones are excluded, so a writer's UPDATE ... version + 1 rowCount equals touched.length"
  - "Undo of a deliverable deleted in the same set restores it from its starting state and drops earlier edit undo ops for it; dependency.add undo ops naming a later-deleted deliverable are re-pointed at its restore ref"

patterns-established:
  - "Core change-engine tests share fixtures from tests/helpers/ (not matched by tests/*.test.js)"
  - "Undo tests normalize ids, versions, displayOrder and null-vs-absent milestones before comparing"

requirements-completed: [EDIT-01, EDIT-03, EDIT-06, EDIT-07]

coverage:
  - id: D1
    description: "The ten-op change-set vocabulary, limits, error and warning codes, strict validateOps and OPS_JSON_SCHEMA live in one core module (D-22)"
    requirement: EDIT-06
    verification:
      - kind: unit
        ref: "packages/core/tests/applyOps.test.js#validateOps accepts one valid example of every op"
        status: pass
      - kind: unit
        ref: "packages/core/tests/applyOps.test.js#validateOps: unknown op name, extra field and wrong types are INVALID_OP with the op index"
        status: pass
    human_judgment: false
  - id: D2
    description: "Optimistic concurrency: a stale expected version fails the whole set with one CONFLICT listing every entity, a missing one is MISSING_VERSION, nothing is resolved (D-10)"
    requirement: EDIT-07
    verification:
      - kind: unit
        ref: "packages/core/tests/applyOps.test.js#CONFLICT: a stale expected version fails the whole set and resolves nothing"
        status: pass
      - kind: unit
        ref: "packages/core/tests/applyOps.test.js#MISSING_VERSION: a directly targeted entity absent from expected fails the set"
        status: pass
    human_judgment: false
  - id: D3
    description: "Milestone dates edit through the reducer: ISO and calendar validation, null clears, MILESTONE_ORDER warning (never an error), D-25 range widening"
    requirement: EDIT-03
    verification:
      - kind: unit
        ref: "packages/core/tests/applyOps.test.js#tracer: milestone.set moves one date through payload, applyOps, payload and apiToRoadmap"
        status: pass
      - kind: unit
        ref: "packages/core/tests/applyOps.test.js#D-25: a date before the explicit range widens start_month, a date after widens end_month"
        status: pass
    human_judgment: false
  - id: D4
    description: "Deliverables can be created, edited and deleted with D-15 group, D-16 name and link/tag rules, versions starting at 1 and cascade touching"
    requirement: EDIT-01
    verification:
      - kind: unit
        ref: "packages/core/tests/applyOps.test.js#task.create: trims the name, starts at version 1, appends display order and maps the ref to the injected id"
        status: pass
      - kind: unit
        ref: "packages/core/tests/applyOps.test.js#task.delete: a project with milestones, one inbound and one outbound edge cascades, touches the blocked task and builds the D-13 inverse"
        status: pass
    human_judgment: false
  - id: D5
    description: "Apply then inverse restores the model modulo ids, versions and displayOrder for create, update, edge-free delete and milestone.set (D-12)"
    requirement: EDIT-07
    verification:
      - kind: unit
        ref: "packages/core/tests/inverse.test.js#inverse: apply then inverse restores the model"
        status: pass
    human_judgment: false

# Metrics
duration: 9min
completed: 2026-11-29
status: complete
---

# Phase 3 Plan 01: Change-set contract and reducer for deliverables and milestone dates Summary

**Pure `applyOps` reducer in `packages/core` with the frozen D-22 op vocabulary: strict `validateOps`, id-keyed edit model with payload round trip, whole-set `{ ops, expected }` version checks, MILESTONE_ORDER warnings, explicit-range widening and exact inverse change sets for task.create/update/delete and milestone.set.**

## Performance

- **Duration:** 9 min
- **Started:** 2026-11-29T15:03:58Z
- **Completed:** 2026-11-29T15:12:23Z (code); SUMMARY committed after
- **Tasks:** 2 (one tracer, one TDD)
- **Files modified:** 10 (6 created, 4 modified)

## Accomplishments

- Fixed the v1 change-set contract in one module (`ops.js`): ten op names, limits (name 200, tag 60, 50 tags, link 2048, 500 ops, years 2000..2100), sixteen error codes, three warning codes, and an `OPS_JSON_SCHEMA` generated from the same field table `validateOps` uses.
- `payloadToModel` / `modelToPayload` convert between the `GET /workspaces/:id/projects` shape and an id-keyed `EditModel`; the round trip deep-equals a well-formed payload, with groups ordered by position, projects by display order then name, milestone keys in workflow order and `group_name` derived.
- Tracer proven end to end: one `milestone.set` goes payload -> model -> `applyOps` -> payload -> `apiToRoadmap` and shows as the new DD/MM/YYYY date in the Lite config, with exactly one upsert row and version + 1.
- `applyOps` handles `task.create` (trimmed exact-unique names counted in code points, http(s)-only links, tags, group id/ref/null, refs mapped to injected ids, display order max + 1), `task.update` (full patch), `task.delete` (cascade, bumps the blocked tasks) and `milestone.set`, each returning its own inverse.
- D-13 delete inverse: one `task.create` (`restore_N`) with all fields and dated milestones, plus `dependency.add` for every inbound and outbound edge, with `expected` holding the blocked tasks' predicted post-versions.

## Task Commits

1. **Task 1: Tracer (milestone date through payload, applyOps and back into the Lite config)** - `9a9c7be` (feat)
2. **Task 2: Deliverable create, update and delete with undo (TDD)**
   - RED: `ef126f7` (test)
   - GREEN: `44d6a3e` (feat)

**Plan metadata:** committed with this SUMMARY (docs: complete plan)

## TDD Gate Compliance

- **RED:** 26 of 74 tests in `applyOps.test.js` failed (32 of 83 with `inverse.test.js`) before the implementation, on assertions for the planned behavior (`applyOps` returned ok false: "task.create is not supported yet"). `gsd check tdd-red-evidence` on the TAP report returned `RED_EVIDENCE_OK` / `target_test_failed` for the target test "task.create: trims the name, starts at version 1, appends display order and maps the ref to the injected id". Semantic assessment: the target executed and failed on `assert.equal(result.ok, true)`, the intended reason, not a syntax, load or fixture fault.
- **GREEN:** `44d6a3e`, 83 of 83 pass.
- **REFACTOR:** none needed.

## Files Created/Modified

- `packages/core/src/ops.js` - op vocabulary, limits, codes, `OPS_JSON_SCHEMA`, `validateOps`.
- `packages/core/src/editModel.js` - `emptyModel`, `payloadToModel`, `modelToPayload` and the EditPayload/EditModel typedefs.
- `packages/core/src/applyOps.js` - the reducer, version pre-check, warnings, widening and inverse construction.
- `packages/core/src/dates.js` - `isIsoDate`, `liteToIso` (imports `LIMITS` from ops.js).
- `packages/core/src/index.js`, `packages/core/tests/purity.test.js` - barrel and `EXPECTED_MODULES` gain `ops`, `editModel`, `applyOps`.
- `packages/core/tests/applyOps.test.js`, `inverse.test.js`, `dates.test.js` - tests (87 in the two change-engine files, 65 in dates).
- `packages/core/tests/helpers/editFixtures.js` - shared payloads, UUID helper, normalizer.

## Decisions Made

See `key-decisions` in the frontmatter. The two with the widest reach: the expected-version check runs before the reducer (clients see CONFLICT/MISSING_VERSION on their own, not misleading semantic errors against stale data), and `touched` excludes created and deleted entities so Pitfall 9's `UPDATE ... SET version = version + 1 WHERE id = ANY(touched)` can assert `rowCount === touched.length`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Shared test fixtures in a helpers file**
- **Found during:** Task 2 (inverse.test.js needs the same payloads as applyOps.test.js)
- **Issue:** Exporting fixtures from `applyOps.test.js` would make `node --test` run those tests twice when `inverse.test.js` imports it.
- **Fix:** Moved fixtures to `packages/core/tests/helpers/editFixtures.js`, outside the `tests/*.test.js` glob. The file is not in the plan's `files_modified`.
- **Files modified:** `packages/core/tests/helpers/editFixtures.js`
- **Commit:** `9a9c7be`, extended in `ef126f7`

**2. [Rule 2 - Missing critical functionality] Undo correctness when a deliverable is deleted after being edited in the same set**
- **Found during:** Task 2 (designing the D-13 inverse)
- **Issue:** The plain per-op inverse of `[task.update X, task.delete X]` would restore X from its edited state and then try to update an id that no longer exists; the same for a create-then-delete and for an edge captured at one delete that names a deliverable deleted later.
- **Fix:** The delete restore uses the deliverable's state from the start of the set, earlier `task.update`/`milestone.set` undo ops for it are dropped, created-then-deleted entities leave no undo ops, and `dependency.add` undo ops naming a later-deleted deliverable are re-pointed at its `restore_N` ref. Three extra tests cover these cases.
- **Files modified:** `packages/core/src/applyOps.js`, `packages/core/tests/applyOps.test.js`, `packages/core/tests/inverse.test.js`
- **Commit:** `44d6a3e`

**3. [Rule 3 - Blocking] Typedef name collision in the barrel**
- **Found during:** Task 1 (`tsc` on the new `export *` lines)
- **Issue:** Re-declaring `EditModel`, `ModelProject` etc. as typedef aliases in applyOps.js made `index.js` export the same type names twice (TS2308).
- **Fix:** Renamed the local aliases to `ApplyModel`, `ApplyProject`, `ApplyGroup`, `ApplyDependency`.
- **Commit:** `9a9c7be`

**Total deviations:** 3 auto-fixed (1 Rule 2, 2 Rule 3). **Impact:** none on the contract; the plan's interfaces and acceptance criteria are unchanged.

## Issues Encountered

- A BSD `sed -i -E` call left a stray `packages/core/src/applyOps.js-E` backup file during Task 1; it was removed before any commit touched it.

## Known Stubs

None in UI or data flow. By plan, `group.*`, `dependency.add` and `dependency.remove` pass `validateOps` but `applyOps` answers them with `INVALID_OP` "The op ... is not supported yet." until 03-05 adds them on the same reducer. The delete inverse already emits `dependency.add` ops (asserted as generated ops here); applying them is 03-05's job. `rejectCycles` is accepted in `opts` and unused until 03-05. (`.planning/WINDOWS.md` does not exist, so no ledger entry was written.)

## Threat Flags

None. The only new surface is pure functions that take untrusted op JSON; T-03-01 (mass assignment, type confusion) and T-03-02 (input size) are mitigated as planned: per-op field tables with additional fields rejected, no coercion, pattern-checked ids and refs, `LIMITS` caps, year range, and prototype-safe object handling (tested with `__proto__` keys and `constructor` refs).

## Verification

- `node --test packages/core/tests/applyOps.test.js packages/core/tests/inverse.test.js packages/core/tests/dates.test.js packages/core/tests/purity.test.js`: 158 pass, 0 fail.
- `npm test`: 641 pass, 0 fail (was 519 before this plan).
- `npm run typecheck -w @roadmapsnap/core`: clean.
- `npm run validate` and `npm run build`: pass (Lite unchanged).
- Acceptance criteria: OP_TYPES holds exactly the ten names and `validateOps({ ops: [] })` returns one INVALID_OP; the tracer changes only that milestone (1 upsert row, version + 1, new date visible through `apiToRoadmap`); a stale version gives ok false, one CONFLICT with `conflicts[0].kind === 'project'` and every resolved list empty; delete inverse of a project with one inbound and one outbound edge holds exactly one `task.create` and two `dependency.add` with the blocked task's predicted version in `expected`; `group: ''` is rejected by `validateOps` before the reducer runs.

## Next Phase Readiness

Ready for 03-05 (group and dependency ops, cycle detection) on the same reducer: the handler table, ref registry, `touchedGroups`, `rejectCycles` option and `restoreRefs` remapping are in place. 03-06 can call `payloadToModel` / `applyOps` / `modelToPayload` directly. Flagged assumption A-03-02 stands: undoing a delete appends the restored deliverable at the end of the display order and its restored outbound edges at the end of each blocked task's dependency list.

## Self-Check: PASSED

- Created files exist: ops.js, editModel.js, applyOps.js, applyOps.test.js, inverse.test.js, helpers/editFixtures.js.
- Commits `9a9c7be`, `ef126f7`, `44d6a3e` are ancestors of HEAD; `git rev-list --count` from the recorded base gives 3.
