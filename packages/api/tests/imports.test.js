/**
 * Lite import endpoints (IMP-01, IMP-02, D-17, D-20): POST /api/v1/imports/lite/preview and POST /api/v1/imports/lite.
 * The uploaded text is read as data and never executed. Database state is read through the admin pool or the
 * workspace GET, never through the import routes themselves.
 */

import { build } from '../src/server.js';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initTestAuth, signToken, bearer } from './helpers/auth.js';
import { apiToRoadmap } from '@roadmapsnap/core';
import { minimalConfig } from '../../../tests/fixtures/config.minimal.js';
import { complexConfig, complexConfigNonFilterable } from '../../../tests/fixtures/config.complex.js';
import {
  requireDbEnv,
  adminPool,
  uniq,
  createUser,
  createOrg,
  addMember,
  createWorkspace,
  cleanup,
  closePools,
} from './helpers/db.js';

const CONFIG_BASE_URL = new URL('../../../js/config_base.js', import.meta.url);
const configBaseSource = readFileSync(fileURLToPath(CONFIG_BASE_URL), 'utf8');

let app;
const fx = {};
const editor = { sub: uniq('imp-editor') };
editor.email = `${editor.sub}@example.com`;
const viewer = { sub: uniq('imp-viewer') };
viewer.email = `${viewer.sub}@example.com`;

async function post(who, url, body, orgId = fx.org.id) {
  const token = await signToken({ sub: who.sub, email: who.email });
  return app.inject({
    method: 'POST',
    url,
    headers: { ...bearer(token), 'x-org-id': orgId },
    payload: body,
  });
}

const preview = (who, body) => post(who, '/api/v1/imports/lite/preview', body);

before(async () => {
  requireDbEnv();
  await initTestAuth();
  Object.assign(editor, await createUser({ sub: editor.sub, email: editor.email, name: 'Import Editor' }));
  Object.assign(viewer, await createUser({ sub: viewer.sub, email: viewer.email, name: 'Import Viewer' }));
  fx.org = await createOrg({ name: 'Import Org', slug: uniq('imp-org') });
  await addMember(fx.org.id, editor.id, 'editor');
  await addMember(fx.org.id, viewer.id, 'viewer');
  app = await build();
  await app.ready();
});

after(async () => {
  if (app) await app.close();
  await cleanup({
    orgIds: [fx.org?.id].filter(Boolean),
    userIds: [editor.id, viewer.id].filter(Boolean),
  });
  await closePools();
});

// --- Tracer: js/config_base.js is read as data and previewed ----------------------------------

test('preview of js/config_base.js answers 200 with no errors, its counts, its projects in order and its title as the name', async () => {
  const res = await preview(editor, { filename: 'config_base.js', source: configBaseSource });
  assert.equal(res.statusCode, 200, res.body);
  const { preview: payload, report, suggestedName } = res.json();
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.counts, { deliverables: 10, groups: 2, dependencies: 0 });
  assert.equal(suggestedName, 'Project Roadmap Dashboard');
  assert.ok(payload, 'a preview payload is returned when there are no errors');
  assert.equal(payload.projects.length, 10);
  assert.deepEqual(
    payload.projects.map((p) => p.name),
    Array.from({ length: 10 }, (_, i) => `Deliverable ${i + 1}`)
  );
  assert.deepEqual(payload.groups.map((g) => g.name), ['Team A', 'Team B']);
});

test('a viewer gets 403 from the preview route', async () => {
  const res = await preview(viewer, { filename: 'config_base.js', source: configBaseSource });
  assert.equal(res.statusCode, 403);
  assert.equal(res.json().message, 'Insufficient permissions');
});

// --- Confirm: a new workspace in one transaction (D-17), saved data equals the preview (IMP-02) ----

const confirm = (who, body, orgId) => post(who, '/api/v1/imports/lite', body, orgId);

const asSource = (config) => `const CONFIG = ${JSON.stringify(config)};`;

async function getSnapshot(who, workspaceId) {
  const token = await signToken({ sub: who.sub, email: who.email });
  const res = await app.inject({
    method: 'GET',
    url: `/api/v1/workspaces/${workspaceId}/projects`,
    headers: { ...bearer(token), 'x-org-id': fx.org.id },
  });
  assert.equal(res.statusCode, 200, res.body);
  return res.json();
}

/** Replaces every group and project id by its name and drops the workspace id and name, so two payloads compare. */
function moduloIds(payload) {
  const names = new Map([
    ...payload.groups.map((g) => [g.id, `group:${g.name}`]),
    ...payload.projects.map((p) => [p.id, `project:${p.name}`]),
  ]);
  const sub = (id) => (id == null ? id : (names.get(id) ?? `unknown:${id}`));
  const { id: _id, name: _name, ...workspace } = payload.workspace;
  return {
    workspace,
    groups: payload.groups.map((g) => ({ ...g, id: sub(g.id) })),
    projects: payload.projects.map((p) => ({
      ...p,
      id: sub(p.id),
      group_id: sub(p.group_id),
      dependencies: p.dependencies.map((d) => ({ ...d, task_id: sub(d.task_id) })),
    })),
  };
}

async function workspaceCount() {
  const res = await adminPool().query('SELECT count(*)::int AS n FROM workspaces WHERE org_id = $1', [fx.org.id]);
  return res.rows[0].n;
}

const CASES = [
  ['js/config_base.js', configBaseSource, 'config_base.js', { TODAY: '18/02/2026' }],
  ['the minimal fixture', asSource(minimalConfig), 'minimal.js', minimalConfig.TIMELINE],
  ['the complex fixture', asSource(complexConfig), 'complex.js', complexConfig.TIMELINE],
];

for (const [label, source, filename, timeline] of CASES) {
  test(`confirm of ${label} answers 201 and the saved workspace equals the preview`, async () => {
    const previewRes = await preview(editor, { filename, source });
    assert.equal(previewRes.statusCode, 200, previewRes.body);
    const { preview: payload, report, suggestedName } = previewRes.json();
    assert.deepEqual(report.errors, [], `${label} must preview without errors`);

    const res = await confirm(editor, { name: suggestedName || 'Imported', filename, source });
    assert.equal(res.statusCode, 201, res.body);
    const { workspace } = res.json();
    assert.deepEqual(Object.keys(workspace).sort(), ['id', 'name', 'slug']);

    const saved = await getSnapshot(editor, workspace.id);
    assert.deepEqual(moduloIds(saved), moduloIds(payload), 'saved payload equals the preview modulo ids');
    const today = timeline.TODAY;
    assert.deepEqual(
      apiToRoadmap(saved, { today }),
      apiToRoadmap(payload, { today }),
      'apiToRoadmap of the saved payload equals apiToRoadmap of the preview'
    );
    assert.equal(saved.projects.length, report.counts.deliverables);
  });
}

test('the stored settings hold start_month, end_month and non_filterable_groups and never today; group positions match the preview', async () => {
  const source = asSource(complexConfigNonFilterable);
  const previewRes = await preview(editor, { filename: 'complex.js', source });
  const res = await confirm(editor, { name: 'Settings check', filename: 'complex.js', source });
  assert.equal(res.statusCode, 201, res.body);
  const row = await adminPool().query('SELECT settings FROM workspaces WHERE id = $1', [res.json().workspace.id]);
  const settings = row.rows[0].settings;
  assert.equal(settings.start_month, complexConfigNonFilterable.TIMELINE.START_MONTH);
  assert.equal(settings.end_month, complexConfigNonFilterable.TIMELINE.END_MONTH);
  assert.deepEqual(settings.non_filterable_groups, ['Ops']);
  assert.ok(!('today' in settings) && !('TODAY' in settings), 'today is never stored');
  const saved = await getSnapshot(editor, res.json().workspace.id);
  assert.deepEqual(
    saved.groups.map((g) => [g.name, g.position]),
    previewRes.json().preview.groups.map((g) => [g.name, g.position])
  );
});

test('importing the same file twice creates two workspaces with different slugs and never touches an existing one (D-17)', async () => {
  const existing = await createWorkspace(fx.org.id, editor.id, { name: 'Already here', slug: uniq('already') });
  await adminPool().query(
    `INSERT INTO projects (org_id, workspace_id, name) VALUES ($1, $2, 'Keep me')`,
    [fx.org.id, existing.id]
  );
  const before = await getSnapshot(editor, existing.id);

  const source = asSource(minimalConfig);
  const first = await confirm(editor, { name: 'Twice', filename: 'minimal.js', source });
  const second = await confirm(editor, { name: 'Twice', filename: 'minimal.js', source });
  assert.equal(first.statusCode, 201, first.body);
  assert.equal(second.statusCode, 201, second.body);
  assert.notEqual(first.json().workspace.id, second.json().workspace.id);
  assert.notEqual(first.json().workspace.slug, second.json().workspace.slug);
  assert.match(first.json().workspace.slug, /^twice-[0-9a-f]{6}$/);

  assert.deepEqual(await getSnapshot(editor, existing.id), before, 'an existing workspace is unchanged by an import');
});

test('a confirm whose source has a blocking error answers 422 IMPORT_INVALID and creates no workspace', async () => {
  const count = await workspaceCount();
  const bad = { ...minimalConfig, DELIVERABLES: [...minimalConfig.DELIVERABLES, { ...minimalConfig.DELIVERABLES[0] }] };
  const res = await confirm(editor, { name: 'Broken', filename: 'broken.js', source: asSource(bad) });
  assert.equal(res.statusCode, 422, res.body);
  assert.equal(res.json().code, 'IMPORT_INVALID');
  assert.equal(res.json().error, 'Unprocessable Entity');
  assert.ok(res.json().errors.length >= 1);
  assert.equal(await workspaceCount(), count);

  const hostile = await confirm(editor, { name: 'Hostile', filename: 'x.js', source: 'process.exit(1);\nconst CONFIG = {};' });
  assert.equal(hostile.statusCode, 422);
  assert.equal(hostile.json().code, 'IMPORT_INVALID');
  assert.equal(await workspaceCount(), count);

  const wrongType = await confirm(editor, { name: 'Json', filename: 'config.json', source: asSource(minimalConfig) });
  assert.equal(wrongType.statusCode, 422);
  assert.equal(wrongType.json().errors[0].code, 'WRONG_TYPE');
  assert.equal(await workspaceCount(), count);
});

function manyDeliverables(count) {
  return {
    ...minimalConfig,
    DELIVERABLES: Array.from({ length: count }, (_, i) => ({
      name: `Bulk ${i}`,
      atRisk: false,
      showInTimeline: true,
      milestones: { START: '01/02/2026' },
    })),
  };
}

test('v1 keeps the 500-op cap: 500 ops import, 501 are refused with the TOO_LARGE message and no workspace', async () => {
  const ok = await confirm(editor, { name: 'Exactly 500', filename: 'bulk.js', source: asSource(manyDeliverables(500)) });
  assert.equal(ok.statusCode, 201, ok.body);
  assert.equal((await getSnapshot(editor, ok.json().workspace.id)).projects.length, 500);

  const count = await workspaceCount();
  const res = await confirm(editor, { name: '501', filename: 'bulk.js', source: asSource(manyDeliverables(501)) });
  assert.equal(res.statusCode, 422, res.body);
  const body = res.json();
  assert.equal(body.code, 'IMPORT_INVALID');
  const entry = body.errors.find((e) => e.code === 'TOO_LARGE');
  assert.ok(entry, 'the blocking TOO_LARGE entry is in errors');
  assert.match(entry.message, /501/);
  assert.match(entry.message, /500/);
  assert.equal(body.message, entry.message, 'the response message is the TOO_LARGE text, not a generic one');
  assert.equal(await workspaceCount(), count, 'no workspace row survives a refused import');
});

test('two parallel confirms of one file both answer 201 with distinct slugs; two parallel previews both answer 200', async () => {
  const source = asSource(minimalConfig);
  const [a, b] = await Promise.all([
    confirm(editor, { name: 'Parallel', filename: 'minimal.js', source }),
    confirm(editor, { name: 'Parallel', filename: 'minimal.js', source }),
  ]);
  assert.equal(a.statusCode, 201, a.body);
  assert.equal(b.statusCode, 201, b.body);
  assert.notEqual(a.json().workspace.slug, b.json().workspace.slug);
  assert.notEqual(a.json().workspace.id, b.json().workspace.id);

  const [p, q] = await Promise.all([
    preview(editor, { filename: 'minimal.js', source }),
    preview(editor, { filename: 'complex.js', source: asSource(complexConfig) }),
  ]);
  assert.equal(p.statusCode, 200);
  assert.equal(q.statusCode, 200);
  assert.equal(p.json().report.counts.deliverables, minimalConfig.DELIVERABLES.length);
  assert.equal(q.json().report.counts.deliverables, complexConfig.DELIVERABLES.length);
});

test('a viewer gets 403 from confirm and no workspace is created', async () => {
  const count = await workspaceCount();
  const res = await confirm(viewer, { name: 'Nope', filename: 'minimal.js', source: asSource(minimalConfig) });
  assert.equal(res.statusCode, 403);
  assert.equal(res.json().message, 'Insufficient permissions');
  assert.equal(await workspaceCount(), count);
});

test('a client-sent model is never accepted: confirm builds the workspace from the source alone', async () => {
  const forged = {
    workspace: { workflow_definition: [], entity_labels: {}, dashboard_text: {}, settings: {} },
    groups: [],
    projects: [{ id: 'x', name: 'Forged', milestones: {}, dependencies: [], tags: [] }],
  };
  const res = await confirm(editor, {
    name: 'Forgery',
    filename: 'minimal.js',
    source: asSource(minimalConfig),
    model: forged,
    ops: [{ op: 'task.create', name: 'Forged' }],
    preview: forged,
  });
  assert.equal(res.statusCode, 201, res.body);
  const saved = await getSnapshot(editor, res.json().workspace.id);
  assert.ok(!saved.projects.some((p) => p.name === 'Forged'));
  assert.equal(saved.projects.length, minimalConfig.DELIVERABLES.length);
});

test('a blank or oversized name is a 400 and creates nothing', async () => {
  const count = await workspaceCount();
  const source = asSource(minimalConfig);
  assert.equal((await confirm(editor, { name: '   ', filename: 'minimal.js', source })).statusCode, 400);
  assert.equal((await confirm(editor, { name: 'x'.repeat(201), filename: 'minimal.js', source })).statusCode, 400);
  assert.equal((await confirm(editor, { filename: 'minimal.js', source })).statusCode, 400);
  assert.equal(await workspaceCount(), count);
});

test('a name with no letters still gets a valid slug', async () => {
  const res = await confirm(editor, { name: '!!! ???', filename: 'minimal.js', source: asSource(minimalConfig) });
  assert.equal(res.statusCode, 201, res.body);
  assert.match(res.json().workspace.slug, /^workspace-[0-9a-f]{6}$/);
});

test('a confirm over 512 KiB answers 413', async () => {
  const res = await confirm(editor, { name: 'Big', filename: 'big.js', source: `const CONFIG = { A: "${'x'.repeat(530 * 1024)}" };` });
  assert.equal(res.statusCode, 413);
});
