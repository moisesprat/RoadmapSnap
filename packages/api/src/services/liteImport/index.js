/**
 * Lite import service (IMP-01, IMP-02, D-17, D-19, D-20).
 *
 * previewLiteImport reads the uploaded config.js as data (evaluate.js, never executed), validates it against the Lite
 * JSON schema and the shared core import rules, and answers with the report and the exact payload the workspace GET
 * returns once the import is saved. confirmLiteImport re-runs the same pipeline on the source (a client-sent model is
 * never accepted), creates a new workspace and applies the import ops through the change engine on the caller's
 * tenant client, so everything lands in the request transaction or not at all.
 *
 * Nothing here logs the source, and nothing is stored between calls.
 */

import { readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import Ajv from 'ajv';
import { buildLiteImport } from '@roadmapsnap/core';
import { applyChangeSet } from '../changeEngine.js';
import { parseConfigSource } from './evaluate.js';

// Same options as scripts/validate-config.mjs. The schema sits at <repo root>/schema in the repo and /app/schema in the image.
const schema = JSON.parse(
  readFileSync(new URL('../../../../../schema/config.schema.json', import.meta.url), 'utf8')
);
const validateSchema = new Ajv({ allErrors: true, validateFormats: false }).compile(schema);

const MAX_SCHEMA_ERRORS = 100;
const NAME_MAX = 200;
const SLUG_BASE_MAX = 40;
const EMPTY_COUNTS = { deliverables: 0, groups: 0, dependencies: 0 };

/**
 * A JSON pointer from Ajv as a config path such as DELIVERABLES[3].milestones.A1. A segment inside a list is an index.
 * @param {string} instancePath
 * @param {unknown} config
 * @returns {string | null}
 */
function toConfigPath(instancePath, config) {
  if (instancePath === '') return null;
  let current = config;
  let path = '';
  for (const raw of instancePath.slice(1).split('/')) {
    const segment = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (Array.isArray(current)) path += `[${segment}]`;
    else path += path === '' ? segment : `.${segment}`;
    current = current !== null && typeof current === 'object' ? current[segment] : undefined;
  }
  return path;
}

/**
 * The line of a config path, or of its nearest ancestor that has one.
 * @param {string | null} path
 * @param {Map<string, number>} locations
 * @returns {number | null}
 */
function lineFor(path, locations) {
  let probe = path;
  while (probe) {
    const line = locations.get(probe);
    if (line !== undefined) return line;
    const cut = Math.max(probe.lastIndexOf('.'), probe.lastIndexOf('['));
    probe = cut > 0 ? probe.slice(0, cut) : '';
  }
  return null;
}

/** @param {unknown} filename */
function nameFromFilename(filename) {
  if (typeof filename !== 'string') return '';
  const base = filename.split(/[\\/]/).pop() || '';
  const dot = base.lastIndexOf('.');
  return (dot > 0 ? base.slice(0, dot) : base).trim();
}

/**
 * Parses, validates and maps one upload. Pure apart from reading nothing: the same source always gives the same report.
 * @param {{ filename?: unknown, source: string }} input
 */
function analyze({ filename, source }) {
  const failed = (/** @type {any[]} */ errors) => ({
    preview: null,
    report: { errors, warnings: [], counts: { ...EMPTY_COUNTS } },
    suggestedName: nameFromFilename(filename),
    workspace: null,
    ops: [],
  });

  if (typeof filename === 'string' && !/\.js$/i.test(filename.trim())) {
    return failed([{ code: 'WRONG_TYPE', message: 'Choose a .js file.', path: null, line: null }]);
  }

  const parsed = parseConfigSource(source);
  if (parsed.errors.length > 0 || parsed.config === null) return failed(parsed.errors);
  const { config, locations } = parsed;

  /** @type {any[]} */
  const errors = [];
  if (!validateSchema(config)) {
    const seen = new Set();
    for (const err of validateSchema.errors ?? []) {
      const path = toConfigPath(err.instancePath, config);
      const extra = err.params && typeof err.params.additionalProperty === 'string' ? ` ("${err.params.additionalProperty}")` : '';
      const label = path === null ? 'CONFIG' : `CONFIG.${path}`;
      const message = `${label} ${err.message}${extra}.`;
      if (seen.has(message)) continue;
      seen.add(message);
      errors.push({ code: 'SCHEMA', message, path, line: lineFor(path, locations) });
      if (errors.length >= MAX_SCHEMA_ERRORS) break;
    }
  }

  const built = buildLiteImport(config, { filename: typeof filename === 'string' ? filename : undefined, newId: randomUUID });
  const withLine = (/** @type {{ path: string | null }} */ entry) => ({ ...entry, line: lineFor(entry.path, locations) });
  errors.push(...built.report.errors.map(withLine));
  const warnings = built.report.warnings.map(withLine);

  return {
    preview: errors.length === 0 ? built.preview : null,
    report: { errors, warnings, counts: built.report.counts },
    suggestedName: built.suggestedName,
    workspace: built.workspace,
    ops: built.ops,
  };
}

/**
 * D-20: the report and the exact saved payload for an uploaded config.js.
 * @param {{ filename?: unknown, source: string }} input
 * @returns {{ status: 200, body: { preview: unknown, report: unknown, suggestedName: string } }}
 */
export function previewLiteImport(input) {
  const { preview, report, suggestedName } = analyze(input);
  return { status: 200, body: { preview, report, suggestedName } };
}

/** @param {string} name */
function slugBase(name) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_BASE_MAX)
    .replace(/-+$/g, '');
  return base || 'workspace';
}

/**
 * D-17: creates a new workspace from the source, never touching an existing one. Returns { status, body }; any 4xx makes
 * context.js roll the request transaction back, so a failed import leaves no workspace row behind.
 * @param {any} client the caller's tenant client (request.dbClient)
 * @param {{ orgId: string, userId: string, name: string, filename?: unknown, source: string }} input
 */
export async function confirmLiteImport(client, { orgId, userId, name, filename, source }) {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (trimmed === '' || trimmed.length > NAME_MAX) {
    return {
      status: 400,
      body: { error: 'Bad Request', message: `name must be 1 to ${NAME_MAX} characters`, code: 'INVALID_NAME' },
    };
  }

  const result = analyze({ filename, source });
  if (result.report.errors.length > 0 || result.workspace === null) {
    // v1 keeps the 500-op cap: a file that needs more is refused with its own clear message, never split or raised.
    const tooLarge = result.report.errors.find((entry) => entry.code === 'TOO_LARGE');
    return {
      status: 422,
      body: {
        error: 'Unprocessable Entity',
        message: tooLarge ? tooLarge.message : 'Fix the errors in your file, then choose it again.',
        code: 'IMPORT_INVALID',
        errors: result.report.errors,
      },
    };
  }

  const insertWorkspace = async () => {
    const slug = `${slugBase(trimmed)}-${randomBytes(3).toString('hex')}`;
    await client.query('SAVEPOINT import_workspace');
    try {
      const res = await client.query(
        `INSERT INTO workspaces (org_id, name, slug, created_by, workflow_definition, entity_labels, dashboard_text, settings)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb)
         RETURNING id, name, slug`,
        [
          orgId,
          trimmed,
          slug,
          userId,
          JSON.stringify(result.workspace.workflow_definition),
          JSON.stringify(result.workspace.entity_labels),
          JSON.stringify(result.workspace.dashboard_text),
          JSON.stringify(result.workspace.settings),
        ]
      );
      await client.query('RELEASE SAVEPOINT import_workspace');
      return res.rows[0];
    } catch (err) {
      if (err.code !== '23505') throw err;
      await client.query('ROLLBACK TO SAVEPOINT import_workspace');
      return null;
    }
  };

  const workspace = (await insertWorkspace()) ?? (await insertWorkspace());
  if (workspace === null) {
    return {
      status: 409,
      body: { error: 'Conflict', message: 'Could not choose a free workspace address. Try again.', code: 'SLUG_TAKEN' },
    };
  }

  const applied = await applyChangeSet(client, {
    orgId,
    workspaceId: workspace.id,
    ops: result.ops,
    expected: {},
    checkVersions: false,
    rejectCycles: false,
    widenRange: false,
  });
  if (applied.status !== 200) return applied;

  return { status: 201, body: { workspace: { id: workspace.id, name: workspace.name, slug: workspace.slug } } };
}
