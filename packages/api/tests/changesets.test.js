/**
 * POST /api/v1/workspaces/:workspaceId/changesets: the change engine end to end (route, tenant
 * transaction, workspace lock, core applyOps, writes, version bumps, audit stamping).
 * Database state is read through the admin pool, never through a GET route.
 */

import { build } from '../src/server.js';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { initTestAuth, signToken, bearer } from './helpers/auth.js';
import {
  requireDbEnv,
  adminPool,
  uniq,
  createUser,
  createOrg,
  addMember,
  createWorkspace,
  createProject,
  createMilestone,
  cleanup,
  closePools,
} from './helpers/db.js';

const WORKFLOW = [
  { type: 'state', key: 'NS', short: 'NS', title: 'Not Started' },
  { type: 'milestone', key: 'START', short: 'GO', title: 'Start' },
  { type: 'state', key: 'S1', short: 'S1', title: 'Phase 1' },
  { type: 'milestone', key: 'M1', short: 'M1', title: 'Dev Complete' },
  { type: 'state', key: 'S2', short: 'S2', title: 'Phase 2' },
  { type: 'milestone', key: 'M2', short: 'M2', title: 'Deployed' },
  { type: 'state', key: 'S3', short: 'S3', title: 'Done' },
];

let app;
const fx = {};
const editor = { sub: uniq('cs-editor') };
editor.email = `${editor.sub}@example.com`;
const viewer = { sub: uniq('cs-viewer') };
viewer.email = `${viewer.sub}@example.com`;

async function headers(who, orgId = fx.org.id) {
  const token = await signToken({ sub: who.sub, email: who.email });
  return { ...bearer(token), 'x-org-id': orgId };
}

async function post(who, body, workspaceId = fx.ws.id) {
  return app.inject({
    method: 'POST',
    url: `/api/v1/workspaces/${workspaceId}/changesets`,
    headers: await headers(who),
    payload: body,
  });
}

async function newWorkspace(settings = {}) {
  const ws = await createWorkspace(fx.org.id, editor.id, { name: 'CS WS', slug: uniq('cs-ws') });
  await adminPool().query(
    'UPDATE workspaces SET workflow_definition = $2::jsonb, settings = $3::jsonb WHERE id = $1',
    [ws.id, JSON.stringify(WORKFLOW), JSON.stringify(settings)]
  );
  return ws;
}

async function projectRow(id) {
  const res = await adminPool().query('SELECT * FROM projects WHERE id = $1', [id]);
  return res.rows[0] ?? null;
}

async function milestoneDate(projectId, key) {
  const res = await adminPool().query(
    'SELECT planned_date FROM milestones WHERE project_id = $1 AND milestone_key = $2',
    [projectId, key]
  );
  return res.rowCount === 0 ? undefined : res.rows[0].planned_date;
}

before(async () => {
  requireDbEnv();
  await initTestAuth();
  Object.assign(editor, await createUser({ sub: editor.sub, email: editor.email, name: 'CS Editor' }));
  Object.assign(viewer, await createUser({ sub: viewer.sub, email: viewer.email, name: 'CS Viewer' }));
  fx.org = await createOrg({ name: 'Changeset Org', slug: uniq('cs-org') });
  await addMember(fx.org.id, editor.id, 'editor');
  await addMember(fx.org.id, viewer.id, 'viewer');
  fx.ws = await newWorkspace();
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

// --- Tracer: an editor's milestone change set is saved, versioned and audited ------------------

test('editor milestone.set: 200, date saved, version 2, audit rows carry the change set id', async () => {
  const project = await createProject(fx.org.id, fx.ws.id, { name: uniq('tracer') });
  await createMilestone(fx.org.id, project.id, 'M1', '2026-04-15');

  const res = await post(editor, {
    ops: [{ op: 'milestone.set', task: project.id, key: 'M1', date: '2026-05-20' }],
    expected: { [project.id]: 1 },
  });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json();
  assert.equal(body.versions[project.id], 2);
  assert.ok(body.changeSetId);
  assert.ok(body.inverse && Array.isArray(body.inverse.ops));
  assert.ok(Array.isArray(body.warnings));

  assert.equal(await milestoneDate(project.id, 'M1'), '2026-05-20');
  assert.equal((await projectRow(project.id)).version, 2);

  const audit = await adminPool().query(
    `SELECT metadata->>'change_set_id' AS change_set_id FROM audit_events
      WHERE org_id = $1 AND entity_type = 'milestones' AND metadata->>'change_set_id' = $2`,
    [fx.org.id, body.changeSetId]
  );
  assert.ok(audit.rowCount >= 1, 'a milestones audit row must carry the response changeSetId');
});

test('viewer posting a change set: 403 and nothing changes', async () => {
  const project = await createProject(fx.org.id, fx.ws.id, { name: uniq('viewer-target') });
  await createMilestone(fx.org.id, project.id, 'M1', '2026-04-15');

  const res = await post(viewer, {
    ops: [{ op: 'milestone.set', task: project.id, key: 'M1', date: '2026-05-20' }],
    expected: { [project.id]: 1 },
  });
  assert.equal(res.statusCode, 403);
  assert.equal(await milestoneDate(project.id, 'M1'), '2026-04-15');
  assert.equal((await projectRow(project.id)).version, 1);
});
