---
phase: 03-change-engine-manual-editing-lite-import
fixed_at: 2026-12-05T00:00:00Z
review_path: .planning/phases/03-change-engine-manual-editing-lite-import/03-REVIEW.md
iteration: 1
findings_in_scope: 5
fixed: 4
skipped: 1
status: partial
---

# Phase 3: Code Review Fix Report

**Fixed at:** 2026-12-05
**Source review:** .planning/phases/03-change-engine-manual-editing-lite-import/03-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 5 (0 Critical, 5 Warning; Info excluded by `fix_scope: critical_warning`)
- Fixed: 4
- Skipped: 1

**Verification** ran in the main checkout on branch `fix/account-menu-stacking`, after the fix commits were fast-forwarded onto it. The fixer worked in an isolated worktree, which has no `node_modules`, so only the core suite and the new API migration test ran there. These numbers are reproducible from the main checkout:

- `npm test` (root, includes core): 781 pass, 0 fail
- `npm run typecheck -w @roadmapsnap/core`: clean
- `npm run typecheck -w @roadmapsnap/app`: clean
- `npm test -w @roadmapsnap/app`: 452 pass in 22 files
- `sh packages/api/scripts/with-test-db.sh npm test -w @roadmapsnap/api`: 298 pass, 0 fail

## Fixed Issues

### WR-01: Undo does not restore group order when `group.move` and `group.delete` are in one change set

**Status:** fixed: requires human verification (logic change in the undo builder; covered by tests, but worth a look before Phase 5 sends multi-op sets)
**Files modified:** `packages/core/src/applyOps.js`, `packages/core/src/ops.js`, `packages/core/tests/inverse.test.js`
**Commit:** d8e5970
**Applied fix:** The review offered two options. I took the second, re-pointing instead of purging.
- `group.delete`'s inverse now recreates the group as it is at delete time (current name, current index). It used to use the starting name.
- The earlier `group.rename` and `group.move` inverses of that group are no longer purged when the group existed before the set. They are re-pointed at the group's restore ref in the same final mapping step that already re-points `dependency.add`, `task.create.group` and `task.update.patch.group`. Undo runs in reverse order, so each inverse acts on exactly the state it was computed against. Purging still happens for a group created inside the same set, since the undo of that set removes it.
- This needed one backward-compatible schema widening. `group.rename.id` and `group.move.id` change from field kind `id` to `reference` (UUID or ref) in the single `OP_SPECS` table, so `validateOps` and `OPS_JSON_SCHEMA` both pick it up. `resolveGroup` now resolves refs. Every previously valid op is still valid. Version checks (`directTargets`) still look only at UUIDs, and a restored group is not version-checked, as for any ref.
- Tests: five new inverse cases (move + delete, move + rename + delete, moves around a deleted group, rename freeing a name that another group takes, a group created and deleted in the same set), and a seeded 400-round random walk over `group.move`, `group.rename` and `group.delete`. Each applies a set, then its inverse, and compares `normalized()`. With the source changes stashed, 6 of these fail. With them, all pass.

### WR-02: Undo of a delete cannot restore display order, and gives the deliverable a new id and version 1

**Status:** fixed: requires human verification (see the id and version note below)
**Files modified:** `packages/core/src/applyOps.js`, `packages/core/src/ops.js`, `packages/core/tests/applyOps.test.js`, `packages/core/tests/helpers/editFixtures.js`
**Commit:** d4f72b4
**Applied fix:**
- `task.create` gains an optional `displayOrder`. It uses a new field kind `order` (integer 0 to `LIMITS.DISPLAY_ORDER_MAX`, 2,000,000,000, below the PostgreSQL INTEGER maximum so `max + 1` on later creates cannot overflow). `validateOps` and `OPS_JSON_SCHEMA` are both generated from the field table. Omitted, behavior is unchanged: the new deliverable goes last.
- The inverse of `task.delete` now carries `displayOrder: base.displayOrder`, so the restored deliverable returns to its old place.
- I did not make the field "never accepted from clients". The inverse is posted by the browser as an ordinary change set, so the server cannot tell it from a client set. It is an optional, bounded, harmless ordering hint instead. The v1 schema gains a field and loses none.
- `normalized()` in the test helper now includes `displayOrder`, so every existing undo case also checks order. One existing assertion on the exact inverse ops (the D-13 test) was updated to include `displayOrder: 0`. A new test checks that deleting the middle deliverable and undoing returns it to position 1.
- Not changed, by D-13: the recreated deliverable still gets a new id and version 1. The toast still says "Change undone." This part of the review is a product decision, not a code defect.

### WR-03: V15 drops `projects.group_name` and `settings.group_order` irreversibly, with no check that V14 backfilled

**Status:** fixed
**Files modified:** `packages/api/src/db/migrations/V15__drop_project_group_name.sql`, `packages/api/src/db/migrations/README.md`, `packages/api/tests/migration-v15.test.js` (new)
**Commit:** 68f0aca
**Applied fix:** A guard at the top of V15, before `DROP COLUMN`, in the same transaction the runner already wraps around each file:
1. The running role must be a superuser or have `BYPASSRLS`. Under FORCE RLS a plain owner reads zero rows, so V14 would have backfilled nothing and check 2 would also see nothing. The role check is what makes check 2 trustworthy.
2. No project may have a non-blank `group_name` with `group_id IS NULL`.

Either failure raises an exception, which rolls the migration back and leaves the column in place.

**Choice and reasoning:** I edited V15 in place instead of adding a later migration or a `migrate.js` pre-flight.
- A later migration cannot help, because it would run after the irreversible drop.
- V15 has not reached `main`. It exists only on this unmerged branch (`git branch --contains` shows only `fix/account-menu-stacking`), so it has not shipped.
- A database that already applied V15 skips the file by filename, so the edit changes nothing there. The guard protects databases that have not run V15 yet, which is the only place it can matter. The README's V15 section says so.
- A `migrate.js` pre-flight would add generic machinery for one migration.
- V14 is untouched. If V14 ran without bypass privileges, V15's checks still catch it.

The new `migration-v15.test.js` runs on a scratch database through V14 and then runs the real V15 file. It checks three cases: it aborts as a non-bypass role (`roadmapsnap_app`) and keeps the column, it aborts when a project has a group name and no `group_id` and keeps the column, and it drops the column once the group is copied. It passes alongside `migration-v14.test.js`. Run these two files with `--test-concurrency=1`. Running both at once against one server hits `tuple concurrently updated`, from the scratch-database setup, and the full suite already passes as configured.

### WR-05: A failed undo is lost silently when the toast is replaced or dismissed while the undo is in flight

**Status:** fixed
**Files modified:** `packages/app/src/hooks/useUndoToast.ts`, `packages/app/src/components/edit/UndoToast.test.tsx`
**Commit:** bf96961
**Applied fix:** `useToastUndo` now awaits `mutateAsync` instead of passing `onSuccess` and `onError` to `mutate`. The promise settles even after the toast unmounts, so a 409 CONFLICT or any other failure always goes through `showError` from the provider, which stays mounted. The `undone` phase is set only while the toast is still mounted. The once-only send guard, the Undo wording and the conflict message are unchanged. The Dismiss button is not disabled during an undo, because the outcome no longer depends on the toast's lifetime. Two new tests hold the undo POST pending, then replace or dismiss the toast, then settle the request with 409 and 500. Each expects the error alert.

## Skipped Issues

### WR-04: "Import Lite config" is disabled until a workspace exists, which dead-ends an editor with zero workspaces

**File:** `packages/app/src/components/layout/SaasHeader.tsx:75-76`
**Reason:** skipped on orchestrator instruction. This is a product decision, not a defect. The UI-SPEC says the Import button is disabled without a workspace, and enabling it for zero-workspace editors is deferred to Phase 6 / ORG-02, where workspace creation is designed. No code was changed.
**Original issue:** An editor in an org with no workspace sees the `NoWorkspaces` state with Import disabled, and the UI has no other way to create a workspace.

---

_Fixed: 2026-12-05_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
