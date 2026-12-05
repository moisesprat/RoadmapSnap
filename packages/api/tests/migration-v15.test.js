/**
 * V15 guard on a scratch database: migrate V1..V14, then check that V15 refuses to drop projects.group_name when
 * the V14 backfill cannot be trusted (an unprivileged role, or a project with a group name and no group_id), and
 * that it drops the column when everything was copied.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { migrate } from '../src/db/migrate.js';
import { requireDbEnv, createScratchDatabase, dropScratchDatabase, closePools } from './helpers/db.js';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'db', 'migrations');
const V15 = readFileSync(join(MIGRATIONS_DIR, 'V15__drop_project_group_name.sql'), 'utf8');

describe('V15 guard before dropping projects.group_name', () => {
  let scratch;
  let tmpDir;
  let owner;
  let projectId;

  const hasColumn = async () =>
    (await owner.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'projects' AND column_name = 'group_name'`))
      .rowCount === 1;

  /** Runs the real V15 file in one transaction, the way the migration runner does, optionally as another role. */
  async function runV15(role) {
    await owner.query('BEGIN');
    try {
      if (role) await owner.query(`SET LOCAL ROLE ${pg.escapeIdentifier(role)}`);
      await owner.query(V15);
      await owner.query('COMMIT');
    } catch (err) {
      await owner.query('ROLLBACK');
      throw err;
    }
  }

  before(async () => {
    requireDbEnv();
    scratch = await createScratchDatabase('rs_v15');
    tmpDir = mkdtempSync(join(tmpdir(), 'rs-v15-'));
    const earlier = join(tmpDir, 'before');
    mkdirSync(earlier);
    for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => /^V(\d+)__/.test(f))) {
      if (Number(file.match(/^V(\d+)__/)[1]) <= 14) copyFileSync(join(MIGRATIONS_DIR, file), join(earlier, file));
    }
    await migrate(scratch.ownerUrl, { dir: earlier, log: () => {} });

    owner = new pg.Client({ connectionString: scratch.ownerUrl });
    await owner.connect();
    const one = async (sql, params) => (await owner.query(sql, params)).rows[0];
    const org = await one(`INSERT INTO organizations (name, slug, plan) VALUES ('V15 Org', 'v15-org', 'trial') RETURNING id`);
    const user = await one(`INSERT INTO users (auth0_id, email) VALUES ('auth0|v15', 'v15@example.test') RETURNING id`);
    const ws = await one(
      `INSERT INTO workspaces (org_id, name, slug, created_by) VALUES ($1, 'V15 WS', 'v15-ws', $2) RETURNING id`,
      [org.id, user.id]
    );
    // Written after V14, the way an old API build would: a group name and no group_id.
    projectId = (
      await one(`INSERT INTO projects (org_id, workspace_id, name, group_name) VALUES ($1, $2, 'Orphan', 'Alpha') RETURNING id`, [
        org.id,
        ws.id,
      ])
    ).id;
  });

  after(async () => {
    if (owner) await owner.end();
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
    if (scratch) await dropScratchDatabase(scratch.name);
    await closePools();
  });

  it('aborts when a role that does not bypass RLS runs it, and keeps the column', async () => {
    await assert.rejects(runV15('roadmapsnap_app'), /bypasses row-level security/);
    assert.equal(await hasColumn(), true);
  });

  it('aborts when a project still has a group_name and no group_id, and keeps the column', async () => {
    await assert.rejects(runV15(), /backfill is incomplete/);
    assert.equal(await hasColumn(), true);
  });

  it('drops the column once the group is copied', async () => {
    const org = (await owner.query(`SELECT org_id, workspace_id FROM projects WHERE id = $1`, [projectId])).rows[0];
    const group = (
      await owner.query(`INSERT INTO groups (workspace_id, org_id, name, position) VALUES ($1, $2, 'Alpha', 0) RETURNING id`, [
        org.workspace_id,
        org.org_id,
      ])
    ).rows[0];
    await owner.query(`UPDATE projects SET group_id = $1 WHERE id = $2`, [group.id, projectId]);
    await runV15();
    assert.equal(await hasColumn(), false);
  });
});
