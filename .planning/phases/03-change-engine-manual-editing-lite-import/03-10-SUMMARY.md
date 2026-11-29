---
phase: 03-change-engine-manual-editing-lite-import
plan: 10
subsystem: api
tags: [fastify, postgres, migration, rls, change-engine, tenant-isolation]

requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: change-set endpoint and snapshot read shape (03-06, 03-07), reserved workflow keys and import caps (03-08)
provides:
  - the change-set endpoint is the only roadmap write route the API registers (D-23)
  - V15 drops projects.group_name and the stored settings.group_order (D-15)
  - test helpers create projects with group_id only
  - Phase 2 review disposition records WR-01, WR-02, WR-06, WR-07 as fixed by Phase 3
affects: [03-11, 03-13, packages/app write paths]

actuals:
  tokens: 14000
  tasks: 3
  commits: 3
plan_head_before: 52bc15ae0f785199f94f35189b7874a98db9595c
plan_head_after: c01b22109dc1f1c5617405d9d889e2e9ed189d69

tech-stack:
  added: []
  patterns:
    - "Schema cleanup migrations switch user triggers off (ALTER TABLE ... DISABLE TRIGGER USER) so they write no audit_events and leave updated_at alone"
    - "Route-coverage test (MATRIX vs app.routeTable) is the guard against a second write path"

key-files:
  created:
    - packages/api/src/db/migrations/V15__drop_project_group_name.sql
  modified:
    - packages/api/src/plugins/auth.js
    - packages/api/tests/tenant-isolation.test.js
    - packages/api/tests/helpers/db.js
    - packages/api/tests/helpers-db.test.js
    - packages/api/tests/migration-v14.test.js
    - packages/api/src/db/migrations/README.md
    - packages/api/src/db/seeds/dev.js
    - .planning/phases/02-shared-core-lite-identical-view/02-REVIEW-DISPOSITION.md
  deleted:
    - packages/api/src/routes/projects.js
    - packages/api/tests/projects.test.js

key-decisions:
  - "V15 runs its settings.group_order cleanup with user triggers off on workspaces, like the V14 backfill, so a schema migration adds no audit rows"
  - "The tenant-isolation fixture gives workspace A a workflow definition, because change sets validate milestone keys against it"

requirements-completed: [EDIT-01, EDIT-02, EDIT-08]

coverage:
  - id: D1
    description: "POST /workspaces/:id/projects, PATCH /projects/:id and DELETE /projects/:id are gone (404) and have no tenant-matrix entries; a milestone.set change set from the same editor still answers 200"
    requirement: EDIT-08
    verification:
      - kind: integration
        ref: "packages/api/tests/tenant-isolation.test.js#the retired project write routes answer 404 while a change set to the same workspace still saves (D-23)"
        status: pass
      - kind: integration
        ref: "packages/api/tests/tenant-isolation.test.js#route coverage: every tenant route has a MATRIX entry and every entry names a live route"
        status: pass
    human_judgment: false
  - id: D2
    description: "V15 drops projects.group_name and removes settings.group_order; helpers create projects with group_id only"
    requirement: EDIT-02
    verification:
      - kind: integration
        ref: "packages/api/tests/tenant-isolation.test.js#projects has no group_name column after migrate (V15, D-15)"
        status: pass
      - kind: integration
        ref: "packages/api/tests/tenant-isolation.test.js#no workspace keeps a group_order key in settings after migrate (V15, D-15)"
        status: pass
      - kind: integration
        ref: "sh packages/api/scripts/with-test-db.sh npm test -w @roadmapsnap/api (223 pass, includes seed-dev and seed-fresh on the V15 schema)"
        status: pass
    human_judgment: false
  - id: D3
    description: "02-REVIEW-DISPOSITION.md shows WR-01, WR-02, WR-06, WR-07 fixed with Phase 3 sources, the other five warnings open, open count 9"
    verification:
      - kind: other
        ref: "node triage check from 03-10-PLAN.md Task 3 prints 'triage ok'"
        status: pass
    human_judgment: false

duration: 14 min
completed: 2026-11-29
status: complete
---

# Phase 3 Plan 10: Retire the legacy write path and group storage Summary

**The change-set endpoint is now the only roadmap write route: the three Phase 2 project routes are deleted, V15 drops projects.group_name and settings.group_order, and four Phase 2 review warnings are recorded as closed.**

## Performance

- **Duration:** 14 min
- **Completed:** 2026-11-29T16:01Z
- **Tasks:** 3
- **Files modified:** 10 (8 modified or created, 2 deleted)

## Accomplishments

- Deleted `routes/projects.js` and `tests/projects.test.js` and unregistered the routes in `plugins/auth.js`. A tenant-isolation test now asserts the old POST, PATCH and DELETE answer 404 while a `milestone.set` change set to the same workspace answers 200. The route-coverage test (MATRIX vs `app.routeTable`) has no entries for the removed routes.
- Added `V15__drop_project_group_name.sql` (drops the column, strips `settings.group_order`), a README entry, and moved `createProject` in the test helpers to `group_id` only. Two new schema tests check `information_schema.columns` and `workspaces.settings`.
- Updated `02-REVIEW-DISPOSITION.md` in both places (frontmatter and table): WR-01, WR-02, WR-06, WR-07 fixed with their Phase 3 plans; WR-03, WR-04, WR-05, WR-08, WR-09 stay open with a sentence saying no Phase 3 write path touches them; open count 13 to 9.

## Task Commits

1. **Task 1: Tracer, retired project write routes answer 404** - `a8b6cc2` (feat)
2. **Task 2: V15 drops projects.group_name and the stored group order** - `0488178` (feat)
3. **Task 3: Record the Phase 2 review findings this phase closes** - `c01b221` (docs)

The tracer gate (auto and end-of-phase modes, automated-only verify) was satisfied by re-running the full API suite, which passed (221 tests) before expansion.

**Plan metadata:** committed with this SUMMARY (docs: complete plan).

## Files Created/Modified

- `packages/api/src/db/migrations/V15__drop_project_group_name.sql` - drops `projects.group_name`; removes `settings.group_order` with user triggers off
- `packages/api/src/plugins/auth.js` - no longer imports or registers the projects routes
- `packages/api/tests/tenant-isolation.test.js` - removed-route entries gone, 404-vs-200 test, V15 schema tests, snapshot reads group name through a join, audit test uses a change set, workspace A gets a workflow definition
- `packages/api/tests/helpers/db.js` - `createProject` writes `group_id` only
- `packages/api/tests/helpers-db.test.js`, `packages/api/tests/migration-v14.test.js` - assertions on the dropped column replaced
- `packages/api/src/db/migrations/README.md`, `packages/api/src/db/seeds/dev.js` - V15 documented, stale comment updated
- `.planning/phases/02-shared-core-lite-identical-view/02-REVIEW-DISPOSITION.md` - triage recorded

## Decisions Made

- V15's cleanup of `settings.group_order` disables user triggers on `workspaces` for that statement, as the V14 backfill does, so the migration writes no `audit_events` rows and does not touch `updated_at`.
- Workspace A in the tenant-isolation fixture receives a workflow definition, since the change-set endpoint validates milestone keys against it.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Tests that depended on the removed route or the dropped column**
- **Found during:** Tasks 1 and 2
- **Issue:** The tenant-isolation audit test created its project through the removed POST route; `NO_ORG` cases listed the three removed routes; `helpers-db.test.js` and `migration-v14.test.js` asserted `projects.group_name` values, which fail once V15 runs (the V14 test migrates the full directory).
- **Fix:** The audit test writes through a change set (`milestone.set`, checks the audit row for `projects` UPDATE with caller user_id and org_id); the removed routes left the `NO_ORG` list; the two other tests assert the column is gone and `group_order` is removed instead.
- **Files modified:** packages/api/tests/tenant-isolation.test.js, packages/api/tests/helpers-db.test.js, packages/api/tests/migration-v14.test.js
- **Verification:** full API suite, 223 pass, 0 fail
- **Committed in:** a8b6cc2 and 0488178

**2. [Rule 3 - Blocking] Workspace A had no workflow definition**
- **Found during:** Task 1
- **Issue:** `milestone.set` on workspace A answered 422 `UNKNOWN_MILESTONE` because the fixture workspace carries no workflow.
- **Fix:** the fixture sets a workflow definition on workspace A in `before()`.
- **Files modified:** packages/api/tests/tenant-isolation.test.js
- **Committed in:** a8b6cc2

---

**Total deviations:** 2 auto-fixed (1 bug, 1 blocking). **Impact on plan:** test-only adjustments needed to keep coverage on the new write path; no scope creep.

## Issues Encountered

None.

## Known Follow-ups

- `packages/app/src/api/client.ts` still defines `createProject`, `updateProject` and `deleteProject` against the removed routes (L251-259), and `ProjectsDialog`, `ProjectFormModal` and `useProjectMutations` call them. They now answer 404 in the running app. 03-11 removes those client methods and components (its automated verify greps for them), so this was left alone here.

## Known Stubs

None.

## Threat Flags

None. This plan removes surface (T-03-14 mitigated: routes deleted, route-coverage test fails on any unlisted route, 404 test beside a 200 change set).

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ready for 03-11 (app write paths move to change sets) and 03-13 (import over the single write path).
- Existing local databases pick up V15 on the next `npm run migrate`.

## Self-Check: PASSED

- Created `V15__drop_project_group_name.sql` exists; `routes/projects.js` and `tests/projects.test.js` are absent.
- Commits `a8b6cc2`, `0488178`, `c01b221` are on HEAD.
- API suite: 223 pass, 0 fail. Triage check prints `triage ok`.

---
*Phase: 03-change-engine-manual-editing-lite-import*
*Completed: 2026-11-29*
