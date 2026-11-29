/**
 * The group-aware test builders: createGroup, createProject with groupName/groupId,
 * createDependency with a position, and cleanup of groups rows. Admin pool only, no API.
 */

import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import * as db from './helpers/db.js';

let orgId;
let userId;
let workspaceId;

before(async () => {
  db.requireDbEnv();
  const user = await db.createUser({ sub: db.uniq('helpers-db'), email: `${db.uniq('helpers-db')}@example.com` });
  userId = user.id;
  const org = await db.createOrg({ name: 'Helpers Org', slug: db.uniq('helpers-org') });
  orgId = org.id;
  const ws = await db.createWorkspace(orgId, userId, { name: 'Helpers WS', slug: db.uniq('helpers-ws') });
  workspaceId = ws.id;
});

after(async () => {
  // Cleanup is what the last test asserts on; a second call is harmless.
  await db.cleanup({ orgIds: [orgId].filter(Boolean), userIds: [userId].filter(Boolean) });
  await db.closePools();
});

async function groupRows(name) {
  const res = await db.adminPool().query('SELECT * FROM groups WHERE workspace_id = $1 AND name = $2', [
    workspaceId,
    name,
  ]);
  return res.rows;
}

test('createGroup returns the inserted row with version 1', async () => {
  const group = await db.createGroup(orgId, workspaceId, { name: 'Direct', position: 3 });
  assert.equal(group.name, 'Direct');
  assert.equal(group.position, 3);
  assert.equal(group.version, 1);
  assert.equal(group.workspace_id, workspaceId);
  assert.equal(group.org_id, orgId);
});

test('two projects with the same groupName share one group row and carry its id', async () => {
  const a = await db.createProject(orgId, workspaceId, { name: 'Plat A', groupName: 'Platform' });
  const b = await db.createProject(orgId, workspaceId, { name: 'Plat B', groupName: 'Platform' });
  const groups = await groupRows('Platform');
  assert.equal(groups.length, 1);
  assert.equal(a.group_id, groups[0].id);
  assert.equal(b.group_id, groups[0].id);
  assert.equal(a.group_name, 'Platform');
  assert.equal(b.group_name, 'Platform');
});

test('new groups made through groupName take the next free position', async () => {
  await db.createProject(orgId, workspaceId, { name: 'Pos A', groupName: 'PosFirst' });
  await db.createProject(orgId, workspaceId, { name: 'Pos B', groupName: 'PosSecond' });
  const [first] = await groupRows('PosFirst');
  const [second] = await groupRows('PosSecond');
  assert.equal(second.position, first.position + 1);
});

test('createProject with groupId uses that group', async () => {
  const group = await db.createGroup(orgId, workspaceId, { name: 'ById', position: 9 });
  const project = await db.createProject(orgId, workspaceId, { name: 'By id', groupId: group.id });
  assert.equal(project.group_id, group.id);
  const res = await db.adminPool().query('SELECT count(*)::int AS n FROM groups WHERE workspace_id = $1 AND name = $2', [
    workspaceId,
    'ById',
  ]);
  assert.equal(res.rows[0].n, 1);
});

test('createProject without groupName or groupId leaves group_id NULL', async () => {
  const project = await db.createProject(orgId, workspaceId, { name: 'Ungrouped' });
  assert.equal(project.group_id, null);
  assert.equal(project.group_name, null);
});

test('createDependency stores the given position and defaults to 0', async () => {
  const from = await db.createProject(orgId, workspaceId, { name: 'Dep from' });
  const to = await db.createProject(orgId, workspaceId, { name: 'Dep to' });
  const other = await db.createProject(orgId, workspaceId, { name: 'Dep other' });
  const ordered = await db.createDependency(orgId, from.id, to.id, { position: 2 });
  const plain = await db.createDependency(orgId, other.id, to.id);
  assert.equal(ordered.position, 2);
  assert.equal(plain.position, 0);
});

test('cleanup leaves no groups rows for the org', async () => {
  await db.cleanup({ orgIds: [orgId] });
  const res = await db.adminPool().query('SELECT count(*)::int AS n FROM groups WHERE org_id = $1', [orgId]);
  assert.equal(res.rows[0].n, 0);
  const orgs = await db.adminPool().query('SELECT count(*)::int AS n FROM organizations WHERE id = $1', [orgId]);
  assert.equal(orgs.rows[0].n, 0);
});
