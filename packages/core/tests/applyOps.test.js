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
import { uuid, makeNewId, payload, payloadWithChain, payloadWithGroups, G1, G2, G3, P1, P2, P3, SIBLING } from './helpers/editFixtures.js';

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

// --- Task 2: task.create ---
const emptyPayload = () => ({ ...payload(), projects: [] });
const emptyRun = (ops, opts = {}) => applyOps(payloadToModel(emptyPayload()), ops, { newId: makeNewId(), ...opts });

test('task.create: trims the name, starts at version 1, appends display order and maps the ref to the injected id', () => {
  const result = run([{ op: 'task.create', ref: 't1', name: '  Checkout  ' }], {});
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  const id = uuid(500);
  assert.deepEqual(result.created, { t1: id });
  assert.equal(result.versions[id], 1);
  assert.deepEqual(result.touched.projects, []);
  assert.equal(result.resolved.projects.insert.length, 1);
  assert.deepEqual(result.resolved.projects.insert[0], {
    id, name: 'Checkout', groupId: null, atRisk: false, descoped: false, showInTimeline: true,
    tags: [], link: null, displayOrder: 2,
  });
  const row = modelToPayload(result.model).projects.find((p) => p.id === id);
  assert.equal(row.version, 1);
  assert.equal(row.name, 'Checkout');
  assert.deepEqual(result.inverse, { ops: [{ op: 'task.delete', id }], expected: { [id]: 1 } });
});

test('task.create: the first deliverable of an empty workspace gets display order 0', () => {
  const result = emptyRun([{ op: 'task.create', name: 'Portal' }]);
  assert.equal(result.resolved.projects.insert[0].displayOrder, 0);
});

test('task.create: a second deliverable with the exact same trimmed name is DUPLICATE_NAME, a different case is allowed', () => {
  const dup = emptyRun([{ op: 'task.create', name: 'Portal' }, { op: 'task.create', name: ' Portal ' }]);
  assertNothingResolved(dup);
  assert.deepEqual(codes(dup), ['DUPLICATE_NAME']);
  assert.equal(dup.errors[0].opIndex, 1);
  assert.equal(dup.errors[0].message, 'A deliverable named "Portal" already exists. Names must be unique.');
  const cased = emptyRun([{ op: 'task.create', name: 'Portal' }, { op: 'task.create', name: 'portal' }]);
  assert.equal(cased.ok, true);
});

test('task.create: no Unicode normalization is applied to names (precomposed and decomposed differ)', () => {
  const result = emptyRun([{ op: 'task.create', name: '\u00e9' }, { op: 'task.create', name: 'e\u0301' }]);
  assert.equal(result.ok, true);
});

test('task.create: a name of 200 code points passes, 201 is NAME_TOO_LONG, whitespace is EMPTY_NAME', () => {
  assert.equal(emptyRun([{ op: 'task.create', name: 'a'.repeat(200) }]).ok, true);
  assert.equal(emptyRun([{ op: 'task.create', name: '\u{1F600}'.repeat(200) }]).ok, true);
  const long = emptyRun([{ op: 'task.create', name: 'a'.repeat(201) }]);
  assert.deepEqual(codes(long), ['NAME_TOO_LONG']);
  assert.deepEqual(codes(emptyRun([{ op: 'task.create', name: '\u{1F600}'.repeat(201) }])), ['NAME_TOO_LONG']);
  assert.deepEqual(codes(emptyRun([{ op: 'task.create', name: '  \t ' }])), ['EMPTY_NAME']);
});

test('task.create: links must be http(s) and unchanged by trimming, at most 2048 characters', () => {
  assert.equal(emptyRun([{ op: 'task.create', name: 'A', link: 'https://example.com' }]).ok, true);
  assert.equal(emptyRun([{ op: 'task.create', name: 'A', link: null }]).ok, true);
  for (const link of ['javascript:alert(1)', 'ftp://example.com', 'example.com', ' https://example.com', '', 'https://example.com/' + 'a'.repeat(2048)]) {
    const result = emptyRun([{ op: 'task.create', name: 'A', link }]);
    assert.deepEqual(codes(result), ['INVALID_LINK'], JSON.stringify(link));
    assert.equal(result.errors[0].message, 'Enter a link that starts with http:// or https://.');
  }
});

test('task.create: tags are trimmed, each 1 to 60 characters, at most 50', () => {
  const ok = emptyRun([{ op: 'task.create', name: 'A', tags: [' web ', 'a'.repeat(60)] }]);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.resolved.projects.insert[0].tags, ['web', 'a'.repeat(60)]);
  assert.equal(emptyRun([{ op: 'task.create', name: 'A', tags: Array.from({ length: 50 }, (_, i) => 't' + i) }]).ok, true);
  for (const tags of [[''], ['   '], ['a'.repeat(61)], Array.from({ length: 51 }, (_, i) => 't' + i)]) {
    assert.deepEqual(codes(emptyRun([{ op: 'task.create', name: 'A', tags }])), ['INVALID_TAG']);
  }
});

test('task.create: group is an existing id, null or omitted; an unknown id is NOT_FOUND and an unknown ref UNKNOWN_REF', () => {
  const grouped = run([{ op: 'task.create', name: 'A', group: G1 }], {});
  assert.equal(grouped.resolved.projects.insert[0].groupId, G1);
  assert.equal(run([{ op: 'task.create', name: 'A', group: null }], {}).resolved.projects.insert[0].groupId, null);
  assert.equal(run([{ op: 'task.create', name: 'A' }], {}).resolved.projects.insert[0].groupId, null);
  assert.deepEqual(codes(run([{ op: 'task.create', name: 'A', group: uuid(777) }], {})), ['NOT_FOUND']);
  assert.deepEqual(codes(run([{ op: 'task.create', name: 'A', group: 'g9' }], {})), ['UNKNOWN_REF']);
});

test('task.create: flags default (atRisk false, descoped false, showInTimeline true) and can be set', () => {
  const set = run([{ op: 'task.create', name: 'A', atRisk: true, descoped: true, showInTimeline: false }], {});
  const row = set.resolved.projects.insert[0];
  assert.deepEqual([row.atRisk, row.descoped, row.showInTimeline], [true, true, false]);
});

test('task.create: milestones are upserted when dated, warnings follow workflow order whatever the key order', () => {
  const result = run([{
    op: 'task.create', ref: 't1', name: 'A',
    milestones: { M2: '2026-02-01', M1: '2026-03-01', START: '2026-04-01' },
  }], {});
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.warnings.map((w) => [w.code, w.key, w.previousKey]), [
    ['MILESTONE_ORDER', 'M1', 'START'],
    ['MILESTONE_ORDER', 'M2', 'M1'],
  ]);
  assert.deepEqual(result.resolved.milestones.upsert.map((r) => r.key), ['START', 'M1', 'M2']);
  const id = result.created.t1;
  assert.deepEqual(Object.keys(modelToPayload(result.model).projects.find((p) => p.id === id).milestones), ['START', 'M1', 'M2']);
});

test('task.create: a null milestone date writes no row, bad keys and dates are errors', () => {
  const nulls = run([{ op: 'task.create', name: 'A', milestones: { START: null, M1: '2026-03-01' } }], {});
  assert.deepEqual(nulls.resolved.milestones.upsert.map((r) => r.key), ['M1']);
  assert.deepEqual(codes(run([{ op: 'task.create', name: 'A', milestones: { S1: '2026-03-01' } }], {})), ['UNKNOWN_MILESTONE']);
  assert.deepEqual(codes(run([{ op: 'task.create', name: 'A', milestones: { M1: '2026-02-30' } }], {})), ['INVALID_DATE']);
});

test('task.create: dates outside the explicit range widen it', () => {
  const result = run([{ op: 'task.create', name: 'A', milestones: { START: '2025-06-01' } }], {});
  assert.deepEqual(result.resolved.settings, { startMonth: '06/2025', endMonth: '12/2026' });
});

test('refs: an op can use a created deliverable by ref without an expected version', () => {
  const result = run([
    { op: 'task.create', ref: 't1', name: 'A' },
    { op: 'milestone.set', task: 't1', key: 'M1', date: '2026-05-05' },
  ], {});
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.model.projects.get(result.created.t1).milestones.M1, '2026-05-05');
  assert.equal(result.versions[result.created.t1], 1);
});

test('refs: a ref used before its creating op is UNKNOWN_REF and a ref created twice is DUPLICATE_REF', () => {
  const early = run([
    { op: 'milestone.set', task: 't1', key: 'M1', date: '2026-05-05' },
    { op: 'task.create', ref: 't1', name: 'A' },
  ], {});
  assert.deepEqual(codes(early), ['UNKNOWN_REF']);
  const twice = run([{ op: 'task.create', ref: 't1', name: 'A' }, { op: 'task.create', ref: 't1', name: 'B' }], {});
  assert.deepEqual(codes(twice), ['DUPLICATE_REF']);
  assert.equal(twice.errors[0].opIndex, 1);
});

test('refs: a failed create does not bury the real error under UNKNOWN_REF follow-ups', () => {
  const result = run([
    { op: 'task.create', ref: 't1', name: '' },
    { op: 'milestone.set', task: 't1', key: 'M1', date: '2026-05-05' },
  ], {});
  assert.deepEqual(codes(result), ['EMPTY_NAME']);
});

test('task.create: without opts.newId it fails loudly instead of inventing ids', () => {
  assert.throws(() => applyOps(model(), [{ op: 'task.create', name: 'A' }], {}), /newId/);
});

// --- Task 2: task.update (full patch) ---
test('task.update: patches group, flags, tags and link and resolves one update row with the final values', () => {
  const result = run([{ op: 'task.update', id: P1, patch: { group: null, atRisk: true, descoped: true, showInTimeline: false, tags: [' a ', 'b'], link: 'https://example.com/x' } }], { [P1]: 3 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.projects.update, [{
    id: P1, name: 'Portal', groupId: null, atRisk: true, descoped: true, showInTimeline: false,
    tags: ['a', 'b'], link: 'https://example.com/x', displayOrder: 0,
  }]);
  assert.deepEqual(result.versions, { [P1]: 4 });
});

test('task.update: group can be set to an existing group and cleared with null', () => {
  assert.equal(run([{ op: 'task.update', id: P2, patch: { group: G1 } }], { [P2]: 5 }).model.projects.get(P2).groupId, G1);
  assert.equal(run([{ op: 'task.update', id: P1, patch: { group: null } }], { [P1]: 3 }).model.projects.get(P1).groupId, null);
  assert.deepEqual(codes(run([{ op: 'task.update', id: P1, patch: { group: uuid(777) } }], { [P1]: 3 })), ['NOT_FOUND']);
});

test('task.update: link null clears it, bad links and tags are rejected like on create', () => {
  assert.equal(run([{ op: 'task.update', id: P2, patch: { link: null } }], { [P2]: 5 }).model.projects.get(P2).link, null);
  assert.deepEqual(codes(run([{ op: 'task.update', id: P2, patch: { link: 'javascript:alert(1)' } }], { [P2]: 5 })), ['INVALID_LINK']);
  assert.deepEqual(codes(run([{ op: 'task.update', id: P2, patch: { tags: ['  '] } }], { [P2]: 5 })), ['INVALID_TAG']);
});

test('task.update: the name check excludes the task itself and still rejects another deliverable name', () => {
  assert.equal(run([{ op: 'task.update', id: P1, patch: { name: 'Portal', atRisk: true } }], { [P1]: 3 }).ok, true);
  assert.deepEqual(codes(run([{ op: 'task.update', id: P1, patch: { name: 'Billing' } }], { [P1]: 3 })), ['DUPLICATE_NAME']);
});

test('task.update: the inverse restores exactly the previous values of the patched fields', () => {
  const result = run([{ op: 'task.update', id: P1, patch: { group: null, atRisk: true, link: 'https://example.com' } }], { [P1]: 3 });
  assert.deepEqual(result.inverse, {
    ops: [{ op: 'task.update', id: P1, patch: { group: G1, atRisk: false, link: null } }],
    expected: { [P1]: 4 },
  });
});

// --- Task 2: task.delete ---
test('task.delete: removes the deliverable, lists it in resolved.projects.delete and leaves it out of touched', () => {
  const chain = applyOps(payloadToModel(payloadWithChain()), [{ op: 'task.delete', id: P3 }], { newId: makeNewId(), expected: { [P3]: 2 } });
  assert.equal(chain.ok, true, JSON.stringify(chain.errors));
  assert.deepEqual(chain.resolved.projects.delete, [P3]);
  assert.equal(chain.model.projects.has(P3), false);
  assert.equal(chain.touched.projects.includes(P3), false);
  assert.equal(Object.hasOwn(chain.versions, P3), false);
});

test('task.delete: a project with milestones, one inbound and one outbound edge cascades, touches the blocked task and builds the D-13 inverse', () => {
  const m = payloadToModel(payloadWithChain());
  const result = applyOps(m, [{ op: 'task.delete', id: P1 }], { newId: makeNewId(), expected: { [P1]: 3 } });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.projects.delete, [P1]);
  assert.equal(result.model.dependencies.some((d) => d.taskId === P1 || d.dependsOnId === P1), false);
  assert.deepEqual(result.touched.projects, [P2]);
  assert.deepEqual(result.versions, { [P2]: 6 });
  assert.equal(result.resolved.projects.update.length, 0);
  assert.deepEqual(result.inverse.ops, [
    {
      op: 'task.create', ref: 'restore_1', name: 'Portal', group: G1, atRisk: false, descoped: false,
      showInTimeline: true, tags: ['web'], link: null, milestones: { START: '2026-02-01', M1: '2026-04-15' },
      displayOrder: 0,
    },
    { op: 'dependency.add', task: 'restore_1', dependsOn: P3, fromMilestone: null, toMilestone: 'M1' },
    { op: 'dependency.add', task: P2, dependsOn: 'restore_1', fromMilestone: 'M1', toMilestone: null },
  ]);
  assert.deepEqual(result.inverse.expected, { [P2]: 6 });
  assert.equal(result.inverse.ops.filter((o) => o.op === 'task.create').length, 1);
  assert.equal(result.inverse.ops.filter((o) => o.op === 'dependency.add').length, 2);
});

test('task.delete: the undo puts the deliverable back at its old display order, not at the end', () => {
  const m = payloadToModel(payloadWithChain());
  const forward = applyOps(m, [{ op: 'task.delete', id: P2 }], { newId: makeNewId(), expected: { [P2]: 5 } });
  assert.equal(forward.ok, true, JSON.stringify(forward.errors));
  const back = applyOps(forward.model, forward.inverse.ops, { newId: makeNewId(900), expected: forward.inverse.expected });
  assert.equal(back.ok, true, JSON.stringify(back.errors));
  assert.deepEqual([...back.model.projects.values()].map((p) => [p.name, p.displayOrder]).sort((a, b) => a[1] - b[1]),
    [['Portal', 0], ['Billing', 1], ['Gateway', 2]]);
  const updated = back.resolved.projects.insert.find((p) => p.name === 'Billing');
  assert.equal(updated.displayOrder, 1);
});

test('task.create: displayOrder is optional, bounded and part of the schema', () => {
  const created = run([{ op: 'task.create', ref: 't1', name: 'Early', displayOrder: 0 }], {});
  assert.equal(created.ok, true, JSON.stringify(created.errors));
  assert.equal(created.resolved.projects.insert[0].displayOrder, 0);
  const last = run([{ op: 'task.create', ref: 't1', name: 'Late' }], {});
  assert.equal(last.resolved.projects.insert[0].displayOrder, 2);
  for (const bad of [-1, 1.5, '3', 2000000001]) {
    assert.ok(validateOps({ ops: [{ op: 'task.create', name: 'X', displayOrder: bad }] }).length > 0, String(bad));
  }
  assert.deepEqual(validateOps({ ops: [{ op: 'task.create', name: 'X', displayOrder: 2000000000 }] }), []);
  const branch = OPS_JSON_SCHEMA.properties.ops.items.oneOf.find((b) => b.properties.op.const === 'task.create');
  assert.deepEqual(branch.properties.displayOrder, { type: 'integer', minimum: 0, maximum: 2000000000 });
});

test('task.delete: two deletes number their restore refs in forward order and undo in reverse order', () => {
  const m = payloadToModel(payloadWithChain());
  const result = applyOps(m, [{ op: 'task.delete', id: P3 }, { op: 'task.delete', id: P2 }], { newId: makeNewId(), expected: { [P3]: 2, [P2]: 5 } });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  const refs = result.inverse.ops.filter((o) => o.op === 'task.create').map((o) => o.ref);
  assert.deepEqual(refs, ['restore_2', 'restore_1']);
});

test('task.delete: a deliverable created in the same set can be deleted again without leaving an insert', () => {
  const result = run([{ op: 'task.create', ref: 't1', name: 'Temp' }, { op: 'task.delete', id: uuid(500) }], {});
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.projects.insert, []);
  assert.deepEqual(result.resolved.projects.delete, []);
});

test('task.delete: a missing id is NOT_FOUND', () => {
  assert.deepEqual(codes(run([{ op: 'task.delete', id: SIBLING }], { [SIBLING]: 1 })), ['NOT_FOUND']);
});

test('task.delete: an edge captured at one delete that names a deliverable deleted later is re-pointed at its restore ref', () => {
  const m = payloadToModel(payloadWithChain());
  const result = applyOps(m, [{ op: 'task.delete', id: P1 }, { op: 'task.delete', id: P2 }], {
    newId: makeNewId(), expected: { [P1]: 3, [P2]: 5 },
  });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.touched, { projects: [], groups: [] });
  assert.deepEqual(result.inverse.ops.map((o) => [o.op, o.ref || o.task, o.name || o.dependsOn]), [
    ['task.create', 'restore_2', 'Billing'],
    ['task.create', 'restore_1', 'Portal'],
    ['dependency.add', 'restore_1', P3],
    ['dependency.add', 'restore_2', 'restore_1'],
  ]);
  assert.deepEqual(result.inverse.expected, {});
});

test('task.delete: edits made to a deliverable earlier in the set are covered by recreating it from its starting state', () => {
  const m = payloadToModel(payloadWithChain());
  const result = applyOps(m, [
    { op: 'task.update', id: P3, patch: { name: 'Gateway 2' } },
    { op: 'milestone.set', task: P3, key: 'M2', date: '2026-09-01' },
    { op: 'task.delete', id: P3 },
  ], { newId: makeNewId(), expected: { [P3]: 2 } });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.projects.update, []);
  assert.deepEqual(result.resolved.projects.delete, [P3]);
  const creates = result.inverse.ops.filter((o) => o.op === 'task.create');
  assert.equal(creates.length, 1);
  assert.equal(creates[0].name, 'Gateway');
  assert.deepEqual(creates[0].milestones, { START: '2026-01-10', M1: '2026-03-10' });
  assert.equal(result.inverse.ops.some((o) => o.op === 'task.update' || o.op === 'milestone.set'), false);
});

test('task.delete: a deliverable created and deleted in one set leaves no undo ops behind', () => {
  const result = run([
    { op: 'task.create', ref: 't1', name: 'Temp' },
    { op: 'milestone.set', task: 't1', key: 'M1', date: '2026-05-05' },
    { op: 'task.delete', id: uuid(500) },
  ], {});
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.inverse, { ops: [], expected: {} });
  assert.deepEqual(result.resolved.milestones.upsert, []);
  assert.deepEqual(result.created, {});
});

// --- dependency.add / dependency.remove (D-08) ---
const chainRun = (ops, expected, opts = {}) => applyOps(payloadToModel(payloadWithChain()), ops, { newId: makeNewId(), expected, ...opts });

test('dependency.add stores the keys as given and null for Lite defaults; only the blocked task is touched', () => {
  // Billing (P2) already depends on Portal from M1; Gateway is upstream of Portal, so neither edge closes a loop.
  const result = chainRun([
    { op: 'dependency.add', task: P2, dependsOn: P3, fromMilestone: 'M1', toMilestone: 'M2' },
    { op: 'dependency.add', task: P2, dependsOn: P1 },
  ], { [P2]: 5 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.dependencies.insert, [
    { taskId: P2, dependsOnId: P3, fromMilestone: 'M1', toMilestone: 'M2', position: 1 },
    { taskId: P2, dependsOnId: P1, fromMilestone: null, toMilestone: null, position: 2 },
  ]);
  assert.deepEqual(result.touched, { projects: [P2], groups: [] });
  assert.deepEqual(result.versions, { [P2]: 6 });
  const billing = modelToPayload(result.model).projects.find((p) => p.id === P2);
  assert.deepEqual(billing.dependencies, [
    { task: 'Portal', task_id: P1, from: 'M1' },
    { task: 'Gateway', task_id: P3, from: 'M1', to: 'M2' },
    { task: 'Portal', task_id: P1 },
  ]);
});

test('dependency.add appends after the highest position of the blocked task', () => {
  const result = chainRun([{ op: 'dependency.add', task: P2, dependsOn: P3 }], { [P2]: 5 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.resolved.dependencies.insert[0].position, 1);
});

test('SELF_DEPENDENCY: a deliverable cannot depend on itself', () => {
  const result = chainRun([{ op: 'dependency.add', task: P1, dependsOn: P1 }], { [P1]: 3 });
  assertNothingResolved(result);
  assert.deepEqual(codes(result), ['SELF_DEPENDENCY']);
});

test('DUPLICATE_DEPENDENCY: the same 4-tuple twice, NULL equal to NULL', () => {
  const again = chainRun([{ op: 'dependency.add', task: P1, dependsOn: P3, toMilestone: 'M1' }], { [P1]: 3 });
  assert.deepEqual(codes(again), ['DUPLICATE_DEPENDENCY']);
  assert.equal(again.errors[0].message, 'Gateway is already a dependency with these milestones.');
  const inSet = chainRun([
    { op: 'dependency.add', task: P2, dependsOn: P3 },
    { op: 'dependency.add', task: P2, dependsOn: P3, fromMilestone: null, toMilestone: null },
  ], { [P2]: 5 });
  assert.deepEqual(codes(inSet), ['DUPLICATE_DEPENDENCY']);
  assert.equal(inSet.errors[0].opIndex, 1);
});

test('the same blocker with different keys is a separate edge', () => {
  const result = chainRun([
    { op: 'dependency.add', task: P1, dependsOn: P3, toMilestone: 'M2' },
    { op: 'dependency.add', task: P1, dependsOn: P3, fromMilestone: 'M1', toMilestone: 'M1' },
  ], { [P1]: 3 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.resolved.dependencies.insert.length, 2);
});

test('dependency.add: unknown deliverables, refs and milestone keys are refused', () => {
  assert.deepEqual(codes(chainRun([{ op: 'dependency.add', task: P1, dependsOn: SIBLING }], { [P1]: 3 })), ['NOT_FOUND']);
  assert.deepEqual(codes(chainRun([{ op: 'dependency.add', task: P1, dependsOn: 'ghost' }], { [P1]: 3 })), ['UNKNOWN_REF']);
  const keys = chainRun([{ op: 'dependency.add', task: P2, dependsOn: P3, fromMilestone: 'S1', toMilestone: 'ZZ' }], { [P2]: 5 });
  assertNothingResolved(keys);
  assert.deepEqual(codes(keys), ['UNKNOWN_MILESTONE', 'UNKNOWN_MILESTONE']);
});

test('dependency.add needs the blocked task version, not the blocker version', () => {
  const missing = chainRun([{ op: 'dependency.add', task: P2, dependsOn: P3 }], {});
  assert.deepEqual(codes(missing), ['MISSING_VERSION']);
  assert.equal(missing.errors[0].id, P2);
  const ok = chainRun([{ op: 'dependency.add', task: P2, dependsOn: P3 }], { [P2]: 5 });
  assert.equal(ok.ok, true);
});

test('dependency.add works with refs created earlier in the set', () => {
  const result = chainRun([
    { op: 'task.create', ref: 't1', name: 'Reporting' },
    { op: 'dependency.add', task: 't1', dependsOn: P3 },
  ], {});
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.dependencies.insert, [{ taskId: result.created.t1, dependsOnId: P3, fromMilestone: null, toMilestone: null, position: 0 }]);
});

test('dependency.remove deletes the edge and bumps only the blocked task', () => {
  const result = chainRun([{ op: 'dependency.remove', task: P1, dependsOn: P3, toMilestone: 'M1' }], { [P1]: 3 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.dependencies.delete, [{ taskId: P1, dependsOnId: P3, fromMilestone: null, toMilestone: 'M1' }]);
  assert.deepEqual(result.touched, { projects: [P1], groups: [] });
  assert.deepEqual(result.inverse.ops, [{ op: 'dependency.add', task: P1, dependsOn: P3, fromMilestone: null, toMilestone: 'M1' }]);
  assert.deepEqual(result.inverse.expected, { [P1]: 4 });
});

test('dependency.remove of a missing edge is NOT_FOUND, also when the keys differ', () => {
  assert.deepEqual(codes(chainRun([{ op: 'dependency.remove', task: P1, dependsOn: P2 }], { [P1]: 3 })), ['NOT_FOUND']);
  assert.deepEqual(codes(chainRun([{ op: 'dependency.remove', task: P1, dependsOn: P3 }], { [P1]: 3 })), ['NOT_FOUND']);
});

test('removing then re-adding an edge in one set is allowed and leaves no row change', () => {
  const result = chainRun([
    { op: 'dependency.remove', task: P1, dependsOn: P3, toMilestone: 'M1' },
    { op: 'dependency.add', task: P1, dependsOn: P3, toMilestone: 'M1' },
  ], { [P1]: 3 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.dependencies, { insert: [], delete: [] });
  assert.deepEqual(modelToPayload(result.model).projects.find((p) => p.id === P1).dependencies, [{ task: 'Gateway', task_id: P3, to: 'M1' }]);
});

test('task.delete cascades its edges without repeating them as delete rows', () => {
  const result = chainRun([{ op: 'task.delete', id: P1 }], { [P1]: 3 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.dependencies, { insert: [], delete: [] });
});

test('task.delete after dependency.add in one set restores only the edges the deliverable started with', () => {
  const result = chainRun([
    { op: 'dependency.add', task: P1, dependsOn: P2, fromMilestone: 'M2', toMilestone: 'START' },
    { op: 'task.delete', id: P1 },
  ], { [P1]: 3 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  const adds = result.inverse.ops.filter((o) => o.op === 'dependency.add');
  assert.equal(adds.some((o) => o.dependsOn === P2 && o.task !== P2), false);
});

// --- group.create / group.rename / group.move / group.delete (D-14, D-16, D-18) ---
const groupRun = (ops, expected, opts = {}) => applyOps(payloadToModel(payloadWithGroups()), ops, { newId: makeNewId(), expected, ...opts });
const positions = (result) => Object.fromEntries([...result.model.groups.values()].map((g) => [g.name, g.position]));

test('group.create appends at the end; the new group is inserted, versioned 1 and not touched', () => {
  const result = groupRun([{ op: 'group.create', ref: 'g1', name: 'Mobile' }], {});
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  const id = result.created.g1;
  assert.deepEqual(result.resolved.groups.insert, [{ id, name: 'Mobile', position: 3 }]);
  assert.deepEqual(result.resolved.groups.update, []);
  assert.deepEqual(result.resolved.groups.delete, []);
  assert.deepEqual(result.touched.groups, []);
  assert.equal(result.versions[id], 1);
  assert.deepEqual(result.inverse, { ops: [{ op: 'group.delete', id }], expected: { [id]: 1 } });
  assert.equal(result.resolved.settings, null);
});

test('group.create at position 0 inserts first and shifts the rest without bumping their versions', () => {
  const result = groupRun([{ op: 'group.create', name: 'Mobile', position: 0 }], {});
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(positions(result), { Mobile: 0, Platform: 1, Data: 2, Ops: 3 });
  assert.deepEqual(result.resolved.groups.update, [
    { id: G1, name: 'Platform', position: 1 },
    { id: G2, name: 'Data', position: 2 },
    { id: G3, name: 'Ops', position: 3 },
  ]);
  assert.deepEqual(result.touched.groups, []);
  assert.equal(Object.hasOwn(result.versions, G1), false);
  assert.equal(result.model.groups.get(G1).version, 1);
});

test('group.create with a position past the end appends', () => {
  const result = groupRun([{ op: 'group.create', name: 'Mobile', position: 99 }], {});
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(positions(result), { Platform: 0, Data: 1, Ops: 2, Mobile: 3 });
  assert.deepEqual(result.resolved.groups.update, []);
});

test('group.create with nonFilterable true adds the name to settings.non_filterable_groups', () => {
  const result = groupRun([{ op: 'group.create', name: 'Legal', nonFilterable: true }], {});
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.settings, { nonFilterableGroups: ['Ops', 'Legal'] });
  assert.deepEqual(result.model.workspace.settings.non_filterable_groups, ['Ops', 'Legal']);
  assert.deepEqual(modelToPayload(result.model).workspace.settings.non_filterable_groups, ['Ops', 'Legal']);
});

test('group.create with nonFilterable true starts the list when settings had none', () => {
  const result = applyOps(model(), [{ op: 'group.create', name: 'Legal', nonFilterable: true }], { newId: makeNewId() });
  assert.deepEqual(result.resolved.settings, { nonFilterableGroups: ['Legal'] });
});

test('DUPLICATE_NAME: a group name that exists exactly is refused with the group message', () => {
  for (const name of ['Platform', '  Platform  ']) {
    const result = groupRun([{ op: 'group.create', name }], {});
    assertNothingResolved(result);
    assert.deepEqual(codes(result), ['DUPLICATE_NAME']);
    assert.equal(result.errors[0].message, 'A group named "Platform" already exists.');
  }
});

test('group names are exact: another case or a normalized form is a different name', () => {
  const result = groupRun([
    { op: 'group.create', name: 'platform' },
    { op: 'group.create', name: 'Cafe\u0301' },
    { op: 'group.create', name: 'Caf\u00e9' },
  ], {});
  assert.equal(result.ok, true, JSON.stringify(result.errors));
});

test('group names: empty and over-long names are refused', () => {
  assert.deepEqual(codes(groupRun([{ op: 'group.create', name: '   ' }], {})), ['EMPTY_NAME']);
  assert.deepEqual(codes(groupRun([{ op: 'group.create', name: 'x'.repeat(201) }], {})), ['NAME_TOO_LONG']);
  assert.equal(groupRun([{ op: 'group.create', name: 'x'.repeat(200) }], {}).ok, true);
});

test('group.create: two creates of one name in a set, and a ref shared with a deliverable, fail', () => {
  assert.deepEqual(codes(groupRun([{ op: 'group.create', name: 'Mobile' }, { op: 'group.create', name: 'Mobile' }], {})), ['DUPLICATE_NAME']);
  assert.deepEqual(codes(groupRun([{ op: 'task.create', ref: 'x', name: 'A' }, { op: 'group.create', ref: 'x', name: 'B' }], {})), ['DUPLICATE_REF']);
});

test('a task can join a group created earlier in the same set', () => {
  const result = groupRun([
    { op: 'group.create', ref: 'g1', name: 'Mobile' },
    { op: 'task.create', ref: 't1', name: 'App', group: 'g1' },
    { op: 'task.update', id: P1, patch: { group: 'g1' } },
  ], { [P1]: 3 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.model.projects.get(result.created.t1).groupId, result.created.g1);
  assert.equal(result.model.projects.get(P1).groupId, result.created.g1);
});

test('group.move renumbers contiguously and bumps only the moved group', () => {
  const result = groupRun([{ op: 'group.move', id: G1, toIndex: 2 }], { [G1]: 1 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(positions(result), { Data: 0, Ops: 1, Platform: 2 });
  assert.deepEqual(result.touched.groups, [G1]);
  assert.deepEqual(result.versions, { [G1]: 2 });
  assert.equal(result.model.groups.get(G2).version, 2);
  assert.deepEqual(result.resolved.groups.update, [
    { id: G1, name: 'Platform', position: 2 },
    { id: G2, name: 'Data', position: 0 },
    { id: G3, name: 'Ops', position: 1 },
  ]);
  assert.deepEqual(result.inverse, { ops: [{ op: 'group.move', id: G1, toIndex: 0 }], expected: { [G1]: 2 } });
});

test('group.move clamps toIndex to the last position and moves up too', () => {
  assert.deepEqual(positions(groupRun([{ op: 'group.move', id: G1, toIndex: 99 }], { [G1]: 1 })), { Data: 0, Ops: 1, Platform: 2 });
  const up = groupRun([{ op: 'group.move', id: G3, toIndex: 0 }], { [G3]: 4 });
  assert.deepEqual(positions(up), { Ops: 0, Platform: 1, Data: 2 });
  assert.deepEqual(up.inverse.ops, [{ op: 'group.move', id: G3, toIndex: 2 }]);
});

test('group.rename renames, bumps the group and restores the old name on undo', () => {
  const result = groupRun([{ op: 'group.rename', id: G1, name: ' Core ' }], { [G1]: 1 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.model.groups.get(G1).name, 'Core');
  assert.deepEqual(result.resolved.groups.update, [{ id: G1, name: 'Core', position: 0 }]);
  assert.deepEqual(result.touched.groups, [G1]);
  assert.deepEqual(result.inverse, { ops: [{ op: 'group.rename', id: G1, name: 'Platform' }], expected: { [G1]: 2 } });
  assert.equal(modelToPayload(result.model).projects.find((p) => p.id === P1).group_name, 'Core');
  assert.equal(result.resolved.settings, null);
});

test('group.rename of a non-filterable group renames its entry in the settings list', () => {
  const result = groupRun([{ op: 'group.rename', id: G3, name: 'Operations' }], { [G3]: 4 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.settings, { nonFilterableGroups: ['Operations'] });
  assert.deepEqual(result.model.workspace.settings.non_filterable_groups, ['Operations']);
});

test('group.rename: a taken name is DUPLICATE_NAME, the group own name is not', () => {
  assert.deepEqual(codes(groupRun([{ op: 'group.rename', id: G1, name: 'Data' }], { [G1]: 1 })), ['DUPLICATE_NAME']);
  assert.equal(groupRun([{ op: 'group.rename', id: G1, name: 'Platform' }], { [G1]: 1 }).ok, true);
});

test('group ops: an unknown group id is NOT_FOUND and a stale group version is CONFLICT', () => {
  assert.deepEqual(codes(groupRun([{ op: 'group.rename', id: SIBLING, name: 'X' }], { [SIBLING]: 1 })), ['NOT_FOUND']);
  const stale = groupRun([{ op: 'group.move', id: G1, toIndex: 1 }], { [G1]: 9 });
  assert.deepEqual(codes(stale), ['CONFLICT']);
  assert.deepEqual(stale.errors[0].conflicts, [{ kind: 'group', id: G1, expected: 9, actual: 1 }]);
  assert.deepEqual(codes(groupRun([{ op: 'group.delete', id: G1 }], {})), ['MISSING_VERSION']);
});

test('group.delete removes the group, closes the gap and sets every member group to null', () => {
  const result = groupRun([{ op: 'group.delete', id: G2 }], { [G2]: 2 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.groups.delete, [G2]);
  assert.deepEqual(result.resolved.groups.update, [{ id: G3, name: 'Ops', position: 1 }]);
  assert.equal(result.model.groups.has(G2), false);
  assert.deepEqual(positions(result), { Platform: 0, Ops: 1 });
  assert.equal(result.model.projects.get(P2).groupId, null);
  assert.equal(result.model.projects.get(P3).groupId, null);
  assert.equal(result.model.projects.get(P1).groupId, G1);
  assert.deepEqual(result.touched.projects, [P2, P3]);
  assert.deepEqual(result.touched.groups, []);
  assert.deepEqual(result.versions, { [P2]: 6, [P3]: 3 });
  assert.deepEqual(result.resolved.projects, { insert: [], update: [], delete: [] });
  assert.equal(modelToPayload(result.model).projects.find((p) => p.id === P2).group_name, null);
});

test('group.delete: the inverse is group.create plus task.update for each member, at the predicted versions', () => {
  const result = groupRun([{ op: 'group.delete', id: G2 }], { [G2]: 2 });
  assert.deepEqual(result.inverse.ops, [
    { op: 'group.create', ref: 'restore_1', name: 'Data', position: 1, nonFilterable: false },
    { op: 'task.update', id: P2, patch: { group: 'restore_1' } },
    { op: 'task.update', id: P3, patch: { group: 'restore_1' } },
  ]);
  assert.deepEqual(result.inverse.expected, { [P2]: 6, [P3]: 3 });
});

test('group.delete of a non-filterable group removes its name from the settings list and undoes the flag', () => {
  const result = groupRun([{ op: 'group.delete', id: G3 }], { [G3]: 4 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.settings, { nonFilterableGroups: [] });
  assert.deepEqual(result.model.workspace.settings.non_filterable_groups, []);
  assert.deepEqual(result.inverse.ops, [{ op: 'group.create', ref: 'restore_1', name: 'Ops', position: 2, nonFilterable: true }]);
});

test('group.delete: a task.update that joins the group earlier in the set leaves the final row group null', () => {
  const result = groupRun([
    { op: 'task.update', id: P1, patch: { group: G2 } },
    { op: 'group.delete', id: G2 },
  ], { [P1]: 3, [G2]: 2 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.projects.update.map((row) => [row.id, row.groupId]), [[P1, null]]);
  assert.deepEqual(result.touched.projects.sort(), [P1, P2, P3].sort());
});

test('group names that look like object keys are ordinary names', () => {
  const result = groupRun([
    { op: 'group.create', ref: 'g1', name: '__proto__' },
    { op: 'group.create', name: 'constructor', nonFilterable: true },
    { op: 'group.rename', id: G1, name: 'toString' },
  ], { [G1]: 1 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(positions(result), Object.fromEntries([['toString', 0], ['Data', 1], ['Ops', 2], ['__proto__', 3], ['constructor', 4]]));
  assert.deepEqual(result.model.workspace.settings.non_filterable_groups, ['Ops', 'constructor']);
  assert.equal(Object.getPrototypeOf(positions(result)), Object.prototype);
  const taken = groupRun([{ op: 'group.create', name: '__proto__' }, { op: 'group.create', name: '__proto__' }], {});
  assert.deepEqual(codes(taken), ['DUPLICATE_NAME']);
});

test('group ops never mutate the input model', () => {
  const m = payloadToModel(payloadWithGroups());
  const snapshot = structuredClone(modelToPayload(m));
  applyOps(m, [
    { op: 'group.create', name: 'Mobile', position: 0, nonFilterable: true },
    { op: 'group.rename', id: G3, name: 'Operations' },
    { op: 'group.move', id: G1, toIndex: 2 },
    { op: 'group.delete', id: G2 },
  ], { newId: makeNewId(), expected: { [G3]: 4, [G1]: 1, [G2]: 2 } });
  assert.deepEqual(modelToPayload(m), snapshot);
});
