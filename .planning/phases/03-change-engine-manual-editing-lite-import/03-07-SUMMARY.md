---
phase: 03-change-engine-manual-editing-lite-import
plan: 07
subsystem: api
tags: [fastify, postgres, change-engine, groups, dependencies, cycles, seeds, adapter]

requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: "loadSnapshot and applyChangeSet (03-06), group and dependency ops with cycle detection and delete undo in core applyOps (03-05), groups table and versions (03-02)"
provides:
  - "GET /workspaces/:id/projects answers the engine snapshot: groups, projects[].group_id/group_name/version, dependencies[].task_id"
  - "API tests that prove groups, cycles, delete undo, INVALID_LINK, idempotency and concurrency edges against Postgres"
  - "Dev seed data written as groups rows plus projects.group_id (no group_name, no settings.group_order)"
  - "tests/helpers/roadmapToApi.js emitting the GET snapshot shape for tests and parity"
  - "apiToRoadmap reading GROUP_ORDER only from payload.groups"
affects: [03-08, 03-09, 03-10, phase-04, phase-05]

actuals:
  tokens: 11050
  tasks: 2
  commits: 2
plan_head_before: e4c7ba42bbb75923eeeb254f7d648ab3ed1acabc
plan_head_after: acc5ae64a4788827f97d84e8060485d86afe5615
commits: 2

tech-stack:
  added: []
  patterns:
    - "GET read shape is the change-engine snapshot, so reads and writes cannot drift"
    - "Parity and test payload helper emits the same shape the API returns"

key-files:
  created: []
  modified:
    - packages/api/src/routes/workspaces.js
    - packages/api/tests/changesets.test.js
    - packages/api/tests/workspaces.test.js
    - packages/api/src/db/seeds/dev.js
    - packages/api/src/db/seeds/devData.js
    - packages/api/tests/seed-dev.test.js
    - tests/helpers/roadmapToApi.js
    - packages/core/src/adapter.js
    - packages/core/tests/adapter.test.js

key-decisions:
  - "canonicalRoadmap now always carries a GROUP_ORDER (every group in effective Lite order); the rendered order is unchanged, and an adapter test proves it against Lite's own section order"
  - "Seed data names a project's group by name (project.group) and a workspace's groups as { name, position } rows; dev.js resolves ids, so the seed works before and after V15"
  - "Round-trip adapter test compares everything except GROUP_ORDER, then checks the listed prefix, because the groups table always lists unlisted groups too"

patterns-established:
  - "Concurrency edges are tested with Promise.all over the real route, asserting the status pair and the resulting rows"

requirements-completed: [EDIT-02, EDIT-04, EDIT-06]

coverage:
  - id: D1
    description: "GET /workspaces/:id/projects returns the change-engine snapshot (groups, group_id, group_name, version, inbound dependencies with task_id in position order) and still 404s an unknown workspace"
    requirement: EDIT-06
    verification:
      - kind: integration
        ref: "packages/api/tests/workspaces.test.js#GET /api/v1/workspaces/:id/projects returns the snapshot shape: groups, versions, task_id in position order"
        status: pass
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#GET snapshot: groups [{ id, name, position, version }], projects with group_id, group_name, version and task_id"
        status: pass
      - kind: integration
        ref: "packages/api/tests/tenant-isolation.test.js#GET /api/v1/workspaces/:workspaceId/projects"
        status: pass
    human_judgment: false
  - id: D2
    description: "Groups are created, assigned, renamed, moved and deleted through change sets, deleting a non-empty group ungroups its members, and the group delete undo restores group and memberships"
    requirement: EDIT-02
    verification:
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#group.create (ref) plus task.update { group } in one set"
        status: pass
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#group.delete of a non-empty group"
        status: pass
    human_judgment: false
  - id: D3
    description: "A dependency that closes a loop is refused with 422 CYCLE and the exact core formatCycleMessage text; parallel loop-forming edges give one 200 and one 422"
    requirement: EDIT-04
    verification:
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#D-09: an edge that closes a loop answers 422 CYCLE with the shared core message and writes nothing"
        status: pass
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#EDIT-04 concurrency: two parallel edges that together form a loop"
        status: pass
    human_judgment: false
  - id: D4
    description: "Undoing a deliverable delete through the returned inverse restores the deliverable, milestones and both inbound and outbound edges"
    requirement: EDIT-06
    verification:
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#D-13: task.delete of a deliverable with an inbound and an outbound edge"
        status: pass
    human_judgment: false
  - id: D5
    description: "A javascript: link in a change set answers 422 INVALID_LINK on update and create (T-03-15)"
    requirement: EDIT-02
    verification:
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#T-03-15: a javascript: link answers 422 INVALID_LINK"
        status: pass
    human_judgment: false
  - id: D6
    description: "Replayed group.delete, duplicate group name and parallel group.move behave as specified (404/409, 422 DUPLICATE_NAME, serialized under the workspace lock)"
    requirement: EDIT-02
    verification:
      - kind: integration
        ref: "packages/api/tests/changesets.test.js#EDIT-02 idempotency / EDIT-02 concurrency"
        status: pass
    human_judgment: false
  - id: D7
    description: "Dev seed writes groups rows and group_id, stays idempotent and no longer writes group_name or settings.group_order"
    requirement: EDIT-06
    verification:
      - kind: integration
        ref: "packages/api/tests/seed-dev.test.js#creates groups rows with positions and sets group_id on every grouped project"
        status: pass
      - kind: integration
        ref: "packages/api/tests/seed-dev.test.js#a second run leaves every row count unchanged"
        status: pass
    human_judgment: false
  - id: D8
    description: "roadmapToApi emits the GET snapshot shape and apiToRoadmap reads GROUP_ORDER only from payload.groups; canonical GROUP_ORDER orders groups exactly as Lite renders them"
    requirement: EDIT-06
    verification:
      - kind: unit
        ref: "packages/core/tests/adapter.test.js#canonicalRoadmap(fixture).GROUP_ORDER orders groups exactly as Lite renders them"
        status: pass
      - kind: unit
        ref: "npm test (root) 730 pass; npm test -w @roadmapsnap/app 198 pass"
        status: pass
    human_judgment: false

duration: 4min
completed: 2026-11-29
status: complete
---

# Phase 3 Plan 07: Groups as the read shape, end to end Summary

**GET /workspaces/:id/projects now returns the change-engine snapshot (groups, group_id, versions, task_id); dev seeds, the shared payload helper and the adapter all speak the groups table, with cycles, group ops and delete undo proven against Postgres.**

## Performance

- **Duration:** 4 min
- **Started:** 2026-11-29T15:40:20Z
- **Completed:** 2026-11-29T15:43:34Z
- **Tasks:** 2
- **Files modified:** 9

## Accomplishments

- The GET handler is `loadSnapshot(request.dbClient, workspaceId)` with the same viewer role, params schema and `404 Workspace not found`; the tenant isolation matrix entry and `projects.test.js` pass unchanged.
- Fourteen new API tests through the real route and the GET: group create/assign/rename/move/delete (and the delete's undo), dependency add, CYCLE message equality with core `formatCycleMessage`, delete undo restoring inbound and outbound edges with new ids, `javascript:` links on update and create, replayed `group.delete` (404, 409 when the version moved), duplicate group name, and the two `Promise.all` concurrency edges (parallel `group.move`, parallel loop-forming edges).
- Seeds create `groups` rows and set `projects.group_id` without writing `group_name` or `settings.group_order`; re-runs add no rows.
- `roadmapToApi` emits `groups` (ids, positions, version 1), `group_id`, `version`, `task_id`, and `settings.non_filterable_groups`; `apiToRoadmap` lost its `settings.group_order` branch.

## Task Commits

1. **Task 1: Tracer, groups and dependencies through change sets show in the GET payload** - `f9f57a7` (feat)
2. **Task 2: Dev seeds, the shared payload helper and the adapter move to groups** - `acc5ae6` (feat)

The tracer gate was an automated-only `<verify>` in `end-of-phase` mode: it was re-run end to end after the commit (85 tests across changesets, workspaces, projects and tenant-isolation) before Task 2 started.

**Plan metadata:** committed separately (docs: complete plan)

## Files Created/Modified

- `packages/api/src/routes/workspaces.js` - GET projects returns `loadSnapshot`
- `packages/api/tests/changesets.test.js` - groups, cycles, undo, link, idempotency and concurrency cases
- `packages/api/tests/workspaces.test.js` - snapshot-shape assertions, position ordering of dependencies, 404 body
- `packages/api/src/db/seeds/dev.js`, `devData.js` - groups upsert, `group_id`, no legacy columns
- `packages/api/tests/seed-dev.test.js` - groups rows, `group_id`, no `group_order`, GET groups
- `tests/helpers/roadmapToApi.js` - snapshot-shaped payload
- `packages/core/src/adapter.js`, `packages/core/tests/adapter.test.js` - legacy branch removed, new helper and order tests

## Decisions Made

- `canonicalRoadmap` always has a `GROUP_ORDER` now (the groups table always lists every group, so the adapter always derives one). The helper builds it with core's `orderGroupNames` rules (GROUP_ORDER first, then `localeCompare`, or plain sort without a GROUP_ORDER), so Lite and the SaaS page render the same section order.
- Seed projects name their group by name (`group`) and the workspace lists `groups: [{ name, position }]`; `dev.js` maps names to ids.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Round-trip test expected the fixture's GROUP_ORDER verbatim**
- **Found during:** Task 2
- **Issue:** The complex fixture uses an `Ops` group that its `GROUP_ORDER` does not list. The groups table must list it, so the canonical `GROUP_ORDER` is `['Platform', 'Apps', 'Data', 'Ops']`, which broke the existing deep-equal round-trip assertion.
- **Fix:** The round-trip test compares everything except `GROUP_ORDER` and checks the fixture's order is the prefix; the new test proves the rendered order equals Lite's. Rendered output is unchanged.
- **Files modified:** `packages/core/tests/adapter.test.js`
- **Committed in:** `acc5ae6`

---

**Total deviations:** 1 auto-fixed (1 test expectation)
**Impact on plan:** None on behavior; the plan's "canonical output unchanged" holds for rendering, and the literal key is now always present.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Known Stubs

None.

## Threat Flags

None. T-03-15 (stored XSS via links) and T-03-34 (snapshot scoped by workspace_id under the tenant transaction) are covered by the new INVALID_LINK test and the unchanged tenant-isolation GET matrix entry.

## Next Phase Readiness

- 03-10 can now drop `projects.group_name` (V15) and delete `settings.group_order`; the seed and the adapter no longer depend on either. The legacy `POST/PATCH /projects` routes still write `group_name` and not `group_id` until 03-10 retires them.
- Verification run: `with-test-db.sh npm test -w @roadmapsnap/api` 242 pass; root `npm test` 730 pass; core typecheck clean; app typecheck clean and 198 app tests pass.

## Self-Check: PASSED

- Files modified exist on disk; commits `f9f57a7` and `acc5ae6` are ancestors of HEAD.
- All acceptance criteria re-run green (see Next Phase Readiness).

---
*Phase: 03-change-engine-manual-editing-lite-import*
*Completed: 2026-11-29*
