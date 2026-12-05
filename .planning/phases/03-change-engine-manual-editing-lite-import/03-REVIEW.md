---
phase: 03-change-engine-manual-editing-lite-import
reviewed: 2026-12-05T00:00:00Z
depth: standard
files_reviewed: 52
files_reviewed_list:
  - .dockerignore
  - .github/workflows/api-ci.yml
  - .github/workflows/parity.yml
  - js/core/configValidator.js
  - packages/api/Dockerfile
  - packages/api/package.json
  - packages/api/scripts/with-test-db.sh
  - packages/api/src/db/migrations/README.md
  - packages/api/src/db/migrations/V14__groups_versions_audit.sql
  - packages/api/src/db/migrations/V15__drop_project_group_name.sql
  - packages/api/src/db/seeds/dev.js
  - packages/api/src/db/seeds/devData.js
  - packages/api/src/plugins/auth.js
  - packages/api/src/routes/changesets.js
  - packages/api/src/routes/imports.js
  - packages/api/src/routes/workspaces.js
  - packages/api/src/services/changeEngine.js
  - packages/api/src/services/liteImport/evaluate.js
  - packages/api/src/services/liteImport/index.js
  - packages/api/tests/helpers/db.js
  - packages/app/src/api/client.ts
  - packages/app/src/components/edit/AllDeliverablesDialog.tsx
  - packages/app/src/components/edit/ConfirmDialog.tsx
  - packages/app/src/components/edit/deliverableDraft.ts
  - packages/app/src/components/edit/DeliverablePanel.tsx
  - packages/app/src/components/edit/DependencyPicker.tsx
  - packages/app/src/components/edit/GroupsDialog.tsx
  - packages/app/src/components/edit/ImportDialog.tsx
  - packages/app/src/components/edit/UndoToast.tsx
  - packages/app/src/components/layout/SaasHeader.tsx
  - packages/app/src/components/lite/LiteDependencyArrows.tsx
  - packages/app/src/components/lite/LiteRoadmapView.tsx
  - packages/app/src/components/lite/LiteTimelineGrid.tsx
  - packages/app/src/hooks/useChangeSet.ts
  - packages/app/src/hooks/useMilestoneDrag.ts
  - packages/app/src/hooks/useUndoToast.ts
  - packages/app/src/index.css
  - packages/app/src/pages/DashboardPage.tsx
  - packages/core/src/adapter.js
  - packages/core/src/applyOps.js
  - packages/core/src/configValidator.js
  - packages/core/src/cycles.js
  - packages/core/src/dates.js
  - packages/core/src/defaults.js
  - packages/core/src/editModel.js
  - packages/core/src/index.js
  - packages/core/src/liteImport.js
  - packages/core/src/ops.js
  - packages/core/src/timeline.js
  - packages/core/src/timelineModel.js
  - packages/core/src/viewModel.js
  - packages/tokens/components.css
  - packages/tokens/tokens.css
  - packages/tokens/tokens.js
  - tests/guards/no-exec-import.test.js
findings:
  critical: 0
  warning: 5
  info: 6
  total: 11
status: issues_found
---

# Phase 3: Code Review Report

**Reviewed:** 2026-12-05
**Depth:** standard
**Files Reviewed:** 52
**Status:** issues_found

## Summary

Reviewed the production source of the phase in full (API change engine, routes, Lite import evaluator and service, V14/V15 migrations, core reducer and import mapping, the editing UI and hooks, tokens, Dockerfile and CI). Test files were not reviewed line by line, apart from `tests/guards/no-exec-import.test.js`, `packages/api/tests/helpers/db.js` and the CI-config guard. I ran the core suite (540 tests pass) and I also exercised the code directly:

- 200k randomized change sets through `applyOps`, each followed by its inverse. The inverse restores the original model in every case except the `group.move` + `group.delete` combination (WR-01).
- The same runs checked that `resolved` and `touched` only name rows that exist, and that name uniqueness holds in the order `writeResolved` writes. No violations.
- Malformed and adversarial configs through `previewLiteImport`: wrong types everywhere, and 400-500 KB worst cases. None throws, and each takes under 100 ms. `js/config_base.js` imports with 0 errors.

The security-critical areas hold up:

- **Tenant isolation:** every handler uses `request.dbClient`, and every write route sits behind `requireRole('editor')`.
- **Workspace scoping:** every snapshot and write statement is scoped by `workspace_id`.
- **Transactions:** the version lock is `FOR UPDATE` on the workspace row, and a 4xx rolls the whole request transaction back, including the import's new workspace.
- **Import safety:** the uploaded `config.js` is parsed by acorn and walked against a whitelist. Nothing is executed, prototype keys are rejected, and the depth, node and error caps work.
- **Lite:** the Lite diff is limited to `js/core/configValidator.js`, which is now a thin binding to core with the same messages.

No blockers found. The warnings below are fidelity and robustness defects, mostly around undo.

## Warnings

### WR-01: Undo does not restore group order when `group.move` and `group.delete` are in one change set

**File:** `packages/core/src/applyOps.js:758-772` (purgeGroupMentions), `:841-843` (opGroupDelete inverse)
**Issue:** Undo is meant to restore the previous state, and it does not here. A `group.delete` inverse recreates the group "at the position it holds now" (`previousIndex`, measured after earlier ops in the same set). `purgeGroupMentions` also drops the earlier `group.move` and `group.rename` inverses of that group, assuming the recreate covers them. After a move followed by a delete, the restored group lands at its post-move position. Other groups are not put back either.

Reproduced with `payloadWithGroups`:
- `group.move(Data -> 0)` followed by `group.delete(Data)`, then undo, gives `Data, Platform, Ops`. The original was `Platform, Data, Ops`.
- `group.move(Platform -> 3)`, `group.rename`, `group.delete(Platform)` gives `Data, Ops, Platform`.

The UI sends only single-op group sets today, so users do not hit this yet. Phase 5 sends multi-op sets, and the inverse is posted unchanged, so the wrong order will be written silently.

**Fix:** Compute the restore position from the starting model (`ctx.original`) instead of the current index. For example, track the group's original index in `orderedGroupIds(ctx.original)` and use it for `group.create.position`. Or stop purging the `group.move` inverse and re-point it at the restore ref, the way `dependency.add` inverses are re-pointed. Then add a fuzz or property test (apply ops, apply inverse, compare `normalized()`) that includes `group.move` and `group.delete` together.

### WR-02: Undo of a delete cannot restore display order, and gives the deliverable a new id and version 1

**File:** `packages/core/src/applyOps.js:395-397`, `:521-525`
**Issue:** The inverse of `task.delete` is a `task.create`, which always gets `displayOrder = max + 1`, because no op can set `displayOrder`. The fixture helper `normalized()` explicitly ignores `displayOrder`, so the undo tests cannot see this. In the app a deleted deliverable that is undone jumps to the end of its group in the timeline, since the snapshot orders by `display_order, name`. It also gets a new UUID. Any other editor's open panel on the old id then reports "deleted by someone else", and its version history restarts at 1. The toast says "Change undone." although the roadmap is not back to what it was.
**Fix:** Either allow an internal-only `displayOrder` on `task.create` (never accepted from clients, only emitted in inverses and validated against `0..n`), or tell the user in the toast and confirm copy that an undone delete re-adds the deliverable at the end. Add `displayOrder` to `normalized()` so the test suite covers it.

### WR-03: V15 drops `projects.group_name` and `settings.group_order` irreversibly, with no check that V14 backfilled

**File:** `packages/api/src/db/migrations/V15__drop_project_group_name.sql:8-13`
**Issue:** V14 builds `groups` and `group_id` from `group_name` and relies on the owner being a superuser, because the backfill must read across tenants despite FORCE RLS. If the migration runs as a non-superuser owner, the `INSERT ... SELECT` and `UPDATE` see zero rows, because `app_current_org_id()` is NULL. V14 then "succeeds" with an empty backfill, and V15 permanently destroys the only copy of the group data. The README states the superuser assumption, but nothing enforces it.
**Fix:** Add a guard at the top of V15, and ideally V14, that aborts instead of dropping:
```sql
DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'V15 must run as a role that bypasses RLS (superuser or BYPASSRLS)';
  END IF;
  IF EXISTS (SELECT 1 FROM projects WHERE NULLIF(btrim(group_name), '') IS NOT NULL AND group_id IS NULL) THEN
    RAISE EXCEPTION 'V15: projects with a group_name but no group_id remain; the V14 backfill is incomplete';
  END IF;
END $$;
```

### WR-04: "Import Lite config" is disabled until a workspace exists, which dead-ends an editor with zero workspaces

**File:** `packages/app/src/components/layout/SaasHeader.tsx:75-76` (and `:78`, `:81`, `:88`); `packages/app/src/components/layout/PageStates.tsx` (`NoWorkspaces`)
**Issue:** The import only ever creates a new workspace, and its own dialog says it "does not change this one". It still carries `disabled={!hasWorkspace}`. An editor in an org with no workspace sees `NoWorkspaces` ("Ask an admin to add you to one") with Import disabled. The UI has no other way to create a workspace, so the first-run path the import exists for is blocked. The header test even asserts the disabled state, so this is a deliberate but unhelpful choice. The No-deliverables copy ("or Import Lite config to start from an existing roadmap") only helps once a workspace exists.
**Fix:** Do not gate Import on `hasWorkspace` (keep the gate on All deliverables, Add group and Add deliverable), and for editors show the import call to action in the `NoWorkspaces` state. Update the header test accordingly.

### WR-05: A failed undo is lost silently when the toast is replaced or dismissed while the undo is in flight

**File:** `packages/app/src/hooks/useUndoToast.ts:77-103`; `packages/app/src/components/edit/UndoToast.tsx:61-63`, `:150-159`
**Issue:** `useToastUndo` passes `onSuccess`/`onError` to `mutate()`. TanStack Query does not call per-`mutate` callbacks once the component that called it has unmounted. The toast is unmounted when any new toast replaces it, for example another marker drag or save finishing during the undo, or when the user presses the toast's dismiss button, which is not disabled while `phase === 'undoing'`. If the undo then fails, for instance with a 409 CONFLICT, no error toast is shown and the user believes the change was undone. The `phase` state is also lost.
**Fix:** Keep the outcome handling above the toast. Either run the undo through the provider (`UndoToastProvider` owns the `useChangeSet` call and the error toast), or use `mutateAsync` inside a ref-guarded handler that is not tied to the toast's lifetime. Also disable the dismiss button, or ignore replacement, while an undo is pending.

## Info

### IN-01: Import resolves dependency names by raw name, but validation and the uniqueness rule use trimmed names

**File:** `packages/core/src/liteImport.js:232-234`, `:314`
**Issue:** `taskRefs` is keyed by the untrimmed `deliverable.name`, while `validateConfig`, `checkLiteImport` and `checkName` use trimmed names. A deliverable named `" X"` with a dependency `"X"` is imported as `X`, and the dependency is dropped with a misleading `UNKNOWN_TASK` warning ("not a deliverable in this file"). It is reported, not silent, so this is only a fidelity gap.
**Fix:** Key `taskRefs` and the lookup `dep.task` by `name.trim()`.

### IN-02: Import body limit (600 KiB) can be hit by a legal 512 KiB file because of JSON escaping

**File:** `packages/api/src/routes/imports.js:9-10`; `packages/app/src/components/edit/ImportDialog.tsx:32`
**Issue:** The source limit is 512 KiB, but the whole JSON body is capped at 600 KiB. `js/config_base.js` expands about 6% when JSON-encoded, so quote-heavy or minified files near the limit pass the client check and get a bare Fastify 413. `previewFailure` then shows its generic "Request body is too large" text instead of the "larger than 512 KiB" message. The body is also parsed and size-checked before `authenticate` runs, because validation comes before `preHandler`, so unauthenticated callers can make the server buffer and parse up to 600 KiB. That is acceptable but worth knowing.
**Fix:** Raise `BODY_LIMIT` to about 1 MiB (the 512 KiB check on `source` stays authoritative), or map Fastify's `FST_ERR_CTP_BODY_TOO_LARGE` to the same `FILE_TOO_LARGE` body.

### IN-03: Local (optimistic) and server ordering of ties differ

**File:** `packages/core/src/editModel.js:219`; `packages/api/src/services/changeEngine.js:53`
**Issue:** `modelToPayload` breaks `display_order` ties with JS code-unit comparison, while `loadSnapshot` uses the database collation (`ORDER BY p.display_order, p.name`). Seeded Org B has every `display_order` equal to 0. After a marker drop, the optimistic snapshot can order rows differently from the refetched one, so rows may visibly reorder when the refetch lands.
**Fix:** Sort ties the same way on both sides, for example `ORDER BY p.display_order, p.name COLLATE "C"`, or have `applyLocally` keep the loaded project order and only update changed rows.

### IN-04: The Groups dialog's duplicate check folds case, but the rule (D-16) and the database do not

**File:** `packages/app/src/components/edit/GroupsDialog.tsx:64-70`
**Issue:** `checkName` rejects "platform" when "Platform" exists. The core reducer and `UNIQUE (workspace_id, name)` allow it ("no case folding"). The comment calls this a courtesy, but it blocks names the system supports and differs from how deliverable names behave.
**Fix:** Compare exactly, as core does, or fold case in core too.

### IN-05: `Workspace.slug` is typed as required on a payload that never carries it

**File:** `packages/app/src/api/client.ts:63-71`, `:92-96`; `packages/api/src/services/changeEngine.js:90-97`
**Issue:** `ApiWorkspaceWithProjects.workspace` is typed `Workspace`, which has a required `slug`. `loadSnapshot` returns `{ id, name, workflow_definition, entity_labels, dashboard_text, settings }` with no slug. Nothing reads it today, but the type is wrong and will produce an `undefined` where a string is promised.
**Fix:** Type the snapshot workspace as `Omit<Workspace, 'slug'>`.

### IN-06: Each project edit writes two UPDATEs (and two audit rows) per change set

**File:** `packages/api/src/services/changeEngine.js:182-204`, `:276-298`
**Issue:** A project with an edited column gets an `UPDATE ... SET name = ...` and then a separate `UPDATE ... SET version = version + 1`. The `audit_projects` trigger records both, so each edit appears as two `audit_events` rows that share the same change-set id.
**Fix:** Fold `version = version + 1` into the first UPDATE for projects present in `resolved.projects.update`, and bump only the remaining touched ids separately.

---

_Reviewed: 2026-12-05_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
