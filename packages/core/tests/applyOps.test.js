import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOps,
  validateOps,
  payloadToModel,
  modelToPayload,
  emptyModel,
  apiToRoadmap,
  OP_TYPES,
  OPS_JSON_SCHEMA,
} from '../src/index.js';
import { uuid, makeNewId, payload, G1, P1, P2, SIBLING } from './helpers/editFixtures.js';

const TODAY = '15/04/2026';

const model = () => payloadToModel(payload());
const run = (ops, expected, opts = {}) => applyOps(model(), ops, { newId: makeNewId(), expected, ...opts });
const codes = (result) => result.errors.map((e) => e.code);

function assertNothingResolved(result) {
  assert.equal(result.ok, false);
  assert.equal(result.inverse, null);
  assert.deepEqual(result.resolved.projects, { insert: [], update: [], delete: [] });
  assert.deepEqual(result.resolved.groups, { insert: [], update: [], delete: [] });
  assert.deepEqual(result.resolved.milestones, { upsert: [] });
  assert.deepEqual(result.resolved.dependencies, { insert: [], delete: [] });
  assert.equal(result.resolved.settings, null);
}

// --- tracer: one milestone date through payload, applyOps and into the Lite config ---
test('tracer: milestone.set moves one date through payload, applyOps, payload and apiToRoadmap', () => {
  const result = run([{ op: 'milestone.set', task: P1, key: 'M2', date: '2026-07-20' }], { [P1]: 3 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.resolved.milestones.upsert.length, 1);
  assert.deepEqual(result.resolved.milestones.upsert[0], { projectId: P1, key: 'M2', date: '2026-07-20' });
  assert.equal(result.versions[P1], 4);
  assert.deepEqual(result.touched, { projects: [P1], groups: [] });

  const next = modelToPayload(result.model);
  assert.equal(next.projects.find((p) => p.id === P1).milestones.M2, '2026-07-20');
  assert.equal(next.projects.find((p) => p.id === P1).version, 4);
  const config = apiToRoadmap(next, { today: TODAY });
  const portal = config.DELIVERABLES.find((d) => d.name === 'Portal');
  assert.equal(portal.milestones.M2, '20/07/2026');
  // Nothing else changed.
  const before = apiToRoadmap(payload(), { today: TODAY });
  assert.deepEqual(config.DELIVERABLES.find((d) => d.name === 'Billing'), before.DELIVERABLES.find((d) => d.name === 'Billing'));
});

test('applyOps never mutates the input model', () => {
  const m = model();
  const snapshot = structuredClone(modelToPayload(m));
  applyOps(m, [{ op: 'milestone.set', task: P1, key: 'M2', date: '2026-07-20' }], { newId: makeNewId(), expected: { [P1]: 3 } });
  assert.deepEqual(modelToPayload(m), snapshot);
});

// --- versions ---
test('CONFLICT: a stale expected version fails the whole set and resolves nothing', () => {
  const result = run([{ op: 'milestone.set', task: P1, key: 'M2', date: '2026-07-20' }], { [P1]: 2 });
  assertNothingResolved(result);
  assert.deepEqual(codes(result), ['CONFLICT']);
  assert.deepEqual(result.errors[0].conflicts, [{ kind: 'project', id: P1, expected: 2, actual: 3 }]);
});

test('CONFLICT: lists every conflicting entity in one error', () => {
  const result = run([
    { op: 'milestone.set', task: P1, key: 'M2', date: '2026-07-20' },
    { op: 'milestone.set', task: P2, key: 'M2', date: '2026-09-01' },
  ], { [P1]: 1, [P2]: 1 });
  assert.deepEqual(codes(result), ['CONFLICT']);
  assert.deepEqual(result.errors[0].conflicts.map((c) => c.id), [P1, P2]);
});

test('CONFLICT: a stale entity fails the set even when another op in it is current', () => {
  const result = run([
    { op: 'milestone.set', task: P1, key: 'M2', date: '2026-07-20' },
    { op: 'milestone.set', task: P2, key: 'M2', date: '2026-09-01' },
  ], { [P1]: 3, [P2]: 4 });
  assertNothingResolved(result);
  assert.deepEqual(result.errors[0].conflicts.map((c) => c.id), [P2]);
});

test('MISSING_VERSION: a directly targeted entity absent from expected fails the set', () => {
  const result = run([{ op: 'milestone.set', task: P1, key: 'M2', date: '2026-07-20' }], {});
  assertNothingResolved(result);
  assert.deepEqual(codes(result), ['MISSING_VERSION']);
  assert.equal(result.errors[0].id, P1);
  assert.equal(result.errors[0].opIndex, 0);
});

test('MISSING_VERSION: an absent expected map behaves like an empty one', () => {
  const result = applyOps(model(), [{ op: 'milestone.set', task: P1, key: 'M2', date: '2026-07-20' }], { newId: makeNewId() });
  assert.deepEqual(codes(result), ['MISSING_VERSION']);
});

test('checkVersions false skips the version check (internal callers only)', () => {
  const result = applyOps(model(), [{ op: 'milestone.set', task: P1, key: 'M2', date: '2026-07-20' }], { newId: makeNewId(), checkVersions: false });
  assert.equal(result.ok, true);
});

test('versions: two ops on one project bump its version once and list it once in touched', () => {
  const result = run([
    { op: 'milestone.set', task: P1, key: 'M2', date: '2026-07-20' },
    { op: 'task.update', id: P1, patch: { name: 'Portal v2' } },
  ], { [P1]: 3 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.versions[P1], 4);
  assert.deepEqual(result.touched.projects, [P1]);
  assert.equal(modelToPayload(result.model).projects.find((p) => p.id === P1).version, 4);
});

test('NOT_FOUND: an id that is not in this workspace model (a sibling workspace) is NOT_FOUND', () => {
  const result = run([{ op: 'milestone.set', task: SIBLING, key: 'M2', date: '2026-07-20' }], { [SIBLING]: 1 });
  assertNothingResolved(result);
  assert.deepEqual(codes(result), ['NOT_FOUND']);
});

test('UNKNOWN_REF: a ref that was never created is UNKNOWN_REF', () => {
  const result = run([{ op: 'milestone.set', task: 'ghost', key: 'M2', date: '2026-07-20' }], {});
  assert.deepEqual(codes(result), ['UNKNOWN_REF']);
});

// --- milestone.set rules ---
for (const key of ['S1', 'NS', 'ZZ', '__proto__']) {
  test(`UNKNOWN_MILESTONE: ${key} is not a workflow milestone key`, () => {
    const result = run([{ op: 'milestone.set', task: P1, key, date: '2026-07-20' }], { [P1]: 3 });
    assert.deepEqual(codes(result), ['UNKNOWN_MILESTONE']);
  });
}

for (const date of ['2026-02-30', '2101-01-01', '1999-12-31', '2026-1-5', '15/03/2026', '']) {
  test(`INVALID_DATE: ${JSON.stringify(date)} is rejected with the range message`, () => {
    const result = run([{ op: 'milestone.set', task: P1, key: 'M2', date }], { [P1]: 3 });
    assertNothingResolved(result);
    assert.deepEqual(codes(result), ['INVALID_DATE']);
    assert.equal(result.errors[0].message, 'Enter a date between 2000 and 2100.');
  });
}

test('null date clears the planned date and keeps the row; a deliverable with no dates is valid', () => {
  const result = run([
    { op: 'milestone.set', task: P2, key: 'START', date: null },
    { op: 'milestone.set', task: P2, key: 'M1', date: null },
    { op: 'milestone.set', task: P2, key: 'M2', date: null },
  ], { [P2]: 5 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.milestones.upsert.map((r) => r.date), [null, null, null]);
  const next = modelToPayload(result.model).projects.find((p) => p.id === P2);
  assert.deepEqual(next.milestones, { START: null, M1: null, M2: null });
  const config = apiToRoadmap(modelToPayload(result.model), { today: TODAY });
  assert.deepEqual(config.DELIVERABLES.find((d) => d.name === 'Billing').milestones, {});
});

test('milestone.set twice on one key resolves one upsert row holding the last date', () => {
  const result = run([
    { op: 'milestone.set', task: P1, key: 'M2', date: '2026-07-20' },
    { op: 'milestone.set', task: P1, key: 'M2', date: '2026-07-25' },
  ], { [P1]: 3 });
  assert.deepEqual(result.resolved.milestones.upsert, [{ projectId: P1, key: 'M2', date: '2026-07-25' }]);
});

// --- D-07 order warning ---
test('MILESTONE_ORDER: a date earlier than the previous dated milestone warns and never errors', () => {
  const result = run([{ op: 'milestone.set', task: P1, key: 'M2', date: '2026-04-01' }], { [P1]: 3 });
  assert.equal(result.ok, true);
  assert.equal(result.warnings.length, 1);
  assert.deepEqual(result.warnings[0], {
    code: 'MILESTONE_ORDER', opIndex: 0, task: P1, name: 'Portal', key: 'M2', previousKey: 'M1',
  });
});

test('MILESTONE_ORDER: compares with the nearest earlier DATED milestone (skips an undated one)', () => {
  const result = run([
    { op: 'milestone.set', task: P2, key: 'M1', date: null },
    { op: 'milestone.set', task: P2, key: 'M2', date: '2026-02-15' },
  ], { [P2]: 5 });
  assert.equal(result.warnings.length, 1);
  assert.equal(result.warnings[0].previousKey, 'START');
});

test('MILESTONE_ORDER: two milestones of one deliverable on the same date give no warning (adjacency edge)', () => {
  const result = run([{ op: 'milestone.set', task: P1, key: 'M2', date: '2026-04-15' }], { [P1]: 3 });
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings, []);
});

test('MILESTONE_ORDER: a later date and a null date give no warning', () => {
  const later = run([{ op: 'milestone.set', task: P1, key: 'M2', date: '2026-12-01' }], { [P1]: 3 });
  assert.deepEqual(later.warnings, []);
  const cleared = run([{ op: 'milestone.set', task: P1, key: 'M1', date: null }], { [P1]: 3 });
  assert.deepEqual(cleared.warnings, []);
});

// --- D-25 range widening ---
test('D-25: a date before the explicit range widens start_month, a date after widens end_month', () => {
  const early = run([{ op: 'milestone.set', task: P1, key: 'START', date: '2025-11-10' }], { [P1]: 3 });
  assert.deepEqual(early.resolved.settings, { startMonth: '11/2025', endMonth: '12/2026' });
  assert.deepEqual(early.model.workspace.settings, { start_month: '11/2025', end_month: '12/2026' });
  assert.equal(early.warnings.some((w) => w.code === 'RANGE_WIDENED'), true);
  const late = run([{ op: 'milestone.set', task: P1, key: 'M2', date: '2027-02-01' }], { [P1]: 3 });
  assert.deepEqual(late.resolved.settings, { startMonth: '01/2026', endMonth: '02/2027' });
});

test('D-25: a date inside the range does not touch settings', () => {
  const result = run([{ op: 'milestone.set', task: P1, key: 'M2', date: '2026-12-31' }], { [P1]: 3 });
  assert.equal(result.resolved.settings, null);
  assert.equal(result.warnings.some((w) => w.code === 'RANGE_WIDENED'), false);
});

test('D-25: widenRange false never widens', () => {
  const result = run([{ op: 'milestone.set', task: P1, key: 'M2', date: '2030-01-01' }], { [P1]: 3 }, { widenRange: false });
  assert.equal(result.ok, true);
  assert.equal(result.resolved.settings, null);
  assert.deepEqual(result.model.workspace.settings, { start_month: '01/2026', end_month: '12/2026' });
});

test('D-25: with no explicit start/end month the range stays derived and is not written', () => {
  const m = payloadToModel(payload({ settings: {} }));
  const result = applyOps(m, [{ op: 'milestone.set', task: P1, key: 'M2', date: '2030-01-01' }], { newId: makeNewId(), expected: { [P1]: 3 } });
  assert.equal(result.ok, true);
  assert.equal(result.resolved.settings, null);
});

// --- name-only task.update (full patch rules are covered with Task 2) ---
test('task.update name: trims the name and resolves one project update row', () => {
  const result = run([{ op: 'task.update', id: P1, patch: { name: '  Portal v2  ' } }], { [P1]: 3 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.resolved.projects.update.length, 1);
  assert.equal(result.resolved.projects.update[0].name, 'Portal v2');
  assert.equal(result.model.projects.get(P1).name, 'Portal v2');
});

test('task.update name: a name used by another deliverable is DUPLICATE_NAME, the same name on itself is not', () => {
  const dup = run([{ op: 'task.update', id: P1, patch: { name: 'Billing' } }], { [P1]: 3 });
  assert.deepEqual(codes(dup), ['DUPLICATE_NAME']);
  assert.equal(dup.errors[0].message, 'A deliverable named "Billing" already exists. Names must be unique.');
  const same = run([{ op: 'task.update', id: P1, patch: { name: 'Portal' } }], { [P1]: 3 });
  assert.equal(same.ok, true);
});

test('task.update name: an all-whitespace name is EMPTY_NAME', () => {
  const result = run([{ op: 'task.update', id: P1, patch: { name: '   ' } }], { [P1]: 3 });
  assert.deepEqual(codes(result), ['EMPTY_NAME']);
});

// --- inverse of the Task 1 ops ---
test('inverse: milestone.set restores the previous date, targeting the predicted post-version', () => {
  const result = run([{ op: 'milestone.set', task: P1, key: 'M1', date: '2026-04-20' }], { [P1]: 3 });
  assert.deepEqual(result.inverse, {
    ops: [{ op: 'milestone.set', task: P1, key: 'M1', date: '2026-04-15' }],
    expected: { [P1]: 4 },
  });
});

test('inverse: milestone.set on a key with no previous date restores null; a name update restores the old name', () => {
  const result = run([
    { op: 'milestone.set', task: P1, key: 'M2', date: '2026-07-20' },
    { op: 'task.update', id: P1, patch: { name: 'Renamed' } },
  ], { [P1]: 3 });
  assert.deepEqual(result.inverse.ops, [
    { op: 'task.update', id: P1, patch: { name: 'Portal' } },
    { op: 'milestone.set', task: P1, key: 'M2', date: null },
  ]);
  assert.deepEqual(result.inverse.expected, { [P1]: 4 });
});

// --- validateOps / shape rules (T-03-01, T-03-02) ---
test('validateOps: empty ops is one INVALID_OP error with the exact message', () => {
  const errors = validateOps({ ops: [] });
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, 'INVALID_OP');
  assert.equal(errors[0].message, 'A change set needs at least one op.');
  const result = run([], {});
  assertNothingResolved(result);
  assert.deepEqual(codes(result), ['INVALID_OP']);
});

test('OP_TYPES holds exactly the ten D-22 names, frozen', () => {
  assert.deepEqual([...OP_TYPES], [
    'group.create', 'group.rename', 'group.move', 'group.delete', 'task.create', 'task.update', 'task.delete',
    'milestone.set', 'dependency.add', 'dependency.remove',
  ]);
  assert.equal(Object.isFrozen(OP_TYPES), true);
});

test('validateOps: unknown op name, extra field and wrong types are INVALID_OP with the op index', () => {
  const bad = [
    { op: 'task.rename', id: P1 },
    { op: 'milestone.set', task: P1, key: 'M1', date: null, extra: 1 },
    { op: 'milestone.set', task: 5, key: 'M1', date: null },
    { op: 'milestone.set', task: P1, key: 'M1', date: 20260101 },
    { op: 'milestone.set', task: P1, key: 'M1' },
    { op: 'task.update', id: 'not-a-uuid', patch: { name: 'x' } },
    { op: 'task.update', id: P1, patch: {} },
    { op: 'task.update', id: P1, patch: { name: 'x', color: 'red' } },
    { op: 'task.update', id: P1, patch: { atRisk: 'yes' } },
    { op: 'task.create', name: 'x', group: '' },
    { op: 'task.create', name: 'x', tags: 'a,b' },
    { op: 'task.create', name: 'x', milestones: { START: 5 } },
    { op: 'group.move', id: G1, toIndex: -1 },
    { op: 'group.move', id: G1, toIndex: 1.5 },
    { op: 'dependency.add', task: P1, dependsOn: P2, fromMilestone: '' },
    'milestone.set',
    null,
  ];
  for (const op of bad) {
    const errors = validateOps({ ops: [op] });
    assert.equal(errors.length > 0, true, `expected an error for ${JSON.stringify(op)}`);
    assert.equal(errors.every((e) => e.code === 'INVALID_OP' && e.opIndex === 0), true, JSON.stringify(errors));
  }
});

test('validateOps: group as an empty string is INVALID_OP before the reducer runs (D-15)', () => {
  const result = applyOps(model(), [{ op: 'task.create', name: 'x', group: '' }], { newId: makeNewId() });
  assert.deepEqual(codes(result), ['INVALID_OP']);
});

test('validateOps: top-level shape, unknown keys, expected values and more than 500 ops', () => {
  assert.equal(validateOps(null).length, 1);
  assert.equal(validateOps([]).length, 1);
  assert.equal(validateOps({ ops: 'x' }).length, 1);
  assert.equal(validateOps({ ops: [{ op: 'task.delete', id: P1 }], extra: true }).length, 1);
  assert.equal(validateOps({ ops: [{ op: 'task.delete', id: P1 }], expected: { [P1]: 0 } }).length, 1);
  assert.equal(validateOps({ ops: [{ op: 'task.delete', id: P1 }], expected: { [P1]: 1.5 } }).length, 1);
  assert.equal(validateOps({ ops: [{ op: 'task.delete', id: P1 }], expected: { x: 1 } }).length, 1);
  assert.equal(validateOps({ ops: [{ op: 'task.delete', id: P1 }], expected: { [P1]: 1 } }).length, 0);
  const many = Array.from({ length: 501 }, () => ({ op: 'task.delete', id: P1 }));
  assert.equal(validateOps({ ops: many }).length, 1);
  assert.equal(validateOps({ ops: many.slice(0, 500) }).length, 0);
});

test('validateOps accepts one valid example of every op', () => {
  const ops = [
    { op: 'group.create', ref: 'g1', name: 'G', position: 0, nonFilterable: true },
    { op: 'group.rename', id: G1, name: 'G' },
    { op: 'group.move', id: G1, toIndex: 0 },
    { op: 'group.delete', id: G1 },
    { op: 'task.create', ref: 't1', name: 'T', group: 'g1', atRisk: false, descoped: false, showInTimeline: true, tags: ['a'], link: null, milestones: { START: '2026-01-01', M1: null } },
    { op: 'task.update', id: P1, patch: { name: 'x', group: null, atRisk: true, descoped: false, showInTimeline: true, tags: [], link: 'https://example.com' } },
    { op: 'task.delete', id: P1 },
    { op: 'milestone.set', task: 't1', key: 'M1', date: null },
    { op: 'dependency.add', task: 't1', dependsOn: P2, fromMilestone: 'M1', toMilestone: null },
    { op: 'dependency.remove', task: P1, dependsOn: P2 },
  ];
  assert.deepEqual(validateOps({ ops }), []);
});

test('OPS_JSON_SCHEMA is a plain object with one oneOf branch per op and no additional properties', () => {
  const branches = OPS_JSON_SCHEMA.properties.ops.items.oneOf;
  assert.deepEqual(branches.map((b) => b.properties.op.const), [...OP_TYPES]);
  for (const branch of branches) assert.equal(branch.additionalProperties, false);
  assert.equal(OPS_JSON_SCHEMA.additionalProperties, false);
  assert.equal(OPS_JSON_SCHEMA.properties.ops.maxItems, 500);
  assert.deepEqual(JSON.parse(JSON.stringify(OPS_JSON_SCHEMA)), OPS_JSON_SCHEMA);
});

test('prototype-looking ids and keys never reach a lookup as properties', () => {
  const result = run([{ op: 'milestone.set', task: 'constructor', key: 'M1', date: null }], { __proto__: undefined });
  assert.deepEqual(codes(result), ['UNKNOWN_REF']);
  const bad = validateOps({ ops: [{ op: 'task.delete', id: P1 }], expected: JSON.parse('{"__proto__": 1}') });
  assert.equal(bad.length, 1);
});

// --- editModel ---
test('editModel: modelToPayload(payloadToModel(p)) deep-equals a well-formed payload', () => {
  const p = payload();
  assert.deepEqual(modelToPayload(payloadToModel(p)), p);
});

test('editModel: payload orders groups by position, projects by display order then name, milestone keys in workflow order', () => {
  const p = payload();
  p.groups = [{ id: uuid(102), name: 'B', position: 1, version: 1 }, { id: G1, name: 'A', position: 0, version: 1 }];
  p.projects[0].milestones = { M2: '2026-09-01', START: '2026-02-01', M1: '2026-04-15' };
  p.projects[1].display_order = 0;
  const out = modelToPayload(payloadToModel(p));
  assert.deepEqual(out.groups.map((g) => g.id), [G1, uuid(102)]);
  assert.deepEqual(out.projects.map((x) => x.name), ['Billing', 'Portal']);
  assert.deepEqual(Object.keys(out.projects.find((x) => x.name === 'Portal').milestones), ['START', 'M1', 'M2']);
});

test('editModel: dependency from/to are written only when set, position follows list order, group_name is derived', () => {
  const p = payload();
  p.projects[1].dependencies = [{ task: 'Portal', task_id: P1 }, { task: 'Portal', task_id: P1, from: 'START', to: 'M2' }];
  const m = payloadToModel(p);
  assert.deepEqual(m.dependencies.map((d) => [d.taskId, d.dependsOnId, d.fromMilestone, d.toMilestone, d.position]), [
    [P2, P1, null, null, 0],
    [P2, P1, 'START', 'M2', 1],
  ]);
  const out = modelToPayload(m);
  assert.deepEqual(out.projects[1].dependencies, p.projects[1].dependencies);
  assert.equal(out.projects[0].group_name, 'Platform');
  assert.equal(out.projects[1].group_name, null);
});

test('editModel: emptyModel has no groups, projects or dependencies and the default workflow when none is given', () => {
  const m = emptyModel({ workspace: { id: 'w', name: 'W' } });
  assert.equal(m.groups.size, 0);
  assert.equal(m.projects.size, 0);
  assert.deepEqual(m.dependencies, []);
  assert.equal(m.workspace.workflow.some((item) => item.type === 'milestone'), true);
  assert.equal(modelToPayload(m).projects.length, 0);
});
