import { build } from '../src/server.js';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { initTestAuth, signToken, bearer } from './helpers/auth.js';
import {
  requireDbEnv,
  uniq,
  createUser,
  createOrg,
  addMember,
  createGroup,
  createProject,
  createDependency,
  cleanup,
  closePools,
} from './helpers/db.js';

let app;
let testOrgId;
let adminUserId;
let viewerUserId;
let createdWorkspaceId;

const adminSub = uniq('ws-admin');
const adminEmail = `${adminSub}@example.com`;
const viewerSub = uniq('ws-viewer');
const viewerEmail = `${viewerSub}@example.com`;

async function authHeaders(sub, email, orgId) {
  const token = await signToken({ sub, email });
  const h = { ...bearer(token) };
  if (orgId) h['x-org-id'] = orgId;
  return h;
}

before(async () => {
  requireDbEnv();
  await initTestAuth();

  const admin = await createUser({ sub: adminSub, email: adminEmail, name: 'WS Admin' });
  adminUserId = admin.id;
  const viewer = await createUser({ sub: viewerSub, email: viewerEmail, name: 'WS Viewer' });
  viewerUserId = viewer.id;

  const org = await createOrg({ name: 'Workspace Test Org', slug: uniq('ws-test-org') });
  testOrgId = org.id;
  await addMember(testOrgId, adminUserId, 'admin');
  await addMember(testOrgId, viewerUserId, 'viewer');

  app = await build();
  await app.ready();
});

after(async () => {
  if (app) await app.close();
  await cleanup({
    orgIds: [testOrgId].filter(Boolean),
    userIds: [adminUserId, viewerUserId].filter(Boolean),
  });
  await closePools();
});

test('GET /api/v1/workspaces without auth returns 401', async () => {
  const res = await app.inject({
    method: 'GET',
    url: '/api/v1/workspaces',
    headers: {},
  });
  assert.equal(res.statusCode, 401);
});

test('GET /api/v1/workspaces returns workspaces scoped to current org', async () => {
  const res = await app.inject({
    method: 'GET',
    url: '/api/v1/workspaces',
    headers: await authHeaders(adminSub, adminEmail, testOrgId),
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.ok(Array.isArray(body.workspaces));
  assert.ok(
    body.workspaces.every((w) => w.org_id === testOrgId),
    'all workspaces must belong to test org'
  );
});

test('POST /api/v1/workspaces creates workspace and returns 201', async () => {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/workspaces',
    headers: await authHeaders(adminSub, adminEmail, testOrgId),
    payload: { name: 'Test Workspace', slug: 'test-workspace' },
  });
  assert.equal(res.statusCode, 201);
  const body = res.json();
  assert.ok(body.workspace);
  assert.ok(body.workspace.id);
  assert.equal(body.workspace.org_id, testOrgId);
  assert.equal(body.workspace.name, 'Test Workspace');
  assert.equal(body.workspace.slug, 'test-workspace');
  createdWorkspaceId = body.workspace.id;
});

test('POST /api/v1/workspaces with duplicate slug returns 409', async () => {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/workspaces',
    headers: await authHeaders(adminSub, adminEmail, testOrgId),
    payload: { name: 'Another', slug: 'test-workspace' },
  });
  assert.equal(res.statusCode, 409);
  const body = res.json();
  assert.equal(body.error, 'Conflict');
});

test('GET /api/v1/workspaces/:id returns the created workspace', async () => {
  const res = await app.inject({
    method: 'GET',
    url: `/api/v1/workspaces/${createdWorkspaceId}`,
    headers: await authHeaders(adminSub, adminEmail, testOrgId),
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.workspace.id, createdWorkspaceId);
  assert.equal(body.workspace.name, 'Test Workspace');
  assert.ok(Array.isArray(body.workspace.workflow_definition));
  assert.ok(typeof body.workspace.entity_labels === 'object');
  assert.ok(typeof body.workspace.dashboard_text === 'object');
});

test('PATCH /api/v1/workspaces/:id updates name', async () => {
  const res = await app.inject({
    method: 'PATCH',
    url: `/api/v1/workspaces/${createdWorkspaceId}`,
    headers: await authHeaders(adminSub, adminEmail, testOrgId),
    payload: { name: 'Test Workspace Updated' },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.workspace.name, 'Test Workspace Updated');
  assert.equal(body.workspace.slug, 'test-workspace');
});

test('GET /api/v1/workspaces/:id/projects returns workspace + empty projects array', async () => {
  const res = await app.inject({
    method: 'GET',
    url: `/api/v1/workspaces/${createdWorkspaceId}/projects`,
    headers: await authHeaders(adminSub, adminEmail, testOrgId),
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.ok(body.workspace);
  assert.equal(body.workspace.id, createdWorkspaceId);
  assert.ok(Array.isArray(body.projects));
  assert.equal(body.projects.length, 0);
  assert.deepEqual(body.groups, []);
});

test('GET /api/v1/workspaces/:id/projects returns the snapshot shape: groups, versions, task_id in position order', async () => {
  const group = await createGroup(testOrgId, createdWorkspaceId, { name: 'Platform', position: 0 });
  const blockerA = await createProject(testOrgId, createdWorkspaceId, { name: 'Blocker A' });
  const blockerB = await createProject(testOrgId, createdWorkspaceId, { name: 'Blocker B' });
  const blocked = await createProject(testOrgId, createdWorkspaceId, { name: 'Blocked', groupId: group.id });
  // Inserted out of position order: the payload must follow position, not insertion.
  await createDependency(testOrgId, blockerB.id, blocked.id, { position: 1 });
  await createDependency(testOrgId, blockerA.id, blocked.id, { position: 0 });

  const res = await app.inject({
    method: 'GET',
    url: `/api/v1/workspaces/${createdWorkspaceId}/projects`,
    headers: await authHeaders(adminSub, adminEmail, testOrgId),
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.deepEqual(body.groups, [{ id: group.id, name: 'Platform', position: 0, version: 1 }]);
  const row = body.projects.find((p) => p.id === blocked.id);
  assert.equal(row.group_id, group.id);
  assert.equal(row.group_name, 'Platform');
  assert.equal(row.version, 1);
  assert.deepEqual(row.dependencies, [
    { task: 'Blocker A', task_id: blockerA.id },
    { task: 'Blocker B', task_id: blockerB.id },
  ]);
  for (const project of body.projects) {
    assert.ok(project.id && 'group_id' in project && 'group_name' in project && Number.isInteger(project.version));
  }
});

test('GET /api/v1/workspaces/:id/projects for an unknown workspace returns 404 Workspace not found', async () => {
  const res = await app.inject({
    method: 'GET',
    url: '/api/v1/workspaces/00000000-0000-4000-8000-0000000000aa/projects',
    headers: await authHeaders(adminSub, adminEmail, testOrgId),
  });
  assert.equal(res.statusCode, 404);
  assert.equal(res.json().message, 'Workspace not found');
});

test('Viewer role cannot POST /api/v1/workspaces (returns 403)', async () => {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/workspaces',
    headers: await authHeaders(viewerSub, viewerEmail, testOrgId),
    payload: { name: 'Viewer Workspace', slug: 'viewer-workspace' },
  });
  assert.equal(res.statusCode, 403);
  const body = res.json();
  assert.equal(body.error, 'Forbidden');
});
