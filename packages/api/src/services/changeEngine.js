/**
 * Change engine: persists one change set (D-22) through the core reducer.
 *
 * Every function takes the caller's tenant client as its first argument and runs on it inside the
 * request transaction that context.js opened. Nothing here opens a pool connection, so the RLS
 * session variables (app.current_org_id and friends) are always in force, and a change set that
 * ends in any 4xx leaves no row behind because context.js rolls the transaction back.
 *
 * Flow of applyChangeSet (D-10):
 *   1. SELECT ... FOR UPDATE on the workspace row serializes change sets of one workspace, so a
 *      second writer loads the versions the first one bumped and fails its version check.
 *   2. loadSnapshot reads the workspace's groups, projects, milestones and edges (every query is
 *      scoped by workspace_id, because RLS is org-wide and ids of a sibling workspace must be
 *      absent) and core applyOps decides everything, with versions checked.
 *   3. Only when the whole set is valid does writeResolved write the resolved mutations and
 *      bumpVersions raise each touched project and group version by exactly one.
 */

import { randomUUID } from 'node:crypto';
import { applyOps, payloadToModel } from '@roadmapsnap/core';

const DUPLICATE_NAME = {
  error: 'Unprocessable Entity',
  message: 'A deliverable or group with that name already exists.',
  code: 'DUPLICATE_NAME',
};

/**
 * The workspace's edit payload (the GET /workspaces/:id/projects shape, plus groups and versions),
 * or null when the workspace is not visible to this tenant. Inbound dependencies per project are
 * ordered by position; a milestone row with no date is carried as null.
 */
export async function loadSnapshot(client, workspaceId) {
  const workspaceRes = await client.query(
    `SELECT id, name, workflow_definition, entity_labels, dashboard_text, settings
       FROM workspaces WHERE id = $1`,
    [workspaceId]
  );
  if (workspaceRes.rowCount === 0) return null;
  const workspace = workspaceRes.rows[0];

  const groupRes = await client.query(
    `SELECT id, name, position, version FROM groups
      WHERE workspace_id = $1 ORDER BY position, name`,
    [workspaceId]
  );
  const projectRes = await client.query(
    `SELECT p.id, p.name, p.group_id, g.name AS group_name, p.at_risk, p.descoped,
            p.show_in_timeline, p.tags, p.external_link, p.display_order, p.version
       FROM projects p
       LEFT JOIN groups g ON g.id = p.group_id AND g.workspace_id = p.workspace_id
      WHERE p.workspace_id = $1
      ORDER BY p.display_order, p.name`,
    [workspaceId]
  );
  const milestoneRes = await client.query(
    `SELECT m.project_id, m.milestone_key, m.planned_date
       FROM milestones m
       JOIN projects p ON p.id = m.project_id
      WHERE p.workspace_id = $1
      ORDER BY m.milestone_key`,
    [workspaceId]
  );
  const dependencyRes = await client.query(
    `SELECT d.to_project_id, d.from_project_id, blocker.name AS from_name,
            d.from_milestone_key, d.to_milestone_key
       FROM dependencies d
       JOIN projects blocked ON blocked.id = d.to_project_id
       JOIN projects blocker ON blocker.id = d.from_project_id
      WHERE blocked.workspace_id = $1 AND blocker.workspace_id = $1
      ORDER BY d.position, d.created_at, d.id`,
    [workspaceId]
  );

  const milestonesByProject = new Map();
  for (const row of milestoneRes.rows) {
    if (!milestonesByProject.has(row.project_id)) milestonesByProject.set(row.project_id, {});
    milestonesByProject.get(row.project_id)[row.milestone_key] = row.planned_date ?? null;
  }
  const inboundByProject = new Map();
  for (const row of dependencyRes.rows) {
    if (!inboundByProject.has(row.to_project_id)) inboundByProject.set(row.to_project_id, []);
    const dep = { task: row.from_name, task_id: row.from_project_id };
    if (row.from_milestone_key != null) dep.from = row.from_milestone_key;
    if (row.to_milestone_key != null) dep.to = row.to_milestone_key;
    inboundByProject.get(row.to_project_id).push(dep);
  }

  return {
    workspace: {
      id: workspace.id,
      name: workspace.name,
      workflow_definition: workspace.workflow_definition ?? [],
      entity_labels: workspace.entity_labels ?? {},
      dashboard_text: workspace.dashboard_text ?? {},
      settings: workspace.settings ?? {},
    },
    groups: groupRes.rows.map((g) => ({ id: g.id, name: g.name, position: g.position, version: g.version })),
    projects: projectRes.rows.map((p) => ({
      id: p.id,
      name: p.name,
      group_id: p.group_id ?? null,
      group_name: p.group_name ?? null,
      at_risk: p.at_risk ?? false,
      descoped: p.descoped ?? false,
      show_in_timeline: p.show_in_timeline ?? true,
      tags: p.tags ?? [],
      external_link: p.external_link ?? null,
      display_order: p.display_order ?? 0,
      version: p.version,
      milestones: milestonesByProject.get(p.id) ?? {},
      dependencies: inboundByProject.get(p.id) ?? [],
    })),
  };
}

/** Runs one statement and throws when it did not touch exactly `expected` rows (the tx then rolls back). */
async function runExpecting(client, expected, text, values, what) {
  const res = await client.query(text, values);
  if (res.rowCount !== expected) {
    throw new Error(`change engine: ${what} affected ${res.rowCount} rows, expected ${expected}`);
  }
}

/**
 * Writes the resolved mutations of core applyOps. Order matters for the UNIQUE (workspace_id, name)
 * constraints and the foreign keys: deletes first (a name freed by a delete can be reused in the
 * same set), then group updates and inserts, then project updates and inserts, then milestones,
 * dependency rows and settings. Lists are applied in their given order (first-touch order).
 * Parameterized queries only. Created rows start at version 1 and carry the request's org.
 */
export async function writeResolved(client, orgId, workspaceId, resolved) {
  for (const edge of resolved.dependencies.delete) {
    await runExpecting(
      client,
      1,
      `DELETE FROM dependencies
        WHERE to_project_id = $1 AND from_project_id = $2
          AND from_milestone_key IS NOT DISTINCT FROM $3::text
          AND to_milestone_key IS NOT DISTINCT FROM $4::text`,
      [edge.taskId, edge.dependsOnId, edge.fromMilestone ?? null, edge.toMilestone ?? null],
      'dependency delete'
    );
  }
  for (const id of resolved.projects.delete) {
    await runExpecting(
      client,
      1,
      'DELETE FROM projects WHERE id = $1 AND workspace_id = $2',
      [id, workspaceId],
      'project delete'
    );
  }
  for (const id of resolved.groups.delete) {
    await runExpecting(
      client,
      1,
      'DELETE FROM groups WHERE id = $1 AND workspace_id = $2',
      [id, workspaceId],
      'group delete'
    );
  }
  for (const group of resolved.groups.update) {
    await runExpecting(
      client,
      1,
      'UPDATE groups SET name = $2, position = $3 WHERE id = $1 AND workspace_id = $4',
      [group.id, group.name, group.position, workspaceId],
      'group update'
    );
  }
  for (const group of resolved.groups.insert) {
    await runExpecting(
      client,
      1,
      `INSERT INTO groups (id, workspace_id, org_id, name, position, version)
       VALUES ($1, $2, $3, $4, $5, 1)`,
      [group.id, workspaceId, orgId, group.name, group.position],
      'group insert'
    );
  }
  for (const project of resolved.projects.update) {
    await runExpecting(
      client,
      1,
      `UPDATE projects
          SET name = $2, group_id = $3, at_risk = $4, descoped = $5, show_in_timeline = $6,
              tags = $7, external_link = $8, display_order = $9
        WHERE id = $1 AND workspace_id = $10`,
      [
        project.id,
        project.name,
        project.groupId,
        project.atRisk,
        project.descoped,
        project.showInTimeline,
        project.tags,
        project.link,
        project.displayOrder,
        workspaceId,
      ],
      'project update'
    );
  }
  for (const project of resolved.projects.insert) {
    await runExpecting(
      client,
      1,
      `INSERT INTO projects
         (id, workspace_id, org_id, name, group_id, at_risk, descoped, show_in_timeline,
          tags, external_link, display_order, version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 1)`,
      [
        project.id,
        workspaceId,
        orgId,
        project.name,
        project.groupId,
        project.atRisk,
        project.descoped,
        project.showInTimeline,
        project.tags,
        project.link,
        project.displayOrder,
      ],
      'project insert'
    );
  }
  for (const row of resolved.milestones.upsert) {
    await runExpecting(
      client,
      1,
      `INSERT INTO milestones (org_id, project_id, milestone_key, planned_date)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (project_id, milestone_key) DO UPDATE SET planned_date = EXCLUDED.planned_date`,
      [orgId, row.projectId, row.key, row.date],
      'milestone upsert'
    );
  }
  for (const edge of resolved.dependencies.insert) {
    // The reducer numbers edges in its own index space; GREATEST keeps the new edge after every
    // stored one even when stored positions have gaps, so two edges never tie.
    await runExpecting(
      client,
      1,
      `INSERT INTO dependencies
         (org_id, from_project_id, to_project_id, from_milestone_key, to_milestone_key, position)
       VALUES ($1, $2, $3, $4, $5,
         GREATEST($6::int, COALESCE((SELECT MAX(position) + 1 FROM dependencies WHERE to_project_id = $3), 0)))`,
      [orgId, edge.dependsOnId, edge.taskId, edge.fromMilestone ?? null, edge.toMilestone ?? null, edge.position],
      'dependency insert'
    );
  }
  if (resolved.settings) {
    const patch = {};
    if (resolved.settings.startMonth !== undefined) patch.start_month = resolved.settings.startMonth;
    if (resolved.settings.endMonth !== undefined) patch.end_month = resolved.settings.endMonth;
    if (resolved.settings.nonFilterableGroups !== undefined) {
      patch.non_filterable_groups = resolved.settings.nonFilterableGroups;
    }
    await runExpecting(
      client,
      1,
      `UPDATE workspaces SET settings = COALESCE(settings, '{}'::jsonb) || $2::jsonb WHERE id = $1`,
      [workspaceId, JSON.stringify(patch)],
      'workspace settings update'
    );
  }
}

/**
 * Raises the version of every touched project and group by exactly one. Created ids are excluded
 * (they start at 1) and so are ids the set deletes. The statement must hit exactly the expected
 * number of rows, otherwise the model and the database disagree and the whole set is abandoned.
 */
export async function bumpVersions(client, touched, createdIds = [], deletedIds = []) {
  const skip = new Set([...createdIds, ...deletedIds]);
  const projectIds = [...new Set(touched.projects)].filter((id) => !skip.has(id));
  const groupIds = [...new Set(touched.groups)].filter((id) => !skip.has(id));
  if (projectIds.length > 0) {
    await runExpecting(
      client,
      projectIds.length,
      'UPDATE projects SET version = version + 1 WHERE id = ANY($1::uuid[])',
      [projectIds],
      'project version bump'
    );
  }
  if (groupIds.length > 0) {
    await runExpecting(
      client,
      groupIds.length,
      'UPDATE groups SET version = version + 1 WHERE id = ANY($1::uuid[])',
      [groupIds],
      'group version bump'
    );
  }
}

function statusOf(errors) {
  if (errors.some((e) => e.code === 'NOT_FOUND')) return 404;
  if (errors.some((e) => e.code === 'CONFLICT')) return 409;
  return 422;
}

const REASON = { 404: 'Not Found', 409: 'Conflict', 422: 'Unprocessable Entity' };

function errorBody(status, errors) {
  const wanted = status === 404 ? 'NOT_FOUND' : status === 409 ? 'CONFLICT' : null;
  const primary = (wanted && errors.find((e) => e.code === wanted)) || errors[0];
  const body = { error: REASON[status], message: primary.message, code: primary.code, errors };
  if (status === 409) body.conflicts = primary.conflicts ?? [];
  return body;
}

/**
 * Applies one change set on the caller's tenant client. Returns { status, body }: 200 with
 * { changeSetId, created, versions, inverse, warnings }, or 404 / 409 / 422 with
 * { error, message, code, errors } (409 also carries conflicts). The caller replies with it; any
 * status of 400 or above makes context.js roll the transaction back.
 */
export async function applyChangeSet(
  client,
  { orgId, workspaceId, ops, expected, checkVersions = true, rejectCycles = true, widenRange = true }
) {
  const lock = await client.query('SELECT id FROM workspaces WHERE id = $1 FOR UPDATE', [workspaceId]);
  if (lock.rowCount === 0) {
    return {
      status: 404,
      body: { error: 'Not Found', message: 'Workspace not found', code: 'NOT_FOUND' },
    };
  }

  const changeSetId = randomUUID();
  await client.query("select set_config('app.current_change_set_id', $1, true)", [changeSetId]);

  const snapshot = await loadSnapshot(client, workspaceId);
  const model = payloadToModel(snapshot);
  const result = applyOps(model, ops, {
    newId: randomUUID,
    expected,
    checkVersions,
    rejectCycles,
    widenRange,
  });

  if (!result.ok) {
    const status = statusOf(result.errors);
    return { status, body: errorBody(status, result.errors) };
  }

  try {
    await writeResolved(client, orgId, workspaceId, result.resolved);
    await bumpVersions(
      client,
      result.touched,
      [...result.resolved.projects.insert.map((p) => p.id), ...result.resolved.groups.insert.map((g) => g.id)],
      [...result.resolved.projects.delete, ...result.resolved.groups.delete]
    );
  } catch (err) {
    // A stray unique violation (WR-06): a name taken by a row the reducer could not see, or a
    // transient clash inside one batched set (A-03-04). Never a 500, never SQL text on the wire.
    if (err.code === '23505') return { status: 422, body: { ...DUPLICATE_NAME } };
    throw err;
  }

  return {
    status: 200,
    body: {
      changeSetId,
      created: result.created,
      versions: result.versions,
      inverse: result.inverse,
      warnings: result.warnings,
    },
  };
}
