---
phase: 03-change-engine-manual-editing-lite-import
plan: 02
subsystem: database
tags: [postgres, migration, rls, audit, groups, optimistic-concurrency, test-helpers]

requires:
  - phase: 01-api-hardening
    provides: "app_current_org_id() readers, forced RLS, pinned audit_trigger_function search_path (V13)"
provides:
  - "V14: groups table (forced RLS, org_isolation, grants, set_updated_at and audit triggers), projects.group_id and projects.version, dependencies.position, dependencies_edge_uniq, audit_dependencies"
  - "audit_trigger_function stamps metadata.change_set_id from app.current_change_set_id, search_path pin re-applied"
  - "packages/api/scripts/with-test-db.sh: one-command local postgres:16 + roadmapsnap_app + migrate wrapper for any API test command"
  - "API test helpers createGroup, group-aware createProject (groupName or groupId), createDependency position, cleanup of groups"
affects: [03-03, 03-05, 03-06, 03-10, 03-13, change-engine API tests]

actuals:
  tokens: 7000
  tasks: 2
  commits: 3
plan_head_before: 083aa842934a696ae7ee1c0d5aec51ea967d940d
plan_head_after: 5cdcf761c0ae8b54be5da5d0e2dc36dc50942bd3
commits: 3

tech-stack:
  added: []
  patterns:
    - "Scratch-database migration tests: migrate a temp copy of V1..Vn-1, load old-shape data with the owner role, migrate the real directory, assert"
    - "Backfill statements switch user triggers off on the table they update so a schema backfill neither writes audit_events nor rewrites updated_at"
    - "CREATE OR REPLACE of a SECURITY DEFINER function is always followed by ALTER FUNCTION ... SET search_path"

key-files:
  created:
    - packages/api/scripts/with-test-db.sh
    - packages/api/src/db/migrations/V14__groups_versions_audit.sql
    - packages/api/tests/migration-v14.test.js
    - packages/api/tests/helpers-db.test.js
  modified:
    - packages/api/src/db/migrations/README.md
    - packages/api/tests/helpers/db.js

key-decisions:
  - "D-10 held: only projects and groups carry version; milestones and dependencies ride on the blocked project's version"
  - "Whitespace-only and empty group_name map to no group (btrim then NULLIF); group names are trimmed before they become groups.name"
  - "Names missing from settings.group_order sort after every listed name, then by name"
  - "Duplicate dependency edges keep the smallest id; NULL milestone keys compare equal through COALESCE in the unique index"

patterns-established:
  - "with-test-db.sh sets variables only when unset, so CI-style environments and local overrides win"
  - "Test helpers keep every existing signature; new behaviour is opt-in through new option keys"

requirements-completed: [EDIT-02, EDIT-04, EDIT-07]

coverage:
  - id: D1
    description: "V14 creates the groups table with forced RLS and an org_isolation policy, and the RLS catalog guard stays green"
    requirement: EDIT-02
    verification:
      - kind: integration
        ref: "packages/api/tests/rls-catalog.test.js"
        status: pass
      - kind: integration
        ref: "packages/api/tests/migration-v14.test.js#hides groups from the app role without an org context"
        status: pass
    human_judgment: false
  - id: D2
    description: "Existing group_name data is backfilled into groups ordered by settings.group_order, with blank and NULL meaning no group, and versions start at 1"
    requirement: EDIT-02
    verification:
      - kind: integration
        ref: "packages/api/tests/migration-v14.test.js#backfills one group per name, ordered by settings.group_order"
        status: pass
      - kind: integration
        ref: "packages/api/tests/migration-v14.test.js#points grouped projects at their group and maps blank and NULL to no group"
        status: pass
    human_judgment: false
  - id: D3
    description: "Dependencies are ordered per blocked task and a duplicate edge is rejected, with duplicates removed during migration"
    requirement: EDIT-04
    verification:
      - kind: integration
        ref: "packages/api/tests/migration-v14.test.js#keeps one of the duplicate dependency rows and gives it position 0"
        status: pass
      - kind: integration
        ref: "packages/api/tests/migration-v14.test.js#rejects a second identical edge, with NULL milestone keys counted as equal"
        status: pass
    human_judgment: false
  - id: D4
    description: "Audit rows written inside a change set carry metadata.change_set_id and audit_trigger_function keeps its pinned search_path"
    requirement: EDIT-07
    verification:
      - kind: integration
        ref: "packages/api/tests/migration-v14.test.js#stamps change_set_id into audit rows written by the app role"
        status: pass
      - kind: integration
        ref: "packages/api/tests/migration-v14.test.js#keeps the pinned search_path on audit_trigger_function"
        status: pass
    human_judgment: false
  - id: D5
    description: "A developer runs any API test through with-test-db.sh, which starts postgres:16, creates the NOSUPERUSER app role, migrates and execs the command"
    verification:
      - kind: other
        ref: "sh packages/api/scripts/with-test-db.sh npm test -w @roadmapsnap/api (207 tests pass)"
        status: pass
    human_judgment: true
    rationale: "The port-5432-in-use failure message is a shell path that no automated test exercises; a developer with a conflicting local Postgres should confirm the message reads clearly."
  - id: D6
    description: "Test helpers create groups, grouped projects and ordered dependencies, and cleanup removes groups"
    verification:
      - kind: integration
        ref: "packages/api/tests/helpers-db.test.js"
        status: pass
    human_judgment: false

duration: 5 min
completed: 2026-11-29
status: complete
---

# Phase 3 Plan 02: Groups, Versions and Change-Set Audit Schema Summary

**Migration V14 adds the groups table, integer item versions, ordered unique dependency edges and change_set_id audit stamping with a backfill, plus a one-command local test database and group-aware API test helpers.**

## Performance

- **Duration:** 5 min
- **Started:** 2026-11-29T15:13:31Z
- **Completed:** 2026-11-29T15:18:00Z
- **Tasks:** 2
- **Files modified:** 6

## Accomplishments

- V14 applies through the normal migrate path and backfills a pre-V14 workspace: one group per name ordered by `settings.group_order`, `group_id` set on grouped projects, blank and NULL names left ungrouped, duplicate dependency rows collapsed, positions assigned.
- `groups` is tenant-isolated like every other table (forced RLS, `org_isolation` over `app_current_org_id()`, explicit grants); `rls-catalog.test.js` passes unchanged and `audit_trigger_function` is still the only SECURITY DEFINER function with a pinned search_path.
- Audit rows written under `app.current_change_set_id` carry `metadata.change_set_id`, proven as the app role on a scratch database.
- `sh packages/api/scripts/with-test-db.sh <command>` starts `postgres:16` (container `roadmapsnap-test-pg`), creates the NOSUPERUSER `roadmapsnap_app` role, migrates and runs the command; the full API suite (207 tests) passes through it.
- `createGroup`, `createProject({ groupName | groupId })` and `createDependency(..., { position })` give later API tests grouped data in one call each.

## Task Commits

1. **Task 1: Tracer, V14 migration, scratch-database test, test-DB wrapper** - `cbd375e` (feat)
2. **Task 2: Test helpers (TDD)**
   - RED: `fc6de07` (test)
   - GREEN: `5cdcf76` (feat)

**Plan metadata:** committed with this SUMMARY (docs)

## TDD Notes (Task 2)

- **RED:** `helpers-db.test.js` (7 cases) run with the TAP reporter: 5 failed (`db.createGroup is not a function`, `group_id` not set, `position` not stored), 2 passed as regression guards (ungrouped `group_id` NULL, cleanup). `gsd_run check tdd-red-evidence` returned `RED_EVIDENCE_OK`. Semantic assessment: the target tests executed and failed on the planned behavior (missing helper and unwritten group columns), not on load, syntax or fixture faults.
- **GREEN:** helpers extended; 7/7 pass and the full API suite passes (207 tests).
- **REFACTOR:** none needed.

## Files Created/Modified

- `packages/api/src/db/migrations/V14__groups_versions_audit.sql` - groups table, columns, backfill, dependency order and unique edge, audit function with change_set_id
- `packages/api/src/db/migrations/README.md` - V14 section
- `packages/api/scripts/with-test-db.sh` - local Postgres, env and migrate wrapper (mirrors api-ci.yml, not used by CI)
- `packages/api/tests/migration-v14.test.js` - backfill, RLS and audit stamping on a scratch database
- `packages/api/tests/helpers/db.js` - createGroup, group-aware createProject, createDependency position, groups in cleanup
- `packages/api/tests/helpers-db.test.js` - behavior tests for the helpers

## Decisions Made

- The project backfill update runs with `ALTER TABLE projects DISABLE TRIGGER USER` so it does not write an audit row and a new `updated_at` for every project. The triggers are re-enabled in the same transaction.
- `createProject` with `groupId` also writes the group's name into the legacy `group_name` column, keeping both columns consistent until V15 drops it.
- The wrapper polls readiness with `pg_isready -h 127.0.0.1` so it measures the TCP listener rather than the temporary socket-only server the image runs during first-time initialisation.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Backfill query referenced an ungrouped column in a subquery**
- **Found during:** Task 1 (first migrate run)
- **Issue:** the single-level `GROUP BY` query with the `group_order` lookup failed with `subquery uses ungrouped column "p.group_name"`.
- **Fix:** split the query into a grouped inner select (workspace, org, settings, trimmed name) and an outer select that computes the order index from the trimmed name.
- **Files modified:** `packages/api/src/db/migrations/V14__groups_versions_audit.sql`
- **Commit:** `cbd375e` (fixed before the commit)

**2. [Rule 3 - Blocking] Readiness probe could pass before the server listens on TCP**
- **Found during:** Task 1 (wrapper design)
- **Issue:** the plan's `pg_isready -U postgres -d roadmapsnap_test` talks to the unix socket, which the image's temporary init server also serves, so a fresh container could report ready and then restart.
- **Fix:** added `-h 127.0.0.1` to the probe.
- **Files modified:** `packages/api/scripts/with-test-db.sh`
- **Commit:** `cbd375e`

**Total deviations:** 2 auto-fixed (1 bug, 1 blocking). **Impact:** none on scope or behavior.

## Issues Encountered

- `seed-fresh.test.js` failed once with `tuple concurrently updated` (V13) when run in the same `node --test` invocation as `migration-v14.test.js`. This is the flake already listed in STATE.md (concurrent migrations of scratch databases). It passes alone and in the full `npm test` run. Not caused by this plan; not fixed here.

## Known Stubs

None.

## Threat Flags

None. The only new surface is the `groups` table, covered by threat T-03-03 (forced RLS, org_isolation, grants, catalog test).

## Next Phase Readiness

- Ready for 03-03 (API image and CI changes) and the change-engine plans that write `groups`, `projects.version`, `dependencies.position` and read `metadata.change_set_id`.
- 03-10 must drop `projects.group_name` (V15) and the helper's `group_name` write together.

## Self-Check: PASSED

- Created files exist: with-test-db.sh, V14 migration, migration-v14.test.js, helpers-db.test.js (FOUND)
- Commits `cbd375e`, `fc6de07`, `5cdcf76` are ancestors of HEAD (FOUND)
- `sh packages/api/scripts/with-test-db.sh npm test -w @roadmapsnap/api`: 207 pass, 0 fail
- `migration-v14.test.js`, `rls-catalog.test.js`, `seed-fresh.test.js`, `helpers-db.test.js`: pass
