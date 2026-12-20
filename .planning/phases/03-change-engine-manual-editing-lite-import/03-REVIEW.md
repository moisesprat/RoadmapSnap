---
phase: 03-change-engine-manual-editing-lite-import
reviewed: 2026-12-20T00:00:00Z
depth: standard
files_reviewed: 10
files_reviewed_list:
  - packages/api/src/db/migrations/README.md
  - packages/api/src/db/migrations/V15__drop_project_group_name.sql
  - packages/api/tests/migration-v15.test.js
  - packages/app/src/components/edit/UndoToast.test.tsx
  - packages/app/src/hooks/useUndoToast.ts
  - packages/core/src/applyOps.js
  - packages/core/src/ops.js
  - packages/core/tests/applyOps.test.js
  - packages/core/tests/helpers/editFixtures.js
  - packages/core/tests/inverse.test.js
findings:
  critical: 0
  warning: 1
  info: 2
  total: 3
status: issues_found
---

# Phase 3: Code Review Report (incremental)

**Reviewed:** 2026-12-20
**Depth:** standard
**Files Reviewed:** 10
**Status:** issues_found

## Summary

This is an incremental review scoped to the fix commits since cfe37694. It covers the fixes for WR-01 (group order on undo), WR-02 (display order on undo of a delete), WR-03 (V15 guard) and WR-05 (failed undo reported after the toast is replaced or dismissed). It does not re-review the rest of Phase 03.

- **WR-05** (`useUndoToast.ts`) is correct. `mutateAsync` settles after the toast unmounts, `mountedRef` is reset in the effect so StrictMode is safe, and the `sentRef` guard still stops a double send. The two new tests cover the replaced and dismissed cases.
- **WR-03** (V15 guard) behaves as described. I did not run the V15 test, which needs Docker and a scratch database. Check 1 has a side effect, noted as IN-01.
- **WR-01 and WR-02** (`applyOps.js`, `ops.js`) are correct for the cases the new tests cover, and `npm run typecheck -w @roadmapsnap/core` passes. The 548 core tests and the 26 `UndoToast.test.tsx` tests pass.
- **WR-01 is incomplete in one case.** I fuzzed random sets of group.move, group.rename, group.delete, group.create, task.delete and task.update (3000 rounds, 2923 valid sets). 19 sets failed to restore the starting group order. All 19 contain a `task.delete` of a deliverable that belonged to a deleted group (WR-01 below). The new random-walk test never emits `task.delete`, so it cannot see this.

## Warnings

### WR-01: hoistGroupRestores puts a group's restore ahead of group.move undo ops, so undo can return groups in the wrong order

**File:** `packages/core/src/applyOps.js:1044-1056` (called at `:1163`)
**Issue:** The WR-01 fix relies on the inverse list running in reverse op order. That puts the group's `group.create` (at its delete-time position) after the undo ops of any `group.move` made earlier in the set. `hoistGroupRestores` then moves that `group.create` forward to just before any `task.create` whose `group` is its restore ref. This happens when the set also deletes a deliverable that belonged to the deleted group. The hoist jumps the `group.create` over the earlier `group.move` undo ops, so the group is inserted at an index that was only correct after those moves were undone.

Reproduction against the fixture (`payloadWithGroups`: Platform 0, Data 1 = G2, Ops 2):

```js
ops = [
  { op: 'group.delete', id: G2 },
  { op: 'group.move', id: G1, toIndex: 1 },
  { op: 'task.delete', id: P2 },   // P2 is in G2
]
// inverse: group.create restore_1 pos 1, task.create restore_2, ..., group.move G1 -> 0, ...
// group order after applying the inverse: Platform, Ops, Data   (expected Platform, Data, Ops)
```

The `group.create` is meant to run after `group.move G1 -> 0`, but the hoist runs it before. The fuzz run above hit this 19 times, and every failing set contained a `task.delete`. The repo's own random-walk test passes only because it never emits `task.delete`.

**Fix:** Do not move the `group.create` forward. Move the dependent `task.create` instead, together with the `dependency.add` ops that name its restore ref and follow it, so they land just after the `group.create`. That keeps all group undo ops in reverse order.

```js
function hoistGroupRestores(ops) {
    const out = [...ops];
    for (let i = 0; i < out.length; i++) {
        const op = out[i];
        if (op.op !== 'task.create' || typeof op.group !== 'string') continue;
        const at = out.findIndex((o, p) => p > i && o.op === 'group.create' && o.ref === op.group);
        if (at === -1) continue;
        // Take the task.create and its trailing dependency.add ops that name its ref, and re-insert them after the group.create.
        let end = i + 1;
        while (end < at && out[end].op === 'dependency.add' && (out[end].task === op.ref || out[end].dependsOn === op.ref)) end++;
        const block = out.splice(i, end - i);
        out.splice(at - block.length + 1, 0, ...block);
        i -= 1;
    }
    return out;
}
```

Check that any `dependency.add` between `i` and `at` that names another restore ref still runs after both creates. Whatever the fix, add `task.delete` and `task.update` to the random-walk test in `inverse.test.js`, plus the case above as a named CASE. The failing set is in the scratchpad at `/private/tmp/claude-501/s/059877519625/scratchpad/min.mjs`.

## Info

### IN-01: The V15 guard also blocks a fresh install when the migrating role cannot bypass RLS

**File:** `packages/api/src/db/migrations/V15__drop_project_group_name.sql:16-19`
**Issue:** Check 1 aborts for any role that is not a superuser and lacks `BYPASSRLS`. This holds even when there is no data to lose, such as a new empty database, or one where V14 ran as that role and no project has ever had a group. The README says the owner is the cluster superuser, so this is an intentional trade-off. A deploy that runs `npm run migrate` as a plain non-bypass owner can no longer finish V1..V15, and the error text is the only guidance.
**Fix:** Optional. Skip check 1 when no data could have been hidden, for example when the migration role has `BYPASSRLS` or `NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'projects'::regclass AND c.reltuples > 0)`. Otherwise keep the guard and name the required role in the README deploy notes.

### IN-02: A late undo failure replaces whatever toast is showing, including a newer undo toast

**File:** `packages/app/src/hooks/useUndoToast.ts:95-114`
**Issue:** WR-05 now calls `showError` even when the failed undo's toast is long gone. If the user makes a second change while the first undo is in flight, the error toast replaces the new change's Undo toast, and that Undo is lost. This follows from the "last change only" rule (D-12) and is arguably right, since the failure must be reported, but it is untested and unstated.
**Fix:** Optional. Note the behaviour in the hook comment, or add a test where a second `show()` follows a failed in-flight undo.

---

_Reviewed: 2026-12-20_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard (incremental, scoped to the fix commits since cfe37694)_
