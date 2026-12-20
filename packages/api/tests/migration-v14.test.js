/**
 * V14 on a scratch database: migrate V1..V13, load a workspace the old way (projects.group_name,
 * duplicate dependency rows), apply the real migration directory and check the backfill, the
 * group RLS and the change_set_id stamping of the audit trail.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { migrate } from '../src/db/migrate.js';
import {
  requireDbEnv,
  createScratchDatabase,
  dropScratchDatabase,
  closePools,
} from './helpers/db.js';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'db', 'migrations');
const CHANGE_SET_ID = '11111111-2222-4333-8444-555555555555';

async function connect(url) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return client;
}

describe('V14 groups, versions and audit stamping', () => {
  let scratch;
  let tmpDir;
  let owner;
  let ids;

  before(async () => {
    requireDbEnv();
    scratch = await createScratchDatabase('rs_v14');

    // Only V1..V13 first, so the data below is shaped like a pre-V14 database.
    tmpDir = mkdtempSync(join(tmpdir(), 'rs-v14-'));
    const earlier = join(tmpDir, 'before');
    mkdirSync(earlier);
    for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => /^V(\d+)__/.test(f))) {
      if (Number(file.match(/^V(\d+)__/)[1]) <= 13) copyFileSync(join(MIGRATIONS_DIR, file), join(earlier, file));
    }
    await migrate(scratch.ownerUrl, { dir: earlier, log: () => {} });

    owner = await connect(scratch.ownerUrl);
    const one = async (sql, params) => (await owner.query(sql, params)).rows[0];
    const org = await one(`INSERT INTO organizations (name, slug, plan) VALUES ('V14 Org', 'v14-org', 'trial') RETURNING id`);
    const user = await one(`INSERT INTO users (auth0_id, email) VALUES ('auth0|v14', 'v14@example.test') RETURNING id`);
    const ws = await one(
      `INSERT INTO workspaces (org_id, name, slug, created_by, settings)
       VALUES ($1, 'V14 WS', 'v14-ws', $2, $3::jsonb) RETURNING id`,
      [org.id, user.id, JSON.stringify({ group_order: ['Beta', 'Alpha'] })]
    );
    const project = async (name, groupName) =>
      (
        await one(
          `INSERT INTO projects (org_id, workspace_id, name, group_name) VALUES ($1, $2, $3, $4) RETURNING id`,
          [org.id, ws.id, name, groupName]
        )
      ).id;
    const alpha = await project('In Alpha', 'Alpha');
    const beta = await project('In Beta', 'Beta');
    const blank = await project('Blank group', '');
    const none = await project('Null group', null);
    for (let i = 0; i < 2; i += 1) {
      await owner.query(`INSERT INTO dependencies (org_id, from_project_id, to_project_id) VALUES ($1, $2, $3)`, [
        org.id,
        alpha,
        beta,
      ]);
    }
    ids = { org: org.id, user: user.id, ws: ws.id, alpha, beta, blank, none };

    await migrate(scratch.ownerUrl, { log: () => {} });
  });

  after(async () => {
    if (owner) await owner.end();
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
    if (scratch) await dropScratchDatabase(scratch.name);
    await closePools();
  });

  it('backfills one group per name, ordered by settings.group_order', async () => {
    const res = await owner.query('SELECT name, position, version FROM groups WHERE workspace_id = $1 ORDER BY position', [
      ids.ws,
    ]);
    assert.deepEqual(
      res.rows.map((r) => [r.name, r.position, r.version]),
      [
        ['Beta', 0, 1],
        ['Alpha', 1, 1],
      ]
    );
  });

  it('points grouped projects at their group and maps blank and NULL to no group', async () => {
    const res = await owner.query(
      `SELECT p.id, p.group_id, p.version, g.name AS group_name
         FROM projects p LEFT JOIN groups g ON g.id = p.group_id
        WHERE p.workspace_id = $1`,
      [ids.ws]
    );
    const byId = Object.fromEntries(res.rows.map((r) => [r.id, r]));
    assert.equal(byId[ids.alpha].group_name, 'Alpha');
    assert.equal(byId[ids.beta].group_name, 'Beta');
    assert.equal(byId[ids.blank].group_id, null);
    assert.equal(byId[ids.none].group_id, null);
    for (const row of res.rows) assert.equal(row.version, 1);

    // The full run includes V15: the column and the stored order are gone once V14 has used them.
    const gone = await owner.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'projects' AND column_name = 'group_name'`
    );
    assert.equal(gone.rowCount, 0, 'V15 drops projects.group_name');
    const ws = await owner.query('SELECT settings FROM workspaces WHERE id = $1', [ids.ws]);
    assert.equal('group_order' in ws.rows[0].settings, false, 'V15 removes settings.group_order');
  });

  it('keeps one of the duplicate dependency rows and gives it position 0', async () => {
    const res = await owner.query('SELECT position FROM dependencies WHERE org_id = $1', [ids.org]);
    assert.deepEqual(res.rows, [{ position: 0 }]);
  });

  it('rejects a second identical edge, with NULL milestone keys counted as equal', async () => {
    await assert.rejects(
      owner.query('INSERT INTO dependencies (org_id, from_project_id, to_project_id) VALUES ($1, $2, $3)', [
        ids.org,
        ids.alpha,
        ids.beta,
      ]),
      (err) => err.code === '23505' && err.constraint === 'dependencies_edge_uniq'
    );
  });

  it('keeps the pinned search_path on audit_trigger_function', async () => {
    const res = await owner.query(
      `SELECT proconfig, prosecdef FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'audit_trigger_function'`
    );
    assert.equal(res.rowCount, 1);
    assert.equal(res.rows[0].prosecdef, true);
    assert.ok(
      (res.rows[0].proconfig ?? []).includes('search_path=public, pg_temp'),
      `proconfig: ${JSON.stringify(res.rows[0].proconfig)}`
    );
  });

  it('hides groups from the app role without an org context', async () => {
    const app = await connect(scratch.appUrl);
    try {
      const res = await app.query('SELECT count(*)::int AS n FROM groups');
      assert.equal(res.rows[0].n, 0);
    } finally {
      await app.end();
    }
  });

  it('stamps change_set_id into audit rows written by the app role', async () => {
    const app = await connect(scratch.appUrl);
    try {
      await app.query('BEGIN');
      await app.query(
        `SELECT set_config('app.current_org_id', $1, true),
                set_config('app.current_user_id', $2, true),
                set_config('app.current_change_set_id', $3, true)`,
        [ids.org, ids.user, CHANGE_SET_ID]
      );
      const updated = await app.query(`UPDATE groups SET name = 'Alpha renamed' WHERE workspace_id = $1 AND name = 'Alpha'`, [
        ids.ws,
      ]);
      assert.equal(updated.rowCount, 1);
      const audit = await app.query(
        `SELECT action, metadata->>'change_set_id' AS change_set_id, metadata->>'table' AS tbl
           FROM audit_events WHERE entity_type = 'groups' AND action = 'UPDATE'`
      );
      assert.equal(audit.rowCount, 1);
      assert.equal(audit.rows[0].change_set_id, CHANGE_SET_ID);
      assert.equal(audit.rows[0].tbl, 'groups');
      await app.query('ROLLBACK');
    } finally {
      await app.end();
    }
  });
});
