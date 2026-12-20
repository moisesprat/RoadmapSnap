import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOps,
  payloadToModel,
  buildMilestoneGraph,
  findLoop,
  formatCycleMessage,
} from '../src/index.js';
import { roadmapToApi } from '../../../tests/helpers/roadmapToApi.js';
import { minimalConfig } from '../../../tests/fixtures/config.minimal.js';
import { complexConfig } from '../../../tests/fixtures/config.complex.js';
import { makeNewId, payload, payloadWithChain, P1, P2, P3 } from './helpers/editFixtures.js';

const run = (base, ops, expected, opts = {}) => applyOps(payloadToModel(base), ops, { newId: makeNewId(), expected, ...opts });

// Base without any edge: Portal (P1, version 3) and Billing (P2, version 5).
const noEdges = () => {
  const p = payload();
  p.projects[1].dependencies = [];
  return p;
};

// --- message format (D-09) ---
test('formatCycleMessage: names with their keys, then the first name again without a key', () => {
  const loop = [{ name: 'A', key: 'M3' }, { name: 'B', key: 'M1' }];
  assert.equal(formatCycleMessage(loop), 'Would create a loop: A (M3) → B (M1) → A');
  assert.equal(
    formatCycleMessage([{ name: 'A', key: 'M3' }, { name: 'B', key: 'M1' }, { name: 'C', key: 'M2' }]),
    'Would create a loop: A (M3) → B (M1) → C (M2) → A',
  );
});

// --- graph ---
test('buildMilestoneGraph: chain edges link consecutive milestones and a default dependency runs last -> first', () => {
  const model = payloadToModel(payload());
  const graph = buildMilestoneGraph(model);
  const node = (id, key) => id + '\u0000' + key;
  assert.deepEqual(graph.get(node(P1, 'START')), [node(P1, 'M1')]);
  assert.deepEqual(graph.get(node(P1, 'M1')).sort(), [node(P1, 'M2'), node(P2, 'START')].sort());
  assert.equal(graph.get(node(P1, 'M2')), undefined);
});

test('buildMilestoneGraph: an edge to a deliverable missing from the model is skipped', () => {
  const model = payloadToModel(payload());
  model.dependencies.push({ taskId: P2, dependsOnId: 'gone', fromMilestone: null, toMilestone: null, position: 5 });
  const graph = buildMilestoneGraph(model);
  assert.equal([...graph.keys()].some((key) => key.startsWith('gone')), false);
});

// --- applyOps rejects loops ---
test('CYCLE: mutual default dependencies form a loop through the chain edges, with the exact message', () => {
  // Billing already depends on Portal (from M1). Portal on Billing with defaults closes the loop.
  const result = run(payload(), [{ op: 'dependency.add', task: P1, dependsOn: P2 }], { [P1]: 3 });
  assert.equal(result.ok, false);
  assert.equal(result.inverse, null);
  assert.deepEqual(result.resolved.dependencies, { insert: [], delete: [] });
  assert.equal(result.errors.length, 1);
  const error = result.errors[0];
  assert.equal(error.code, 'CYCLE');
  assert.equal(error.opIndex, 0);
  assert.deepEqual(error.loop, [{ name: 'Billing', key: 'M2' }, { name: 'Portal', key: 'START' }]);
  assert.equal(error.message, formatCycleMessage(error.loop));
  assert.equal(error.message, 'Would create a loop: Billing (M2) → Portal (START) → Billing');
});

test('CYCLE: two defaults in one set report the second op as the closing edge', () => {
  const result = run(noEdges(), [
    { op: 'dependency.add', task: P1, dependsOn: P2 },
    { op: 'dependency.add', task: P2, dependsOn: P1 },
  ], { [P1]: 3, [P2]: 5 });
  assert.deepEqual(result.errors.map((e) => [e.code, e.opIndex]), [['CYCLE', 1]]);
});

test('CYCLE: a three-deliverable loop is named step by step', () => {
  // Portal on Gateway (to M1) and Billing on Portal (from M1) exist; Gateway on Billing closes the loop.
  const result = run(payloadWithChain(), [{ op: 'dependency.add', task: P3, dependsOn: P2 }], { [P3]: 2 });
  assert.equal(result.ok, false);
  const error = result.errors[0];
  assert.equal(error.code, 'CYCLE');
  assert.equal(error.message, 'Would create a loop: Billing (M2) → Gateway (START) → Portal (M1) → Billing');
  assert.deepEqual(error.loop, [{ name: 'Billing', key: 'M2' }, { name: 'Gateway', key: 'START' }, { name: 'Portal', key: 'M1' }]);
});

test('explicit keys keep a legitimate pattern valid: A.M1 -> B.M1 with B.M2 -> A.M2 is not a loop', () => {
  const result = run(noEdges(), [
    { op: 'dependency.add', task: P2, dependsOn: P1, fromMilestone: 'M1', toMilestone: 'M1' },
    { op: 'dependency.add', task: P1, dependsOn: P2, fromMilestone: 'M2', toMilestone: 'M2' },
  ], { [P1]: 3, [P2]: 5 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.resolved.dependencies.insert.length, 2);
});

test('explicit keys that do close a loop are refused: A.M1 -> B.M1 with B.M1 -> A.M1', () => {
  const result = run(noEdges(), [
    { op: 'dependency.add', task: P2, dependsOn: P1, fromMilestone: 'M1', toMilestone: 'M1' },
    { op: 'dependency.add', task: P1, dependsOn: P2, fromMilestone: 'M1', toMilestone: 'M1' },
  ], { [P1]: 3, [P2]: 5 });
  assert.deepEqual(result.errors.map((e) => e.code), ['CYCLE']);
  assert.equal(result.errors[0].message, 'Would create a loop: Billing (M1) → Portal (M1) → Billing');
});

test('D-24: a loop that already exists does not block an unrelated edge', () => {
  const base = payloadWithChain();
  base.projects[0].dependencies = [{ task: 'Billing', task_id: P2 }];
  base.projects[1].dependencies = [{ task: 'Portal', task_id: P1 }];
  assert.notEqual(findLoop(payloadToModel(base), [{ taskId: P1, dependsOnId: P2, fromMilestone: null, toMilestone: null }]), null);
  // Gateway depends on Billing: Gateway is outside the existing loop and nothing leads back to it.
  const result = run(base, [{ op: 'dependency.add', task: P3, dependsOn: P2 }], { [P3]: 2 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.warnings, []);
});

test('D-24: removing an edge of an existing loop is never blocked', () => {
  const base = payload();
  base.projects[0].dependencies = [{ task: 'Billing', task_id: P2 }];
  base.projects[1].dependencies = [{ task: 'Portal', task_id: P1 }];
  const result = run(base, [{ op: 'dependency.remove', task: P1, dependsOn: P2 }], { [P1]: 3 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
});

test('rejectCycles false turns the loop into a CYCLE warning with the same fields', () => {
  const result = run(payload(), [{ op: 'dependency.add', task: P1, dependsOn: P2 }], { [P1]: 3 }, { rejectCycles: false });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.warnings.length, 1);
  assert.deepEqual(result.warnings[0], {
    code: 'CYCLE',
    opIndex: 0,
    loop: [{ name: 'Billing', key: 'M2' }, { name: 'Portal', key: 'START' }],
    message: 'Would create a loop: Billing (M2) → Portal (START) → Billing',
  });
  assert.equal(result.resolved.dependencies.insert.length, 1);
});

test('an edge added and removed in the same set is not checked for loops', () => {
  const result = run(payload(), [
    { op: 'dependency.add', task: P1, dependsOn: P2 },
    { op: 'dependency.remove', task: P1, dependsOn: P2 },
  ], { [P1]: 3 });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.resolved.dependencies, { insert: [], delete: [] });
});

test('a loop through a deliverable created in the same set is found', () => {
  const result = run(noEdges(), [
    { op: 'task.create', ref: 't1', name: 'Reporting' },
    { op: 'dependency.add', task: 't1', dependsOn: P1 },
    { op: 'dependency.add', task: P1, dependsOn: 't1' },
  ], { [P1]: 3 });
  assert.deepEqual(result.errors.map((e) => [e.code, e.opIndex]), [['CYCLE', 2]]);
  assert.equal(result.errors[0].message, 'Would create a loop: Reporting (M2) → Portal (START) → Reporting');
});

// --- fixtures ---
for (const [name, config] of [['minimal', minimalConfig], ['complex', complexConfig]]) {
  test(`the ${name} fixture has no loop at milestone granularity`, () => {
    const api = roadmapToApi(config);
    const idOf = new Map(api.projects.map((project) => [project.name, project.id]));
    for (const project of api.projects) {
      project.version = 1;
      project.dependencies = project.dependencies.map((dep) => ({ ...dep, task_id: idOf.get(dep.task) }));
    }
    const model = payloadToModel(api);
    assert.ok(model.dependencies.length > 0);
    assert.equal(findLoop(model, model.dependencies), null);
  });
}
