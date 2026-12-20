# Phase 3: Change Engine, Manual Editing & Lite Import - Pattern Map

**Mapped:** 2026-11-28
**Files analyzed:** 38 (new and modified)
**Analogs found:** 33 / 38
**Source of truth:** live code only (packages/core, packages/api, packages/app). Every analog path below was taken from `git ls-files` output. `.planning/codebase/` and `.claude/CLAUDE.md` mentions of `packages/app/src/lib` are stale.

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `packages/core/src/ops.js` | utility (constants, validator) | transform | `packages/core/src/defaults.js` | role-match |
| `packages/core/src/applyOps.js` | service (pure reducer) | transform | `packages/core/src/adapter.js` | role-match |
| `packages/core/src/editModel.js` | utility (payload <-> model) | transform | `packages/core/src/adapter.js` | exact |
| `packages/core/src/cycles.js` | utility (graph) | transform | `packages/core/src/dependencies.js` | exact |
| `packages/core/src/liteImport.js` | utility (config -> ops) | transform | `packages/core/src/adapter.js` + `timelineModel.js` (`orderGroupNames`) | role-match |
| `packages/core/src/configValidator.js` (moved) | utility | transform | `js/core/configValidator.js` (source) | exact (move) |
| `packages/core/src/dates.js`, `timeline.js` (+ `liteToIso`, `isIsoDate`, `positionToDate`) | utility | transform | same files | exact |
| `packages/core/src/viewModel.js` (marker `key`) | utility | transform | same file | exact |
| `packages/core/src/adapter.js` (groups table, D-18 columns) | utility | transform | same file | exact |
| `packages/core/src/index.js`, `tests/purity.test.js` | config/test | n/a | same files | exact |
| `packages/core/tests/{applyOps,editModel,cycles,liteImport,ops}.test.js` | test | transform | `packages/core/tests/dependencies.test.js` | exact |
| `js/core/configValidator.js` (becomes binding) | utility | transform | other `js/core/*` thin bindings | role-match |
| `packages/api/src/db/migrations/V14__groups_and_versions.sql`, `V15__*.sql` | migration | CRUD | `V13__tenant_policies.sql`, `V1__core_schema.sql`, `V3__audit_trigger.sql` | role-match |
| `packages/api/src/services/changeEngine.js` | service | CRUD (transactional) | `packages/api/src/routes/projects.js` (queries) + `plugins/context.js` (tx) | partial |
| `packages/api/src/services/liteImport/{evaluate,parse,validate,index}.js` | service | transform | none for acorn; `scripts/validate-config.mjs` (ajv only) | no analog |
| `packages/api/src/routes/changesets.js` | route | request-response | `packages/api/src/routes/projects.js` | exact |
| `packages/api/src/routes/imports.js` | route | request-response | `packages/api/src/routes/workspaces.js` (POST) | role-match |
| `packages/api/src/routes/workspaces.js` (GET extended) | route | request-response | same file L265-348 | exact |
| `packages/api/src/routes/projects.js` (write routes removed) | route | CRUD | same file | exact |
| `packages/api/src/server.js` (register routes) | config | n/a | same file | exact |
| `packages/api/src/db/seeds/{dev,devData}.js`, `tests/helpers/db.js` | seed/test helper | CRUD | same files | exact |
| `packages/api/tests/changesets.test.js` | test | request-response | `packages/api/tests/projects.test.js` | exact |
| `packages/api/tests/imports.test.js` | test | request-response | `packages/api/tests/projects.test.js` | role-match |
| `packages/api/tests/tenant-isolation.test.js`, `rls-catalog.test.js` | test | request-response | same files | exact |
| `packages/api/Dockerfile`, `.dockerignore`, `package.json`, `.github/workflows/{api-ci,parity}.yml` | config | n/a | same files | exact |
| `packages/app/src/api/client.ts` | service (client) | request-response | same file | exact |
| `packages/app/src/hooks/useChangeSet.ts` | hook | request-response | `hooks/useProjectMutations.ts` | exact |
| `packages/app/src/hooks/{useUndoToast,useMilestoneDrag}.ts` | hook | event-driven | `hooks/useDocumentClick.ts`, `useLiteViewState.ts` | partial |
| `packages/app/src/components/edit/DeliverablePanel.tsx` | component | CRUD (draft) | `components/projects/ProjectFormModal.tsx` | role-match |
| `packages/app/src/components/edit/{GroupsDialog,ConfirmDialog,ImportDialog,AllDeliverablesDialog}.tsx` | component | CRUD | `ProjectsDialog.tsx`, `DeleteProjectModal.tsx` | exact |
| `packages/app/src/components/edit/{DependencyPicker,UndoToast,DragTooltip,ViewOnlyBadge}.tsx` | component | event-driven | none exact | no analog |
| `packages/app/src/components/layout/SaasHeader.tsx` | component | request-response | same file | exact |
| `packages/app/src/components/lite/LiteTimelineGrid.tsx` | component | event-driven | same file (`activatable`) | exact |
| `packages/app/src/pages/DashboardPage.tsx` | page | request-response | same file | exact |
| Remove `components/projects/*` and `useProjectMutations.ts` | n/a | n/a | n/a | n/a |

## Pattern Assignments

### `packages/core/src/cycles.js` (utility, transform)

**Analog:** `packages/core/src/dependencies.js`

File header and import style (L1-8): 4-space indent, header says pure/no clock, imports use `.js` extension.
```javascript
import { parseDDMMYYYY } from './dates.js';
import { getFirstMilestoneKey, getLastMilestoneKey, getMilestoneDate } from './workflow.js';
```
Default edge rule to reuse (L216-229, `forEachRedEdge`): blocker `from = dep.from || lastKey`, target `to = dep.to || firstKey`; `normalizeDependency(dep)` (L26-35) converts string and `{task,from,to}`.
```javascript
const firstKey = getFirstMilestoneKey(workflow);
const lastKey = getLastMilestoneKey(workflow);
...
getMilestoneDate(fromSource, dep.from || lastKey, firstKey);
getMilestoneDate(targetSource, dep.to || firstKey, firstKey);
```
JSDoc typedef style (L10-19): `@typedef {{ ... }} Name`, `@param {import('./workflow.js').Deliverable[]}`. Do not re-export names that already exist (`normalizeDependency`, `getDependencyTaskName`); `purity.test.js` fails on duplicate export names.

### `packages/core/src/editModel.js`, `liteImport.js`, `applyOps.js`, `ops.js` (flat core modules)

**Analog:** `packages/core/src/adapter.js` (L1-11 header, L127-140 `convertProject`); `ops.js` constants follow `defaults.js`.
```javascript
/** RoadmapSnap core: ... Pure: no DOM, no storage, no clock; today is passed in. */
import { isoToLite, parseDDMMYYYY } from './dates.js';
import { normalizeWorkflow, getMilestones } from './workflow.js';
import { DEFAULT_ENTITY_LABELS, DEFAULT_DASHBOARD_TEXT } from './defaults.js';
```
Conventions to copy: `@typedef` for API shapes (L13-45), tolerant of missing input (L47-53 `isNonEmptyString`), ISO regex `/^\d{4}-\d{2}-\d{2}$/` (L69). `newId` is injected, never `crypto` or `new Date()`.

**Core guard rules** (`packages/core/tests/purity.test.js` L12-50):
- New modules stay FLAT in `packages/core/src/`.
- Add each to `EXPECTED_MODULES` (L12-15) and to `index.js` as `export * from './x.js';` in the same order.
- Forbidden identifiers in code (comments stripped, strings are not): `window document localStorage sessionStorage process AppState CONFIG fetch XMLHttpRequest`; no `new Date()` without args; no `Date.now(`; no `dependencies` key in `package.json`.
- Moving `validateConfig`: its message strings contain "CONFIG" and will trip the `\bCONFIG\b` guard (RESEARCH Pitfall 2). Resolve with the test owner before writing.

For `liteImport.js` group order, reuse `orderGroupNames` from `packages/core/src/timelineModel.js` (export or move it; keep unique export names).

### `packages/core/tests/*.test.js`
**Analog:** `packages/core/tests/dependencies.test.js` (node:test + `node:assert/strict`, as in `purity.test.js` L1-5).
```javascript
import { test } from 'node:test';
import assert from 'node:assert/strict';
```

### `packages/api/src/db/migrations/V14__groups_and_versions.sql` / `V15` (migration)

**Analogs:** `V13__tenant_policies.sql`, `V1__core_schema.sql`, `V3__audit_trigger.sql` (next free numbers are V14, V15; never edit applied ones).

RLS must go through the V13 readers (`rls-catalog.test.js` guard), L24-34:
```sql
ALTER POLICY org_isolation ON projects USING (org_id = app_current_org_id());
```
New table copies the sketch in RESEARCH (ENABLE + FORCE RLS, `CREATE POLICY org_isolation ... USING (org_id = app_current_org_id())`, `set_updated_at`, `audit_*` triggers using `trigger_set_updated_at()` and `audit_trigger_function()` from V1/V3).

Search-path pin MUST be re-applied if `audit_trigger_function` is replaced (V13 L63):
```sql
ALTER FUNCTION audit_trigger_function() SET search_path = public, pg_temp;
```
Backfill: distinct `(workspace_id, group_name)` into `groups`, `''` treated as NULL (D-15), then set `projects.group_id`.

### `packages/api/src/routes/changesets.js` (route, request-response)

**Analog:** `packages/api/src/routes/projects.js`

Header + imports (L1-7), default-export route plugin, shared preHandler (L33-34):
```javascript
export default async function projectsRoutes(fastify) {
  const commonPreHandler = [fastify.authenticate, fastify.setRequestContext];
```
Write route skeleton with params schema + editor role (L37-45):
```javascript
fastify.post('/workspaces/:workspaceId/projects', {
  preHandler: [...commonPreHandler, fastify.requireRole('editor')],
  schema: {
    params: {
      type: 'object',
      properties: { workspaceId: { type: 'string', format: 'uuid' } },
      required: ['workspaceId'],
    },
```
Workspace existence check, via `request.dbClient` only (L72-81):
```javascript
const client = request.dbClient;
const wsCheck = await client.query('SELECT id FROM workspaces WHERE id = $1', [workspaceId]);
if (wsCheck.rowCount === 0) {
  return reply.status(404).send({ error: 'Not Found', message: 'Workspace not found' });
}
```
Error body is always `{ error, message }` plus additive `code` (see `context.js` L134-138):
```javascript
return reply.status(409).send({ error: 'Conflict', message: '...', code: 'CONFLICT' });
```
Phase 3 differences: use `SELECT ... FROM workspaces WHERE id=$1 FOR UPDATE`; do NOT use a route body schema that coerces op payloads (Fastify default Ajv coerces and strips), validate ops in core; reply 4xx rolls the tenant tx back (`context.js` `finishTenantTx(request, reply.statusCode < 400)`, L213-216), but validate before writing. Map `23505` to 409 as in `projects.js` L111-118.

Register in `packages/api/src/server.js` next to the existing route registrations.

### `packages/api/src/routes/imports.js` (route, request-response)

**Analog:** `packages/api/src/routes/workspaces.js` POST `/workspaces` (L70-128): editor role, slug regex (L7), slug conflict check (L102-111), `INSERT INTO workspaces (...) VALUES (..., $5::jsonb, ...)` with `JSON.stringify` for JSONB columns (L112-125). Reuse that insert for D-17/D-18 (workflow_definition, entity_labels, dashboard_text, settings), then run the same engine write in the same tx. Add per-route `bodyLimit`.

### `packages/api/src/routes/workspaces.js` GET `/workspaces/:id/projects` (modify)

**Analog:** same file L265-348. Payload assembled as `{ workspace: workspacePayload, projects }` with dependencies grouped by `to_project_id` into `{ task, from?, to? }` (L313-320). Extend: `groups[{id,name,position,version}]`, per-project `group_id`, `version`, derived `group_name`, dependency `ORDER BY position` (L306-312 has no ORDER BY today), `settings.non_filterable_groups`. Keep `group_name` in the payload for `apiToRoadmap` and parity compatibility.

### `packages/api/src/services/changeEngine.js` (service, transactional CRUD)

**Analog:** no service layer exists yet (no `packages/api/src/services/`). Copy query style from `projects.js` (parameterized `client.query($1...)`, RETURNING lists L93-97) and the transaction contract from `plugins/context.js` header L1-23: handler runs on `request.dbClient` inside the per-request transaction; never `pool`. Service functions take `client` as an argument.

### `packages/api/src/services/liteImport/*` (no analog)

Use RESEARCH Pattern 4 and the acorn 8.19 `parse(source, { locations: true })` design. Only partial analog: `scripts/validate-config.mjs` L41-42 ajv options `new Ajv({ allErrors: true, validateFormats: false })`. Do NOT copy its `vm` sandbox (L9, L23-24). Malicious-fixture test is mandatory.

### `packages/api/tests/changesets.test.js` (test)

**Analog:** `packages/api/tests/projects.test.js` L1-67: imports `build` from `../src/server.js`, `node:test`, `node:assert/strict`; helpers `initTestAuth, signToken, bearer` from `./helpers/auth.js` and `requireDbEnv, uniq, createUser, createOrg, addMember, createWorkspace, cleanup, closePools` from `./helpers/db.js`; `before` creates editor and viewer members, `after` runs `cleanup({ orgIds, userIds })` and `closePools()`. Headers via `x-org-id`. Add viewer 403, cross-workspace id -> 404, stale version -> 409, cycle -> 422 cases. `tests/helpers/db.js` (`createProject`, cleanup table list incl. `groups`) needs the group_id change.

### `packages/api/tests/tenant-isolation.test.js` (modify)

**Analog:** same file. Every registered route needs a `SHAPES` entry (L211-235) and a `MATRIX` entry (L237+), enforced by the coverage test (L311-321). Add the four new routes, and delete the removed project write routes' entries (stale MATRIX entries fail).
```javascript
'DELETE /api/v1/projects/:projectId': () => ({ url: `/api/v1/projects/${fx.B1.id}` }),
```

### `packages/app/src/api/client.ts` (modify)

**Analog:** same file. `request<T>` (L131-169) throws `ApiError(res.status, message)` built from `{message,error}` (L154-163). Extend `ApiError` (L114-123) with optional `code` and `details`, and parse `code`/`errors` from the body. Add `postChangeSet(workspaceId, body)`, `previewLiteImport`, `confirmLiteImport` next to `createProject` (L200-210), then remove `createProject/updateProject/deleteProject`, `CreateProjectBody`. Style: 2 spaces, no semicolons, single quotes. DTOs as `interface` (L37-50, L78-81); extend `Project`/`ApiWorkspaceWithProjects` with `id`, `version`, `groups`.

### `packages/app/src/hooks/useChangeSet.ts` (hook)

**Analog:** `packages/app/src/hooks/useProjectMutations.ts` L1-14:
```typescript
export function useCreateProject(workspaceId: string) {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateProjectBody) => api.createProject(workspaceId, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'projects'] })
    },
  })
}
```
Keep the query key `['workspace', workspaceId, 'projects']`. Drag adds `onMutate`/`setQueryData` snapshot and `onError` restore. Per CLAUDE.md no local try/catch around `mutateAsync`; surface `ApiError` via mutation state. Role gate from `useRole().can('editor')` (`hooks/useRole.ts` L14-21).

### `packages/app/src/components/edit/DeliverablePanel.tsx`, `GroupsDialog`, `ConfirmDialog`, `ImportDialog` (components)

**Analog:** `packages/app/src/components/projects/ProjectFormModal.tsx` (and `ProjectsDialog.tsx`, `DeleteProjectModal.tsx`): native `<dialog>` open/close effect (L59-68), form reset on open (L70-79, with the eslint-style comment about mutation objects), autofocus (L81-86), backdrop click (L88-90), `FormValues` + `projectToForm` mapping (L12-42). Differences: blank group becomes `null` not `''` (D-15), Save builds ops + `expected` (one change set, D-03), conflict banner on 409 `CONFLICT` (D-11). `ProjectModals.test.tsx` is the test analog (replace it).

### `packages/app/src/components/layout/SaasHeader.tsx` (modify)

**Analog:** same file. Reuse `PRIMARY_BUTTON`/`SECONDARY_BUTTON` constants (L25-28), editor gating (L73-77):
```tsx
{can('editor') && (
  <button type="button" className={PRIMARY_BUTTON} disabled={!hasWorkspace} onClick={() => setAddOpen(true)}>
```
Keep `relative z-[110]` stacking context (header comment L1-7). Add Add deliverable / Add group / Import Lite config for editors; "View only" badge for viewers. Update `SaasHeader.test.tsx`.

### `packages/app/src/components/lite/LiteTimelineGrid.tsx` (modify)

**Analog:** same file `activatable()` (L20-31) gives `role=button`, `tabIndex`, Enter/Space. Wire editor-only row-name and bar clicks the same way, passing props like `onToggleGroup`/`onToggleGraph` (L13-17). Add behavior only: no markup change (D-01), `data-editable` attribute only when the viewer role allows it; parity suite must stay green. The row name is `.source-name-text` inside `.source-name` (L86-110).

### Config / CI (modify)
- `packages/api/package.json`: add `"@roadmapsnap/core": "*"`, `acorn`, `ajv` (same form as `packages/app`).
- `packages/api/Dockerfile`, `.dockerignore`, `.github/workflows/api-ci.yml`, `parity.yml`: per RESEARCH Pitfall 1 (ship `packages/core/src` and `schema/config.schema.json`; add path filters). `tests/guards/ci-config.test.js` forbids path filters on `ci.yml` and `parity.yml` only for those names.

## Shared Patterns

### Tenant request lifecycle and role gate
**Source:** `packages/api/src/routes/projects.js` L33-45, `plugins/context.js` L213-216
**Apply to:** `changesets.js`, `imports.js`, extended GET
`preHandler: [fastify.authenticate, fastify.setRequestContext, fastify.requireRole('editor')]`; DB access only through `request.dbClient`.

### Error body
**Source:** `packages/api/src/routes/projects.js` L80, L113-116; `context.js` L134-138
**Apply to:** all new API responses
`{ error: <reason phrase>, message, code? }`; 4xx via `reply.status(n).send(...)`; add `code` (`CONFLICT`, `CYCLE`, `DUPLICATE_NAME`, ...) and 422 `errors[]`.

### Link validation
**Source:** `packages/api/src/lib/links.js` (`isHttpUrl`), core `safeHttpUrl` in `markup.js`
**Apply to:** `task.create/update` link in `applyOps` (core owns it; API reuses core result).

### Core purity and barrel guards
**Source:** `packages/core/tests/purity.test.js`
**Apply to:** every new core module (flat dir, `EXPECTED_MODULES`, unique export names).

### App style and role gating
**Source:** `hooks/useRole.ts`, `hooks/useProjectMutations.ts`
**Apply to:** all app files: 2 spaces, no semicolons, single quotes, strict TS (`noUnusedLocals`/`noUnusedParameters`), `import type`, relative imports.

## No Analog Found

| File | Role | Data Flow | Reason |
|---|---|---|---|
| `packages/api/src/services/liteImport/*` | service | transform | No acorn use anywhere; `scripts/validate-config.mjs` uses `vm`, which is forbidden here |
| `packages/api/src/services/changeEngine.js` | service | transactional CRUD | No `services/` layer yet; build from `projects.js` queries + context tx contract |
| `components/edit/DependencyPicker.tsx` | component | event-driven | No combobox exists; hand-written per UI-SPEC |
| `components/edit/UndoToast.tsx`, `DragTooltip.tsx` | component | event-driven | No toast or portal in the app; Popover API per UI-SPEC |
| `hooks/useMilestoneDrag.ts` | hook | event-driven | No pointer-drag code; `useDocumentClick.ts` is the nearest listener-hook style |

## Metadata

**Analog search scope:** `packages/core/src`, `packages/core/tests`, `packages/api/src`, `packages/api/tests`, `packages/app/src`, `scripts`, `tests/helpers`
**Pattern extraction date:** 2026-11-28
**Tracked-source gate:** all analog paths came from `git ls-files`; no `.gsd` mirror paths are used.
