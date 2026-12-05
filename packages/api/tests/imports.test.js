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
import {
  requireDbEnv,
  adminPool,
  uniq,
  createUser,
  createOrg,
  addMember,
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

async function post(who, url, body) {
  const token = await signToken({ sub: who.sub, email: who.email });
  return app.inject({
    method: 'POST',
    url,
    headers: { ...bearer(token), 'x-org-id': fx.org.id },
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
