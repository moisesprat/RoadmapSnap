/**
 * POST /api/v1/workspaces/:workspaceId/changesets: the change engine end to end (route, tenant
 * transaction, workspace lock, core applyOps, writes, version bumps, audit stamping).
 * Database state is read through the admin pool, never through a GET route.
 */

import { build } from '../src/server.js';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { initTestAuth, signToken, bearer } from './helpers/auth.js';
import Ajv from 'ajv';
import { OP_TYPES, OPS_JSON_SCHEMA, validateOps } from '@roadmapsnap/core';
import {
  requireDbEnv,
  adminPool,
  uniq,
  createUser,
  createOrg,
  addMember,
  createWorkspace,
  createGroup,
  createProject,
  createMilestone,
  createDependency,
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
const fx = { extraUserIds: [] };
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
    userIds: [editor.id, viewer.id, ...fx.extraUserIds].filter(Boolean),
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

// --- Task 2: conflicts, concurrency, scoping, deliverable ops and undo --------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function auditCount(entityId) {
  const res = await adminPool().query('SELECT count(*)::int AS n FROM audit_events WHERE entity_id = $1', [entityId]);
  return res.rows[0].n;
}

async function countProjects(workspaceId, name) {
  const res = await adminPool().query(
    'SELECT count(*)::int AS n FROM projects WHERE workspace_id = $1 AND name = $2',
    [workspaceId, name]
  );
  return res.rows[0].n;
}

test('stale expected version: 409 CONFLICT with conflicts[0].id and no rows or audit rows change', async () => {
  const project = await createProject(fx.org.id, fx.ws.id, { name: uniq('stale') });
  await createMilestone(fx.org.id, project.id, 'M1', '2026-04-15');
  const first = await post(editor, {
    ops: [{ op: 'milestone.set', task: project.id, key: 'M1', date: '2026-05-01' }],
    expected: { [project.id]: 1 },
  });
  assert.equal(first.statusCode, 200, first.body);
  const auditBefore = await auditCount(project.id);

  const res = await post(editor, {
    ops: [{ op: 'milestone.set', task: project.id, key: 'M1', date: '2026-06-01' }],
    expected: { [project.id]: 1 },
  });
  assert.equal(res.statusCode, 409);
  const body = res.json();
  assert.equal(body.code, 'CONFLICT');
  assert.equal(body.error, 'Conflict');
  assert.equal(typeof body.message, 'string');
  assert.equal(body.conflicts[0].id, project.id);
  assert.equal(await milestoneDate(project.id, 'M1'), '2026-05-01');
  assert.equal((await projectRow(project.id)).version, 2);
  assert.equal(await auditCount(project.id), auditBefore);
});

test('a missing expected entry: 422 MISSING_VERSION', async () => {
  const project = await createProject(fx.org.id, fx.ws.id, { name: uniq('missing') });
  const res = await post(editor, {
    ops: [{ op: 'milestone.set', task: project.id, key: 'M1', date: '2026-05-01' }],
    expected: {},
  });
  assert.equal(res.statusCode, 422);
  assert.equal(res.json().code, 'MISSING_VERSION');
  assert.equal(await milestoneDate(project.id, 'M1'), undefined);
});

test('two parallel change sets on one deliverable: exactly one 200, one 409, version rises by one', async () => {
  const project = await createProject(fx.org.id, fx.ws.id, { name: uniq('parallel') });
  await createMilestone(fx.org.id, project.id, 'M1', '2026-04-15');
  const send = (date) =>
    post(editor, {
      ops: [{ op: 'milestone.set', task: project.id, key: 'M1', date }],
      expected: { [project.id]: 1 },
    });
  const results = await Promise.all([send('2026-07-01'), send('2026-08-01')]);
  const codes = results.map((r) => r.statusCode).sort();
  assert.deepEqual(codes, [200, 409]);
  assert.equal((await projectRow(project.id)).version, 2);
  const winner = results.find((r) => r.statusCode === 200);
  assert.equal(winner.json().versions[project.id], 2);
});

test('D-10: the engine takes the workspace row lock, so a change set waits for a concurrent lock holder', async () => {
  const project = await createProject(fx.org.id, fx.ws.id, { name: uniq('locked') });
  await createMilestone(fx.org.id, project.id, 'M1', '2026-04-15');
  const holder = await adminPool().connect();
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT id FROM workspaces WHERE id = $1 FOR UPDATE', [fx.ws.id]);
    const pending = post(editor, {
      ops: [{ op: 'milestone.set', task: project.id, key: 'M1', date: '2026-05-01' }],
      expected: { [project.id]: 1 },
    });
    const outcome = await Promise.race([pending, new Promise((resolve) => setTimeout(() => resolve('waiting'), 300))]);
    assert.equal(outcome, 'waiting', 'the change set must block on the workspace row lock');
    assert.equal(await milestoneDate(project.id, 'M1'), '2026-04-15');
    await holder.query('COMMIT');
    const res = await pending;
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(await milestoneDate(project.id, 'M1'), '2026-05-01');
  } finally {
    await holder.query('ROLLBACK').catch(() => {});
    holder.release();
  }
});

test('a deliverable id from a second workspace of the same org: 404 NOT_FOUND and nothing changes', async () => {
  const other = await newWorkspace();
  const sibling = await createProject(fx.org.id, other.id, { name: uniq('sibling') });
  await createMilestone(fx.org.id, sibling.id, 'M1', '2026-04-15');
  const res = await post(editor, {
    ops: [{ op: 'milestone.set', task: sibling.id, key: 'M1', date: '2026-05-01' }],
    expected: { [sibling.id]: 1 },
  });
  assert.equal(res.statusCode, 404);
  assert.equal(res.json().code, 'NOT_FOUND');
  assert.equal(await milestoneDate(sibling.id, 'M1'), '2026-04-15');
  assert.equal((await projectRow(sibling.id)).version, 1);
});

test('a workspace that does not exist: 404 NOT_FOUND', async () => {
  const res = await post(
    editor,
    { ops: [{ op: 'milestone.set', task: '00000000-0000-4000-8000-000000000001', key: 'M1', date: null }] },
    '00000000-0000-4000-8000-0000000000aa'
  );
  assert.equal(res.statusCode, 404);
  assert.equal(res.json().code, 'NOT_FOUND');
});

test('task.create: ref maps to a UUID, rows and milestones exist; replaying the body is 422 DUPLICATE_NAME', async () => {
  const ws = await newWorkspace();
  await createProject(fx.org.id, ws.id, { name: uniq('existing') });
  const before = await adminPool().query('SELECT COALESCE(MAX(display_order), 0) AS m FROM projects WHERE workspace_id = $1', [ws.id]);
  const name = uniq('created');
  const body = {
    ops: [
      {
        op: 'task.create',
        ref: 't1',
        name,
        tags: ['alpha', 'beta'],
        atRisk: true,
        link: 'https://example.com/t1',
        milestones: { START: '2026-02-01', M1: '2026-03-01' },
      },
    ],
  };
  const res = await post(editor, body, ws.id);
  assert.equal(res.statusCode, 200, res.body);
  const out = res.json();
  assert.match(out.created.t1, UUID);
  assert.equal(out.versions[out.created.t1], 1);

  const row = await projectRow(out.created.t1);
  assert.equal(row.name, name);
  assert.equal(row.workspace_id, ws.id);
  assert.equal(row.org_id, fx.org.id);
  assert.equal(row.version, 1);
  assert.equal(row.at_risk, true);
  assert.deepEqual(row.tags, ['alpha', 'beta']);
  assert.equal(row.external_link, 'https://example.com/t1');
  assert.equal(row.display_order, before.rows[0].m + 1);
  assert.equal(await milestoneDate(row.id, 'START'), '2026-02-01');
  assert.equal(await milestoneDate(row.id, 'M1'), '2026-03-01');

  const replay = await post(editor, body, ws.id);
  assert.equal(replay.statusCode, 422);
  assert.equal(replay.json().code, 'DUPLICATE_NAME');
  assert.equal(await countProjects(ws.id, name), 1);
});

test('replaying a task.update with the old expected version: 409', async () => {
  const project = await createProject(fx.org.id, fx.ws.id, { name: uniq('replay') });
  const body = {
    ops: [{ op: 'task.update', id: project.id, patch: { atRisk: true } }],
    expected: { [project.id]: 1 },
  };
  assert.equal((await post(editor, body)).statusCode, 200);
  const again = await post(editor, body);
  assert.equal(again.statusCode, 409);
  assert.equal(again.json().code, 'CONFLICT');
});

test('task.update persists name, flags, tags, link and group null (D-15)', async () => {
  const group = await createGroup(fx.org.id, fx.ws.id, { name: uniq('grp'), position: 0 });
  const project = await createProject(fx.org.id, fx.ws.id, { name: uniq('upd'), groupId: group.id });
  const newName = uniq('renamed');
  const res = await post(editor, {
    ops: [
      {
        op: 'task.update',
        id: project.id,
        patch: {
          name: newName,
          group: null,
          atRisk: true,
          descoped: true,
          showInTimeline: false,
          tags: ['x', 'y'],
          link: 'https://example.com/upd',
        },
      },
    ],
    expected: { [project.id]: 1 },
  });
  assert.equal(res.statusCode, 200, res.body);
  const row = await projectRow(project.id);
  assert.equal(row.name, newName);
  assert.equal(row.group_id, null);
  assert.equal(row.at_risk, true);
  assert.equal(row.descoped, true);
  assert.equal(row.show_in_timeline, false);
  assert.deepEqual(row.tags, ['x', 'y']);
  assert.equal(row.external_link, 'https://example.com/upd');
  assert.equal(row.version, 2);
});

test('task.delete removes the project, its milestones and its inbound and outbound edges', async () => {
  const ws = await newWorkspace();
  const blocker = await createProject(fx.org.id, ws.id, { name: uniq('blocker') });
  const target = await createProject(fx.org.id, ws.id, { name: uniq('target') });
  const blocked = await createProject(fx.org.id, ws.id, { name: uniq('blocked') });
  await createMilestone(fx.org.id, target.id, 'START', '2026-02-01');
  await createMilestone(fx.org.id, target.id, 'M1', '2026-03-01');
  await createDependency(fx.org.id, blocker.id, target.id);
  await createDependency(fx.org.id, target.id, blocked.id);

  const res = await post(editor, {
    ops: [{ op: 'task.delete', id: target.id }],
    expected: { [target.id]: 1 },
  }, ws.id);
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(await projectRow(target.id), null);
  const milestones = await adminPool().query('SELECT count(*)::int AS n FROM milestones WHERE project_id = $1', [target.id]);
  assert.equal(milestones.rows[0].n, 0);
  const edges = await adminPool().query(
    'SELECT count(*)::int AS n FROM dependencies WHERE from_project_id = $1 OR to_project_id = $1',
    [target.id]
  );
  assert.equal(edges.rows[0].n, 0);
  // The blocked deliverable lost an edge, so its version moves; the blocker is untouched.
  assert.equal((await projectRow(blocked.id)).version, 2);
  assert.equal((await projectRow(blocker.id)).version, 1);
});

test('the inverse of a delete, posted back, recreates the deliverable with a new id and its milestones', async () => {
  const ws = await newWorkspace();
  const target = await createProject(fx.org.id, ws.id, { name: uniq('undo') });
  await adminPool().query('UPDATE projects SET tags = $2, at_risk = true WHERE id = $1', [target.id, ['t1', 't2']]);
  await createMilestone(fx.org.id, target.id, 'START', '2026-02-01');
  await createMilestone(fx.org.id, target.id, 'M2', '2026-06-01');

  const del = await post(editor, { ops: [{ op: 'task.delete', id: target.id }], expected: { [target.id]: 1 } }, ws.id);
  assert.equal(del.statusCode, 200, del.body);
  assert.equal(await countProjects(ws.id, target.name), 0);

  const undo = await post(editor, del.json().inverse, ws.id);
  assert.equal(undo.statusCode, 200, undo.body);
  const restoredId = Object.values(undo.json().created)[0];
  assert.match(restoredId, UUID);
  assert.notEqual(restoredId, target.id);
  const row = await projectRow(restoredId);
  assert.equal(row.name, target.name);
  assert.equal(row.at_risk, true);
  assert.deepEqual(row.tags, ['t1', 't2']);
  assert.equal(await milestoneDate(restoredId, 'START'), '2026-02-01');
  assert.equal(await milestoneDate(restoredId, 'M2'), '2026-06-01');
});

test('rule violations answer 422 and write nothing: INVALID_DATE and empty ops', async () => {
  const project = await createProject(fx.org.id, fx.ws.id, { name: uniq('invalid') });
  await createMilestone(fx.org.id, project.id, 'M1', '2026-04-15');
  const badDate = await post(editor, {
    ops: [{ op: 'milestone.set', task: project.id, key: 'M1', date: '2101-01-01' }],
    expected: { [project.id]: 1 },
  });
  assert.equal(badDate.statusCode, 422);
  assert.equal(badDate.json().code, 'INVALID_DATE');
  assert.ok(Array.isArray(badDate.json().errors));
  assert.equal(await milestoneDate(project.id, 'M1'), '2026-04-15');
  assert.equal((await projectRow(project.id)).version, 1);

  const empty = await post(editor, { ops: [] });
  assert.equal(empty.statusCode, 422);
  assert.equal(empty.json().code, 'INVALID_OP');
});

test('a milestone date outside the stored month range widens settings.start_month / end_month (D-25)', async () => {
  const ws = await newWorkspace({ start_month: '01/2026', end_month: '12/2026' });
  const project = await createProject(fx.org.id, ws.id, { name: uniq('widen') });
  const res = await post(editor, {
    ops: [
      { op: 'milestone.set', task: project.id, key: 'M1', date: '2027-03-10' },
      { op: 'milestone.set', task: project.id, key: 'START', date: '2025-11-02' },
    ],
    expected: { [project.id]: 1 },
  }, ws.id);
  assert.equal(res.statusCode, 200, res.body);
  assert.ok(res.json().warnings.some((w) => w.code === 'RANGE_WIDENED'));
  const settings = (await adminPool().query('SELECT settings FROM workspaces WHERE id = $1', [ws.id])).rows[0].settings;
  assert.equal(settings.end_month, '03/2027');
  assert.equal(settings.start_month, '11/2025');
});

test('a stray unique violation (WR-06): 422 DUPLICATE_NAME, and the whole set rolls back', async () => {
  const ws = await newWorkspace();
  const a = await createProject(fx.org.id, ws.id, { name: uniq('swap-a') });
  const b = await createProject(fx.org.id, ws.id, { name: uniq('swap-b') });
  const groupName = uniq('rolled-back');
  // A chain rename (A-03-04): the final names are unique, but the batched writer transiently clashes.
  const res = await post(editor, {
    ops: [
      { op: 'group.create', name: groupName },
      { op: 'task.update', id: b.id, patch: { name: uniq('tmp') } },
      { op: 'task.update', id: a.id, patch: { name: b.name } },
      { op: 'task.update', id: b.id, patch: { name: a.name } },
    ],
    expected: { [a.id]: 1, [b.id]: 1 },
  }, ws.id);
  assert.equal(res.statusCode, 422, res.body);
  assert.equal(res.json().code, 'DUPLICATE_NAME');
  assert.equal((await projectRow(a.id)).name, a.name);
  assert.equal((await projectRow(b.id)).name, b.name);
  assert.equal((await projectRow(a.id)).version, 1);
  const groups = await adminPool().query('SELECT count(*)::int AS n FROM groups WHERE workspace_id = $1 AND name = $2', [ws.id, groupName]);
  assert.equal(groups.rows[0].n, 0);
});

test('EDIT-08: the role is read per request, so a member demoted to viewer gets 403 on the next write', async () => {
  const sub = uniq('cs-demoted');
  const demoted = { sub, email: `${sub}@example.com` };
  Object.assign(demoted, await createUser({ sub, email: demoted.email, name: 'Demoted' }));
  try {
    await addMember(fx.org.id, demoted.id, 'editor');
    const project = await createProject(fx.org.id, fx.ws.id, { name: uniq('demote') });
    const ok = await post(demoted, { ops: [{ op: 'task.update', id: project.id, patch: { atRisk: true } }], expected: { [project.id]: 1 } });
    assert.equal(ok.statusCode, 200, ok.body);
    await adminPool().query("UPDATE org_members SET role = 'viewer' WHERE org_id = $1 AND user_id = $2", [fx.org.id, demoted.id]);
    const denied = await post(demoted, { ops: [{ op: 'task.update', id: project.id, patch: { atRisk: false } }], expected: { [project.id]: 2 } });
    assert.equal(denied.statusCode, 403);
    assert.equal((await projectRow(project.id)).at_risk, true);
  } finally {
    // Removed by the after() cleanup: the user has audit rows, which go with the org first.
    fx.extraUserIds.push(demoted.id);
  }
});

// --- OPS_JSON_SCHEMA and validateOps agree (Phase 5 hands the schema to the model) ---------------

const ID = '00000000-0000-4000-8000-000000000001';
const ID2 = '00000000-0000-4000-8000-000000000002';

/** One valid and two invalid ops per op name. */
const OP_TABLE = {
  'group.create': {
    valid: [{ op: 'group.create', name: 'Ops', ref: 'g1', position: 0, nonFilterable: true }],
    invalid: [{ op: 'group.create' }, { op: 'group.create', name: 5 }, { op: 'group.create', name: 'x', extra: 1 }],
  },
  'group.rename': {
    valid: [{ op: 'group.rename', id: ID, name: 'New' }],
    invalid: [{ op: 'group.rename', id: 'not-a-uuid', name: 'New' }, { op: 'group.rename', id: ID }],
  },
  'group.move': {
    valid: [{ op: 'group.move', id: ID, toIndex: 2 }],
    invalid: [{ op: 'group.move', id: ID, toIndex: -1 }, { op: 'group.move', id: ID, toIndex: 1.5 }],
  },
  'group.delete': {
    valid: [{ op: 'group.delete', id: ID }],
    invalid: [{ op: 'group.delete' }, { op: 'group.delete', id: 'ABCDEFAB-0000-4000-8000-000000000001' }],
  },
  'task.create': {
    valid: [{ op: 'task.create', name: 'T', ref: 't1', group: null, tags: ['a'], link: null, milestones: { M1: '2026-01-01', M2: null } }],
    invalid: [{ op: 'task.create', name: 'T', tags: [1] }, { op: 'task.create', name: 'T', group: '' }, { op: 'task.create', ref: 't1' }],
  },
  'task.update': {
    valid: [{ op: 'task.update', id: ID, patch: { name: 'N', group: ID2, atRisk: false, tags: [] } }],
    invalid: [{ op: 'task.update', id: ID, patch: {} }, { op: 'task.update', id: ID, patch: { color: 'red' } }, { op: 'task.update', id: ID }],
  },
  'task.delete': {
    valid: [{ op: 'task.delete', id: ID }],
    invalid: [{ op: 'task.delete', id: 'x' }, { op: 'task.delete', id: ID, force: true }],
  },
  'milestone.set': {
    valid: [{ op: 'milestone.set', task: ID, key: 'M1', date: null }, { op: 'milestone.set', task: 't1', key: 'M1', date: '2026-01-01' }],
    invalid: [{ op: 'milestone.set', task: ID, key: '', date: null }, { op: 'milestone.set', task: ID, key: 'M1' }],
  },
  'dependency.add': {
    valid: [{ op: 'dependency.add', task: ID, dependsOn: ID2, fromMilestone: 'M1', toMilestone: null }],
    invalid: [{ op: 'dependency.add', task: ID }, { op: 'dependency.add', task: ID, dependsOn: ID2, fromMilestone: '' }],
  },
  'dependency.remove': {
    valid: [{ op: 'dependency.remove', task: ID, dependsOn: ID2 }],
    invalid: [{ op: 'dependency.remove', dependsOn: ID2 }, { op: 'dependency.remove', task: ID, dependsOn: 7 }],
  },
};

test('OPS_JSON_SCHEMA (ajv) and validateOps agree on valid and invalid ops for every op name', () => {
  const ajv = new Ajv({ allErrors: true, strict: false });
  const validateSchema = ajv.compile(OPS_JSON_SCHEMA);
  assert.deepEqual(Object.keys(OP_TABLE).sort(), [...OP_TYPES].sort(), 'the table must cover every op name');
  for (const [name, { valid, invalid }] of Object.entries(OP_TABLE)) {
    assert.ok(valid.length >= 1 && invalid.length >= 2, `${name}: needs one valid and two invalid cases`);
    for (const op of valid) {
      const body = { ops: [op] };
      assert.equal(validateSchema(body), true, `${name} valid (schema): ${JSON.stringify(op)} ${ajv.errorsText(validateSchema.errors)}`);
      assert.deepEqual(validateOps(body), [], `${name} valid (validateOps): ${JSON.stringify(op)}`);
    }
    for (const op of invalid) {
      const body = { ops: [op] };
      assert.equal(validateSchema(body), false, `${name} invalid (schema): ${JSON.stringify(op)}`);
      assert.ok(validateOps(body).length > 0, `${name} invalid (validateOps): ${JSON.stringify(op)}`);
    }
  }
});
