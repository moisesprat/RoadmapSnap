---
phase: 03-change-engine-manual-editing-lite-import
plan: 03
subsystem: infra
tags: [docker, npm-workspaces, acorn, ajv, github-actions, ci-guard]

requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: "plan 03-02 groups/versions schema and API test helpers"
provides:
  - "packages/api declares @roadmapsnap/core, acorn 8.19.0 and ajv ^8.18.0 as runtime dependencies"
  - "API image ships packages/core/src and schema/config.schema.json (no js/, no .env)"
  - "API CI reruns on packages/core and schema changes; parity CI reruns on packages/api changes"
affects: [03-06 change engine applyOps in API, 03-13 Lite import routes]

actuals:
  tokens: 3500
  tasks: 2
  commits: 3
plan_head_before: d76b24bdb733d936d3113bca23413ce538a639a5
plan_head_after: 00cb92d5bb4a22c95f82fbc6c7dbd0f3fc7a0a3a
commits: 3

tech-stack:
  added: [acorn 8.19.0 (exact pin), ajv ^8.18.0 (api runtime), "@roadmapsnap/core workspace link in api"]
  patterns: ["Docker allowlist .dockerignore grows only by named paths", "CI guard reads workflows as plain text"]

key-files:
  created: []
  modified:
    - packages/api/package.json
    - package-lock.json
    - packages/api/Dockerfile
    - .dockerignore
    - .github/workflows/api-ci.yml
    - .github/workflows/parity.yml
    - tests/guards/ci-config.test.js

key-decisions:
  - "acorn is pinned exactly (8.19.0) while ajv keeps a caret range, as the plan specified"
  - "Guard asserts the api-ci paths lists and the parity PATTERN alternation as plain text, no YAML dependency"

requirements-completed: [EDIT-01, IMP-01]

coverage:
  - id: D1
    description: "API image imports @roadmapsnap/core, acorn, ajv, fastify and pg and contains the config schema, with no js/ directory or .env"
    requirement: "IMP-01"
    verification:
      - kind: integration
        ref: "docker build -f packages/api/Dockerfile -t roadmapsnap-api:phase3 . && docker run --rm roadmapsnap-api:phase3 node -e import(...) prints 'api deps ok'; layout check passes"
        status: pass
    human_judgment: false
  - id: D2
    description: "API CI reruns on packages/core/** and schema/** (push and pull_request) and parity reruns on packages/api"
    requirement: "EDIT-01"
    verification:
      - kind: unit
        ref: "tests/guards/ci-config.test.js#api-ci.yml reruns on core and schema changes (push and pull_request paths)"
        status: pass
      - kind: unit
        ref: "tests/guards/ci-config.test.js#parity.yml PATTERN reruns parity when packages/api changes"
        status: pass
    human_judgment: false

duration: 12min
completed: 2026-11-29
status: complete
---

# Phase 3 Plan 03: API runtime deps, image and CI paths Summary

**API workspace now depends on @roadmapsnap/core, acorn 8.19.0 and ajv, the API image ships core source plus the config schema (verified by an in-container import smoke test), and CI reruns the API and parity jobs on the paths they now depend on.**

## Performance

- **Duration:** ~12 min
- **Completed:** 2026-11-29T15:20:00Z
- **Tasks:** 2
- **Files modified:** 7

## Accomplishments
- `packages/api/package.json` lists `@roadmapsnap/core` (`*`, same form as the app), `acorn` 8.19.0 exact and `ajv` ^8.18.0; the root `package-lock.json` stays the only lockfile.
- Dockerfile copies `packages/core/src` and `schema/config.schema.json`; `.dockerignore` stays an allowlist and grows by exactly those paths. The built image prints `api deps ok` and has no `/app/js` or `/app/.env`.
- `api-ci.yml` push and pull_request paths include `packages/core/**` and `schema/**`; `parity.yml` PATTERN includes `api`. Two new guard cases lock this in.

## Task Commits

1. **Task 1: Tracer, API image imports core, acorn, ajv and ships the schema** - `cf46dd3` (feat)
2. **Task 2: CI path reruns (TDD)**
   - RED: `6eb3777` (test), `RED_EVIDENCE_OK` from `gsd_run check tdd-red-evidence`; both new guard cases failed on their planned assertions (`paths` lacked `packages/core/**`; alternation was `core|tokens|app|parity`)
   - GREEN: `00cb92d` (feat)

**Plan metadata:** committed with this SUMMARY (docs).

## Files Created/Modified
- `packages/api/package.json` - runtime deps for core, acorn, ajv
- `package-lock.json` - workspace link and acorn 8.19.0 entries
- `packages/api/Dockerfile` - COPY core src and schema
- `.dockerignore` - allowlist for core src and schema
- `.github/workflows/api-ci.yml` - paths for core and schema
- `.github/workflows/parity.yml` - PATTERN adds api
- `tests/guards/ci-config.test.js` - two new guard cases

## TDD Gate Compliance

RED (`test(03-03)`, 6eb3777) precedes GREEN (`feat(03-03)`, 00cb92d). Semantic assessment of RED: the target tests executed and failed on the planned assertions (missing path entries, missing `api` alternative), not on import, syntax or fixture faults. No REFACTOR needed.

## Decisions Made
- Followed the plan: acorn exact pin, ajv caret, root lockfile only.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] npm rewrote the manifest on install**
- **Found during:** Task 1
- **Issue:** `npm install acorn@8.19.0 ajv@^8.18.0 -w @roadmapsnap/api` saved `acorn: ^8.19.0`, `ajv: ^8.20.0`, reordered the dependency keys and dropped the empty `devDependencies`.
- **Fix:** Restored the plan's specification by hand (`acorn: "8.19.0"`, `ajv: "^8.18.0"`, `@roadmapsnap/core: "*"`, `devDependencies: {}`) and re-ran `npm install` once so the lockfile matches.
- **Files modified:** packages/api/package.json, package-lock.json
- **Committed in:** cf46dd3

---

**Total deviations:** 1 auto-fixed (1 blocking). **Impact on plan:** none on scope.

## Issues Encountered
- The resolved `ajv` in the root lockfile moved from 8.18.0 to 8.20.0 (within the root's `^8.18.0` range) because the API dependency lets npm dedupe to the latest. Root `npm test` (643 pass) and `npm run validate` stay green.
- The pre-existing uncommitted `roadmap:update` line in the root `package.json` was left in the working tree and not committed.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- The API can import `@roadmapsnap/core`, acorn and ajv locally and in the container; ready for 03-06 (applyOps in API) and 03-13 (import routes).

## Self-Check: PASSED

- Files modified exist on disk; commits cf46dd3, 6eb3777, 00cb92d are ancestors of HEAD.
- Plan verification re-run: `node --test tests/guards/ci-config.test.js` (10 pass), `npm test` (643 pass), `npm run validate` (valid), docker build plus import and layout checks pass.

---
*Phase: 03-change-engine-manual-editing-lite-import*
*Completed: 2026-11-29*
