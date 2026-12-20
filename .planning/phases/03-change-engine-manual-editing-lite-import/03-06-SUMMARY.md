---
phase: 03-change-engine-manual-editing-lite-import
plan: 06
subsystem: api
tags: [fastify, postgres, rls, change-set, optimistic-concurrency, audit, undo]

requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: "core applyOps/payloadToModel/OPS_JSON_SCHEMA (03-01, 03-05), V14 groups/versions/change_set_id audit and with-test-db.sh (03-02), @roadmapsnap/core dependency in the API (03-03)"
provides:
  - "services/changeEngine.js: loadSnapshot, applyChangeSet, writeResolved, bumpVersions on the caller's tenant client"
  - "POST /api/v1/workspaces/:workspaceId/changesets (editor+), the single roadmap write path"
  - "Wire contract: 200 { changeSetId, created, versions, inverse, warnings }; 404 NOT_FOUND; 409 CONFLICT with conflicts[]; 422 with code and errors[] (incl. DUPLICATE_NAME for 23505)"
  - "Cross-tenant matrix entry for the route and a snapshot that now compares versions, group ids and milestone dates"
affects: [03-07 GET snapshot via loadSnapshot, 03-10 V15 drops group_name, 03-13 Lite import, 03-12 deliverable panel, 03-17 drag, Phase 5 AI]

actuals:
  tokens: 11300
  tasks: 2
  commits: 2
plan_head_before: 9a8875f7240e58d1c7241fedc99b637c6780b47d
plan_head_after: 2112077d569daa6d6be72a53b3804a3c6fe2f2d8
commits: 2

tech-stack:
  added: []
  patterns:
    - "Workspace row SELECT ... FOR UPDATE serializes change sets; the second writer loads bumped versions and fails its check"
    - "Every engine write goes through runExpecting, which throws when the affected row count differs, so the tenant transaction rolls back"
    - "Engine errors are { status, body } values; the route only replies, and context.js rolls back every status >= 400"

key-files:
  created:
    - packages/api/src/services/changeEngine.js
    - packages/api/src/routes/changesets.js
    - packages/api/tests/changesets.test.js
  modified:
    - packages/api/src/plugins/auth.js
    - packages/api/tests/tenant-isolation.test.js

key-decisions:
  - "Write order is deletes first (edges, projects, groups), then group update and insert, project update and insert, milestones, edges, settings, so a name freed by a delete in the same set can be reused"
  - "Edge inserts use GREATEST(reducer position, stored max + 1) so a new edge never ties with a stored one when stored positions have gaps"
  - "The legacy projects.group_name column is not written by the engine; V15 (03-10) drops it and 03-07 switches the GET to loadSnapshot, which reads group_id"
  - "409 bodies carry the CONFLICT error's code and a top-level conflicts[]; 404 picks the NOT_FOUND error as primary; other 4xx keep errors[0]"
  - "bumpVersions takes an optional fourth argument (deleted ids) so a touched-then-deleted entity is never bumped"

patterns-established:
  - "Service functions take the request's tenant client first and never import db/client.js"
  - "Route body schema stays coarse (object, ops array maxItems 500); strictness is core validateOps"

requirements-completed: [EDIT-01, EDIT-03, EDIT-06, EDIT-07, EDIT-08]

coverage:
  - id: D1
    description: "An editor's change set is applied atomically through one endpoint: rows written, each touched project version raised once, audit rows carry the response changeSetId"
    requirement: EDIT-01
    verification:
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#editor milestone.set: 200, date saved, version 2, audit rows carry the change set id"
        status: pass
    human_judgment: false
  - id: D2
    description: "Viewers are refused with 403 and nothing changes; the role is read per request so a demoted editor is refused on the next write"
    requirement: EDIT-08
    verification:
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#viewer posting a change set: 403 and nothing changes"
        status: pass
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#EDIT-08: the role is read per request, so a member demoted to viewer gets 403 on the next write"
        status: pass
    human_judgment: false
  - id: D3
    description: "A stale expected version answers 409 CONFLICT and writes zero rows; parallel sets on one deliverable give exactly one 200 and one 409; the workspace row lock is held"
    requirement: EDIT-07
    verification:
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#stale expected version: 409 CONFLICT with conflicts[0].id and no rows or audit rows change"
        status: pass
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#two parallel change sets on one deliverable: exactly one 200, one 409, version rises by one"
        status: pass
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#D-10: the engine takes the workspace row lock, so a change set waits for a concurrent lock holder"
        status: pass
    human_judgment: false
  - id: D4
    description: "Ids are scoped to the workspace: a sibling workspace's deliverable and a foreign org's workspace answer 404 and change nothing"
    requirement: EDIT-01
    verification:
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#a deliverable id from a second workspace of the same org: 404 NOT_FOUND and nothing changes"
        status: pass
      - kind: integration
        ref: "packages/api/tests/tenant-isolation.test.js#matrix by id: POST /api/v1/workspaces/:workspaceId/changesets"
        status: pass
    human_judgment: false
  - id: D5
    description: "Deliverables are created, updated (group null, flags, tags, link) and deleted through the engine; posting the returned inverse restores a deleted deliverable; replays are 422 or 409"
    requirement: EDIT-03
    verification:
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#task.create: ref maps to a UUID, rows and milestones exist; replaying the body is 422 DUPLICATE_NAME"
        status: pass
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#the inverse of a delete, posted back, recreates the deliverable with a new id and its milestones"
        status: pass
    human_judgment: false
  - id: D6
    description: "Rule violations and stray unique violations answer 4xx and leave no row changed; date range widens in settings; the exported JSON Schema agrees with validateOps"
    requirement: EDIT-06
    verification:
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#a stray unique violation (WR-06): 422 DUPLICATE_NAME, and the whole set rolls back"
        status: pass
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#OPS_JSON_SCHEMA (ajv) and validateOps agree on valid and invalid ops for every op name"
        status: pass
    human_judgment: false

duration: 6 min
completed: 2026-11-29
status: complete
---

# Phase 3 Plan 06: Change engine and change-set endpoint Summary

**`POST /api/v1/workspaces/:workspaceId/changesets` runs core `applyOps` inside the per-request tenant transaction under a workspace row lock, writes only the resolved mutations, bumps each touched project and group version exactly once, stamps audit rows with the change-set id and returns the undo inverse.**

## Performance

- **Duration:** 6 min
- **Started:** 2026-11-29T15:33:33Z
- **Completed:** 2026-11-29T15:39:00Z
- **Tasks:** 2 (one tracer, one TDD-flagged)
- **Files modified:** 5 (3 created, 2 modified)

## Accomplishments

- One write path: `authenticate`, `setRequestContext`, `requireRole('editor')`, then `applyChangeSet(request.dbClient, ...)`. The service never imports the pool, so RLS session variables are always set.
- D-10 holds: `SELECT ... FOR UPDATE` on the workspace row, a snapshot scoped by `workspace_id` on every query, core `applyOps` with versions checked, then writes and `UPDATE ... version = version + 1` whose row counts are asserted.
- Wire contract: 200 `{ changeSetId, created, versions, inverse, warnings }`; 404 `NOT_FOUND`; 409 `CONFLICT` with `conflicts[]`; 422 with `code` and `errors[]`; a stray 23505 becomes 422 `DUPLICATE_NAME`. Every body keeps `{ error, message }`.
- Every audit row written by a change set carries `metadata.change_set_id` equal to the response `changeSetId` (checked on `milestones`).
- Posting the returned inverse of a `task.delete` through the same endpoint recreates the deliverable (new id, milestones, tags, flags).
- The cross-tenant matrix gains the route (by id, header and query) and its snapshot now compares project versions, group ids and milestone dates instead of a milestone count.

## Task Commits

1. **Task 1: Tracer, engine, route, registration, tenant matrix** - `ec74159` (feat)
2. **Task 2: Behavior tests for conflicts, concurrency, scoping, deliverable ops and undo** - `2112077` (test)

**Plan metadata:** committed with this SUMMARY (docs)

## TDD Gate Compliance

Task 2 is flagged `tdd="true"` but has no RED commit and no `feat` commit of its own. The tracer engine (Task 1) was written to the full action text, which already covers every branch the Task 2 behavior list exercises, so all 17 new behavior tests passed on their first run (unexpected GREEN). Per the fail-fast rule I investigated rather than assumed the tests were right:

- Mutation check 1: removing `FOR UPDATE` from the engine left the plan's `Promise.all` parallel test green, because the two requests do not actually overlap in-process. That test therefore cannot prove the lock. I added a deterministic test (an admin transaction holds the workspace row lock, the change set must block until it commits); with the lock removed that test fails, with it restored it passes.
- Mutation check 2: removing the `workspace_id` filter from the project query makes "a deliverable id from a second workspace" fail (200 instead of 404).
- `OPS_JSON_SCHEMA` versus `validateOps` agreed on every case; the one failure I hit was my own test data (an "uppercase" UUID made of digits only), not a core disagreement.

So the gate is not met in form (no `test(...)` commit preceding a `feat(...)` commit for Task 2), and `gsd check tdd-red-evidence` was not run because there is no failing report to submit. The tests were mutation-checked instead. Task 2 is one `test(03-06)` commit.

## Files Created/Modified

- `packages/api/src/services/changeEngine.js` - `loadSnapshot`, `applyChangeSet`, `writeResolved`, `bumpVersions`.
- `packages/api/src/routes/changesets.js` - `POST /workspaces/:workspaceId/changesets` (`changesetsRoutes`).
- `packages/api/src/plugins/auth.js` - registers the route under `/api/v1` after the projects routes.
- `packages/api/tests/changesets.test.js` - 18 integration tests plus the schema/validator agreement table.
- `packages/api/tests/tenant-isolation.test.js` - SHAPES and MATRIX entries, NO_ORG case, richer org-B snapshot.

## Decisions Made

See `key-decisions` in the frontmatter. The widest-reaching: deletes run first in `writeResolved` so a name freed in the same set can be reused, and the engine does not write the legacy `projects.group_name` column (V15 drops it; 03-07 makes the GET read `group_id`).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Write order in `writeResolved` would reject legal sets**
- **Found during:** Task 1 (designing the writer)
- **Issue:** The plan's order (inserts, updates, then deletes last) fails `UNIQUE (workspace_id, name)` for a set that deletes a deliverable or group and reuses its name, which the reducer accepts.
- **Fix:** deletes first (edges, projects, groups), then group update and insert, project update and insert, milestones, edge inserts, settings. Foreign keys stay satisfied (created groups exist before projects reference them; surviving members are written before any later use).
- **Files modified:** packages/api/src/services/changeEngine.js
- **Commit:** `ec74159`

**2. [Rule 1 - Bug] Edge position ties**
- **Found during:** Task 1
- **Issue:** The reducer numbers edges by index (max + 1), while stored positions can have gaps after a removal, so a new edge could tie with a stored one.
- **Fix:** insert with `GREATEST(reducer position, stored max + 1)`.
- **Files modified:** packages/api/src/services/changeEngine.js
- **Commit:** `ec74159`

**3. [Rule 2 - Missing critical] Tests that prove the lock and the rollback**
- **Found during:** Task 2 (mutation check, see TDD Gate Compliance)
- **Issue:** The planned parallel test passes without the row lock; a 23505 mid-set needed a test that proves earlier writes (a created group) roll back.
- **Fix:** added the lock-holder test and a chain-rename test that also creates a group in the same set.
- **Files modified:** packages/api/tests/changesets.test.js
- **Commit:** `2112077`

**4. [Rule 2 - Missing critical] Tenant snapshot could not see a write**
- **Found during:** Task 1 (adding the matrix entry)
- **Issue:** `snapshotB` compared a milestone count and no versions, so a cross-tenant `milestone.set` would not have changed it.
- **Fix:** the snapshot now includes project `version`, `group_id` and milestone rows (project, key, date).
- **Files modified:** packages/api/tests/tenant-isolation.test.js
- **Commit:** `ec74159`

**Total deviations:** 4 auto-fixed (2 bugs, 2 missing critical). **Impact:** none on the contract; additive hardening inside the plan's files. One plan expectation (RED for Task 2) could not be met, see TDD Gate Compliance.

## Issues Encountered

- A first run of the demotion test failed in its own cleanup (the user has audit rows, which must go with the org first). The test now hands the user id to the file's `after()` cleanup.

## Known Stubs

None.

## Threat Flags

None beyond the plan's register. T-03-09 (viewer 403 and demotion), T-03-10 (workspace-scoped snapshot, sibling-workspace 404), T-03-11 (versions, row lock, 409 with zero writes) and T-03-13 (23505 mapped to 422, no SQL text, bodies not logged) are mitigated and tested. T-03-12: the route schema caps `ops` at 500 and Fastify's default `bodyLimit` applies; an over-long array is a 400 from the schema before core runs.

## Known Limits

- Flagged assumptions A-03-03 and A-03-04 stand: conflicts are per item (milestone and edge edits ride on the blocked project's version) and a chain rename inside one set can transiently clash and answer 422 `DUPLICATE_NAME`; the swap case is covered by a test.
- The legacy `projects.group_name` column is stale for rows written by the engine until V15; the existing GET still reads it until 03-07.

## Next Phase Readiness

Ready for 03-07: `loadSnapshot` is exported and returns the EditPayload (groups, versions, `task_id` on edges), so the GET route can switch to it. The route's body-level checks are core's, so the browser dry run and the server agree. 03-13 (Lite import) can call `applyChangeSet` with `checkVersions: false`.

## Verification

- `sh packages/api/scripts/with-test-db.sh npm test -w @roadmapsnap/api`: 226 pass, 0 fail (includes tenant-isolation, rls-catalog, no-bypass).
- `npm test` (root): 727 pass, 0 fail.
- `packages/api/src/services/changeEngine.js` imports only `node:crypto` and `@roadmapsnap/core`.

## Self-Check: PASSED

- Created files exist: changeEngine.js, changesets.js, changesets.test.js.
- Commits `ec74159` and `2112077` are ancestors of HEAD; `git rev-list --count` from the recorded base gives 2.
