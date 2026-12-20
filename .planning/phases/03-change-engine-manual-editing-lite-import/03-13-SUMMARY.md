---
phase: 03-change-engine-manual-editing-lite-import
plan: 13
subsystem: api
tags: [lite-import, acorn, ajv, fastify, change-engine, rls, no-exec-guard]

requires:
  - phase: 03-change-engine-manual-editing-lite-import
    provides: "buildLiteImport and validateConfig in core, TOO_LARGE report error (03-08); applyChangeSet with checkVersions/rejectCycles/widenRange options and loadSnapshot (03-06, 03-07); acorn and ajv API dependencies (03-03)"
provides:
  - "parseConfigSource: acorn AST to a null-prototype config plus a path-to-line map, literal-only, never executes the upload"
  - "previewLiteImport and confirmLiteImport (packages/api/src/services/liteImport)"
  - "POST /api/v1/imports/lite/preview and POST /api/v1/imports/lite (editor+, in the cross-tenant matrix)"
  - "tests/guards/no-exec-import.test.js: static guard against eval, Function, vm and computed import() under packages/api/src"
affects: [03-15, phase-06]

actuals:
  tokens: 13650
  tasks: 3
  commits: 4
plan_head_before: bd5d6d4652b1b2d19e68d2c8c1dbc3cb25e8bae4
plan_head_after: ee27954794a73fe525e611e0589832f15f60121d
commits: 4

tech-stack:
  added: []
  patterns:
    - "Upload text is data: acorn AST + whitelist evaluator, null-prototype objects, depth 32 and 200000-node caps, 100-error cap"
    - "Import confirm re-parses the source and never reads a client model; workspace INSERT behind a savepoint, ops through applyChangeSet in the request transaction"
    - "Report entries from every source (parse, Ajv SCHEMA, core) are { code, message, path, line } with the line looked up from the config path or its nearest parent"

key-files:
  created:
    - packages/api/src/services/liteImport/evaluate.js
    - packages/api/src/services/liteImport/index.js
    - packages/api/src/routes/imports.js
    - packages/api/tests/imports.test.js
    - packages/api/tests/import-malicious.test.js
    - packages/api/tests/import-parse.test.js
    - tests/guards/no-exec-import.test.js
  modified:
    - packages/api/src/plugins/auth.js
    - packages/api/tests/tenant-isolation.test.js

key-decisions:
  - "User decision honored: the 500-op cap stays in v1. A file needing more is a blocking TOO_LARGE report error; confirm answers 422 IMPORT_INVALID whose message is the TOO_LARGE text (with the op count and the limit), the entry stays in errors, and no workspace row survives. The limit is not raised and the import is not split"
  - "The 512 KiB source limit is checked in the handler (byte length), not by a schema maxLength, so a source between 512 KiB and the 600 KiB route limit answers 413 FILE_TOO_LARGE instead of a generic 400; bigger bodies are refused by Fastify's bodyLimit as 413"
  - "A missing filename is accepted (confirm only requires name and source); a filename that does not end in .js is a WRONG_TYPE report error and the text is not read"
  - "Slug is slugified name (max 40 chars, 'workspace' when nothing is left) plus '-' and six hex characters; a unique violation is retried once behind a SAVEPOINT, then 409 SLUG_TAKEN"

patterns-established:
  - "Static no-exec guard: tests/guards walks packages/api/src with the core purity comment stripper and fails on forbidden execution constructs; its detector is itself tested against temporary files"

requirements-completed: [IMP-01, IMP-02, EDIT-08]

coverage:
  - id: D1
    description: "An uploaded config.js is parsed with acorn and read literal-only; 32 hostile sources (exit, fs write, IIFE, import(), Function, eval, accessors, spreads, proto keys, regex, BigInt, module.exports, push footer) give errors and no side effect"
    requirement: IMP-01
    verification:
      - kind: unit
        ref: "packages/api/tests/import-malicious.test.js#after every hostile source the sentinel is absent, the global is unset and the process is alive"
        status: pass
      - kind: unit
        ref: "packages/api/tests/import-parse.test.js#a non-literal value reports NOT_PLAIN with its line, its path and its snippet"
        status: pass
    human_judgment: false
  - id: D2
    description: "A static guard keeps eval, new Function, vm and non-literal dynamic import out of packages/api/src, and its detector is tested against each construct"
    requirement: IMP-01
    verification:
      - kind: unit
        ref: "tests/guards/no-exec-import.test.js#no-exec guard: packages/api/src has no eval, new Function, vm or computed dynamic import"
        status: pass
      - kind: unit
        ref: "tests/guards/no-exec-import.test.js#no-exec guard: the detector flags each forbidden construct and allows literal dynamic imports"
        status: pass
    human_judgment: false
  - id: D3
    description: "POST /imports/lite/preview answers 200 with the report, the exact saved payload (null on errors) and a suggested name; WRONG_TYPE, schema, non-literal and NOT_A_CONFIG errors carry a path or line; 413 over 512 KiB"
    requirement: IMP-01
    verification:
      - kind: integration
        ref: "packages/api/tests/imports.test.js#preview of js/config_base.js answers 200 with no errors, its counts, its projects in order and its title as the name"
        status: pass
      - kind: integration
        ref: "packages/api/tests/import-parse.test.js#a source over 512 KiB but under the route limit answers 413 with the size message"
        status: pass
    human_judgment: false
  - id: D4
    description: "POST /imports/lite creates a new workspace and all its rows in one transaction through the change engine; the saved payload and apiToRoadmap equal the preview for config_base.js and both fixtures; re-import makes another workspace"
    requirement: IMP-02
    verification:
      - kind: integration
        ref: "packages/api/tests/imports.test.js#confirm of js/config_base.js answers 201 and the saved workspace equals the preview"
        status: pass
      - kind: integration
        ref: "packages/api/tests/imports.test.js#confirm of the complex fixture answers 201 and the saved workspace equals the preview"
        status: pass
      - kind: integration
        ref: "packages/api/tests/imports.test.js#importing the same file twice creates two workspaces with different slugs and never touches an existing one (D-17)"
        status: pass
    human_judgment: false
  - id: D5
    description: "A blocking error or a file over the 500-op cap answers 422 IMPORT_INVALID (TOO_LARGE text as the message) and leaves no workspace; 500 ops import; the confirm body has no model field"
    requirement: IMP-01
    verification:
      - kind: integration
        ref: "packages/api/tests/imports.test.js#v1 keeps the 500-op cap: 500 ops import, 501 are refused with the TOO_LARGE message and no workspace"
        status: pass
      - kind: integration
        ref: "packages/api/tests/imports.test.js#a client-sent model is never accepted: confirm builds the workspace from the source alone"
        status: pass
    human_judgment: false
  - id: D6
    description: "Viewers get 403 from both import routes, both routes are in the cross-tenant matrix, and parallel previews and confirms are independent"
    requirement: EDIT-08
    verification:
      - kind: integration
        ref: "packages/api/tests/imports.test.js#a viewer gets 403 from confirm and no workspace is created"
        status: pass
      - kind: integration
        ref: "packages/api/tests/tenant-isolation.test.js#matrix by id: POST /api/v1/imports/lite"
        status: pass
      - kind: integration
        ref: "packages/api/tests/imports.test.js#two parallel confirms of one file both answer 201 with distinct slugs; two parallel previews both answer 200"
        status: pass
    human_judgment: false

duration: "~25min (estimated; start time was not captured)"
completed: 2026-12-05
status: complete
---

# Phase 3 Plan 13: Lite Import API Summary

**A Lite config.js is read as data by an acorn literal-only evaluator, previewed as a report plus the exact saved payload, and confirmed into a brand-new workspace through the change engine in one transaction; the 500-op cap stays and surfaces as a clear TOO_LARGE message.**

## Performance

- **Duration:** ~25 min (estimated; start time was not captured)
- **Completed:** 2026-12-05
- **Tasks:** 3 (1 tracer, 2 TDD)
- **Files modified:** 9 (7 created, 2 modified)

## Accomplishments

- `parseConfigSource` parses with acorn (`sourceType: 'script'`, BOM stripped, hashbang allowed) and accepts only one CONFIG declaration or `window.CONFIG = {...}` of plain objects, lists, text, numbers (signed), booleans, null and expression-free templates. Everything else is a `NOT_PLAIN` error with its line, path and a 60-character snippet; prototype keys are `FORBIDDEN_KEY`; depth (32), node (200000) and error (100) caps hold; parser stack exhaustion comes back as `SYNTAX`. Nothing is ever executed.
- `POST /api/v1/imports/lite/preview` returns `{ preview, report: { errors, warnings, counts }, suggestedName }`. Ajv (same options as `scripts/validate-config.mjs`) errors become `SCHEMA` entries with a config path and line; core `buildLiteImport` errors and warnings are merged and given lines. Warnings never block.
- `POST /api/v1/imports/lite` re-parses the source (no model field exists), inserts a new workspace (columns from `buildLiteImport`) and applies the ops with `applyChangeSet` (`checkVersions`, `rejectCycles`, `widenRange` all false) in the request transaction. For `js/config_base.js` and the minimal and complex fixtures, the stored payload equals the preview modulo ids and `apiToRoadmap` of both is deep-equal. Re-importing creates another workspace; an existing workspace is untouched.
- User decision applied: files needing more than 500 ops are refused (500 imports, 501 does not). The confirm response is `422 IMPORT_INVALID` whose `message` is the `TOO_LARGE` text (it names the op count and the limit), the entry is also in `errors`, and no workspace row survives.
- `tests/guards/no-exec-import.test.js` runs in root `npm test` and fails on `eval(`, `new Function`, `Function(`, a `vm` import or require, and any `import()` with a non-literal argument under `packages/api/src`; checked by hand with a temporary `eval(` file, then removed.

## Task Commits

1. **Task 1: Tracer, config_base.js previews as a report and a renderable payload** - `1e27cc2` (feat)
2. **Task 2: Malicious uploads, non-literal syntax, limits and the no-exec guard** - `16c2d1a` (test)
3. **Task 3 RED: failing tests for confirming an import** - `c934830` (test)
4. **Task 3 GREEN: confirm creates a new workspace in one transaction** - `ee27954` (feat)

**Plan metadata:** committed with this summary (docs).

## Files Created/Modified

- `packages/api/src/services/liteImport/evaluate.js` - `parseConfigSource`, the literal-only AST reader
- `packages/api/src/services/liteImport/index.js` - Ajv schema check, `previewLiteImport`, `confirmLiteImport`
- `packages/api/src/routes/imports.js` - the two routes, 600 KiB body limit, 512 KiB source check, editor+
- `packages/api/src/plugins/auth.js` - registers `importsRoutes` under `/api/v1`
- `packages/api/tests/imports.test.js` - preview, confirm, round trip, cap, parallelism, forged model
- `packages/api/tests/import-malicious.test.js` - 32 hostile sources with side-effect assertions
- `packages/api/tests/import-parse.test.js` - accepted syntax, exact errors, depth/size/error caps, 413 cases
- `packages/api/tests/tenant-isolation.test.js` - SHAPES and MATRIX entries for both routes
- `tests/guards/no-exec-import.test.js` - static no-exec guard with a tested detector

## Decisions Made

See `key-decisions`. In short: the user-confirmed 500-op cap is kept and surfaced as the response message; the 512 KiB limit is a handler check so it answers 413 not 400; the slug is the name plus six hex characters with one savepoint-backed retry.

## TDD Gate Compliance

Task 3 (`tdd="true"`): RED `c934830` failed on 13 assertions on the missing route (actual 404 against the planned 201, 400, 403, 413 and 422) plus the route-coverage test and the cross-tenant MATRIX entry; no import, syntax or fixture fault. The plan is `type: execute`, so the tdd-red-evidence classifier was not run (`gsd_run` is not available in this environment) and the RED output was inspected by hand. GREEN `ee27954` passes all 43 tests of the two files and the full suites. No refactor commit.

Task 2 (`tdd="true"`) had no RED commit: Task 1, a tracer, shipped the full evaluator the plan describes, so every behavior case was already green. The only first-run failure was a wrong expectation in my own test (a hostile file that also declares CONFIG reports `NOT_PLAIN`, not `NOT_A_CONFIG`), fixed in the test. Teeth were checked instead: the guard test fails on a temporary `eval(` file, and its detector is tested against each forbidden construct. Task 2 is one `test(...)` commit with no `feat(...)` under it.

`confirmLiteImport` was written together with the preview service in the Task 1 commit (same file, same pipeline); only the route handler was added in the Task 3 GREEN commit, so the GREEN diff is smaller than the feature.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Source size limit as a handler check**
- **Found during:** Task 1
- **Issue:** The plan sets a body schema `maxLength 524288` for `source` and a `bodyLimit` of 600 KiB. Fastify's schema validation answers 400 for a source over 512 KiB (but under the body limit), while the plan and UI-SPEC say an upload over 512 KiB answers 413. `maxLength` also counts characters, not bytes.
- **Fix:** No `maxLength` on `source`; the handler refuses `Buffer.byteLength(source) > 512 KiB` with `413 FILE_TOO_LARGE` ("This file is larger than 512 KiB. Choose a smaller file."); bodies over 600 KiB are refused by Fastify as 413.
- **Files modified:** packages/api/src/routes/imports.js
- **Verification:** import-parse tests for 700 KiB, 530 KiB (413) and 500 KiB (200)
- **Committed in:** 1e27cc2, ee27954

**2. [Rule 2 - Missing critical] TOO_LARGE surfaced as the confirm message (user decision)**
- **Found during:** Task 3
- **Issue:** The plan's `IMPORT_INVALID` body carries the generic message "Fix the errors in your file, then choose it again." The user asked that a file over the 500-op cap surface TOO_LARGE as a clear error on the confirm path.
- **Fix:** When errors hold a `TOO_LARGE` entry, the response `message` is that entry's text (op count and limit); `code` stays `IMPORT_INVALID` and `errors` still lists it. The cap is not raised and nothing is split.
- **Files modified:** packages/api/src/services/liteImport/index.js
- **Verification:** `v1 keeps the 500-op cap` test (500 ops give 201, 501 give 422 with message equal to the entry text, no workspace row)
- **Committed in:** 1e27cc2

**3. [Rule 2 - Missing critical] Savepoint around the workspace INSERT**
- **Found during:** Task 3
- **Issue:** "Retry once on 23505" cannot work inside the request transaction: a failed statement aborts it.
- **Fix:** `SAVEPOINT import_workspace` before the INSERT, `ROLLBACK TO SAVEPOINT` on 23505, then one retry with a new suffix, then 409 `SLUG_TAKEN`.
- **Files modified:** packages/api/src/services/liteImport/index.js
- **Committed in:** 1e27cc2

**4. [Rule 2 - Missing critical] Parse error caps and extra rejected shapes**
- **Found during:** Task 1
- **Issue:** The plan lists depth and node caps only; a file with thousands of bad values would build an unbounded error list, and a list hole or a second CONFIG-like statement needed a defined result.
- **Fix:** Error list capped at 100; list holes and spreads are `NOT_PLAIN` at their path; a second statement (including a second declaration) is `NOT_PLAIN`; a file with no CONFIG gets `NOT_A_CONFIG` first, then any `NOT_PLAIN` statements.
- **Files modified:** packages/api/src/services/liteImport/evaluate.js
- **Committed in:** 1e27cc2

---

**Total deviations:** 4 auto-fixed (4 missing-critical). **Impact:** none on the plan's contracts; all tighten limits or error handling.

## Issues Encountered

None blocking. One test expectation of mine was wrong and was fixed (see TDD Gate Compliance).

## User Setup Required

None - no external service configuration required.

## Known Stubs

None.

## Threat Flags

None. T-03-21 (no execution, guard plus 32 hostile fixtures), T-03-22 (413 limits, depth/node/error caps, stack exhaustion handled), T-03-23 (the source is not logged; Fastify's request log lines carry method and url only) and T-03-24 (no model field, source re-parsed) are mitigated and tested.

## Next Phase Readiness

The import UI plan can call the two routes: preview returns the report with `line` and `path` per entry and the payload to render; confirm returns `201 { workspace: { id, name, slug } }`, or `422 IMPORT_INVALID` with `errors` (a TOO_LARGE message is the response message). Ready for 03-15.

## Self-Check: PASSED

Created files found on disk (evaluate.js, index.js, imports.js, the three import test files and the guard); commits 1e27cc2, 16c2d1a, c934830 and ee27954 are ancestors of HEAD; plan verification re-run green: full API suite 295 pass, root `npm test` 773 pass, `tests/guards/no-exec-import.test.js` 3 pass.
