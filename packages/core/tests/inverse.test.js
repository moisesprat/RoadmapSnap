import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, payloadToModel, validateOps } from '../src/index.js';
import { uuid, makeNewId, payload, payloadWithChain, payloadWithGroups, normalized, G1, G2, G3, P1, P2, P3 } from './helpers/editFixtures.js';

// D-12: applying a change set and then its inverse returns a model equal to the original, modulo ids, versions and
// displayOrder. Each case lists the ops, the loaded versions and (for the model) the fixture to start from.
const CASES = [
  {
    name: 'task.create with group, flags, tags, link and milestones',
    base: payload,
    ops: [{
      op: 'task.create', ref: 't1', name: 'Checkout', group: G1, atRisk: true, tags: ['pay'], link: 'https://example.com',
      milestones: { START: '2026-02-01', M1: '2026-03-01' },
    }],
    expected: {},
  },
  {
    name: 'task.update of every patch field',
    base: payload,
    ops: [{ op: 'task.update', id: P1, patch: { name: 'Portal 2', group: null, atRisk: true, descoped: true, showInTimeline: false, tags: ['x', 'y'], link: 'https://example.com/p' } }],
    expected: { [P1]: 3 },
  },
  {
    name: 'task.update that clears a link and moves into a group',
    base: payload,
    ops: [{ op: 'task.update', id: P2, patch: { link: null, group: G1 } }],
    expected: { [P2]: 5 },
  },
  {
    name: 'task.delete with milestones and no edges',
    base: payloadWithChain,
    ops: [{ op: 'task.delete', id: P3 }],
    expected: { [P3]: 2 },
    withoutEdges: true,
  },
  {
    name: 'task.update and milestone.set followed by task.delete of the same deliverable',
    base: payloadWithChain,
    ops: [
      { op: 'task.update', id: P3, patch: { name: 'Gateway 2', tags: ['z'] } },
      { op: 'milestone.set', task: P3, key: 'M2', date: '2026-09-01' },
      { op: 'task.delete', id: P3 },
    ],
    expected: { [P3]: 2 },
    withoutEdges: true,
  },
  {
    name: 'milestone.set to a new date, to a later date and to null',
    base: payload,
    ops: [
      { op: 'milestone.set', task: P1, key: 'M2', date: '2026-07-20' },
      { op: 'milestone.set', task: P1, key: 'M1', date: '2026-05-01' },
      { op: 'milestone.set', task: P2, key: 'START', date: null },
    ],
    expected: { [P1]: 3, [P2]: 5 },
  },
  {
    name: 'a combined change set of create, update, milestone.set on a ref and delete',
    base: payloadWithChain,
    ops: [
      { op: 'task.create', ref: 't1', name: 'Reporting', group: G1 },
      { op: 'milestone.set', task: 't1', key: 'M1', date: '2026-06-01' },
      { op: 'task.update', id: P1, patch: { tags: [], atRisk: true } },
      { op: 'milestone.set', task: P1, key: 'M2', date: '2026-09-09' },
    ],
    expected: { [P1]: 3 },
  },
  {
    name: 'dependency.add with default and explicit keys',
    base: payloadWithChain,
    ops: [
      { op: 'dependency.add', task: P2, dependsOn: P3 },
      { op: 'dependency.add', task: P2, dependsOn: P3, fromMilestone: 'M1', toMilestone: 'M2' },
    ],
    expected: { [P2]: 5 },
  },
  {
    name: 'dependency.remove of both an explicit and a default edge',
    base: payloadWithChain,
    ops: [
      { op: 'dependency.remove', task: P1, dependsOn: P3, toMilestone: 'M1' },
      { op: 'dependency.remove', task: P2, dependsOn: P1, fromMilestone: 'M1' },
    ],
    expected: { [P1]: 3, [P2]: 5 },
  },
  {
    name: 'task.delete with an inbound and an outbound edge',
    base: payloadWithChain,
    ops: [{ op: 'task.delete', id: P1 }],
    expected: { [P1]: 3 },
  },
  {
    name: 'dependency.add then task.delete of the same deliverable',
    base: payloadWithChain,
    ops: [
      { op: 'dependency.add', task: P2, dependsOn: P3 },
      { op: 'task.delete', id: P2 },
    ],
    expected: { [P2]: 5 },
  },
  {
    name: 'dependency.remove then task.delete of the blocker',
    base: payloadWithChain,
    ops: [
      { op: 'dependency.remove', task: P2, dependsOn: P1, fromMilestone: 'M1' },
      { op: 'task.delete', id: P1 },
    ],
    expected: { [P1]: 3, [P2]: 5 },
  },
  {
    name: 'group.create at the front, flagged non-filterable',
    base: payloadWithGroups,
    ops: [{ op: 'group.create', ref: 'g1', name: 'Mobile', position: 0, nonFilterable: true }],
    expected: {},
  },
  {
    name: 'group.create used by a new task',
    base: payloadWithGroups,
    ops: [
      { op: 'group.create', ref: 'g1', name: 'Mobile' },
      { op: 'task.create', ref: 't1', name: 'App', group: 'g1' },
    ],
    expected: {},
  },
  {
    name: 'group.rename of a non-filterable group',
    base: payloadWithGroups,
    ops: [{ op: 'group.rename', id: G3, name: 'Operations' }],
    expected: { [G3]: 4 },
  },
  {
    name: 'group.move down and up',
    base: payloadWithGroups,
    ops: [
      { op: 'group.move', id: G1, toIndex: 2 },
      { op: 'group.move', id: G3, toIndex: 0 },
    ],
    expected: { [G1]: 1, [G3]: 4 },
  },
  {
    name: 'group.delete with members',
    base: payloadWithGroups,
    ops: [{ op: 'group.delete', id: G2 }],
    expected: { [G2]: 2 },
  },
  {
    name: 'group.delete of a non-filterable group',
    base: payloadWithGroups,
    ops: [{ op: 'group.delete', id: G3 }],
    expected: { [G3]: 4 },
  },
  {
    name: 'group.delete of the first group with members, flags and later groups',
    base: payloadWithGroups,
    ops: [{ op: 'group.delete', id: G1 }],
    expected: { [G1]: 1 },
  },
  {
    name: 'group.rename then group.delete of the same group',
    base: payloadWithGroups,
    ops: [
      { op: 'group.rename', id: G2, name: 'Warehouse' },
      { op: 'group.delete', id: G2 },
    ],
    expected: { [G2]: 2 },
  },
  {
    name: 'group.delete then task.delete of a former member',
    base: payloadWithGroups,
    ops: [
      { op: 'group.delete', id: G2 },
      { op: 'task.delete', id: P3 },
    ],
    expected: { [G2]: 2, [P3]: 2 },
  },
  {
    name: 'task.update moves a member out and group.delete follows',
    base: payloadWithGroups,
    ops: [
      { op: 'task.update', id: P2, patch: { group: null } },
      { op: 'group.delete', id: G2 },
    ],
    expected: { [P2]: 5, [G2]: 2 },
  },
  {
    name: 'task.update moves a task into a group that group.delete then removes',
    base: payloadWithGroups,
    ops: [
      { op: 'task.update', id: P1, patch: { group: G2 } },
      { op: 'group.delete', id: G2 },
    ],
    expected: { [P1]: 3, [G2]: 2 },
  },
  {
    name: 'group.move then group.delete of the same group (restores the starting order)',
    base: payloadWithGroups,
    ops: [
      { op: 'group.move', id: G2, toIndex: 0 },
      { op: 'group.delete', id: G2 },
    ],
    expected: { [G2]: 2 },
  },
  {
    name: 'group.move, group.rename and group.delete of the first group, moved to the end',
    base: payloadWithGroups,
    ops: [
      { op: 'group.move', id: G1, toIndex: 3 },
      { op: 'group.rename', id: G1, name: 'Core' },
      { op: 'group.delete', id: G1 },
    ],
    expected: { [G1]: 1 },
  },
  {
    name: 'group.delete after moves of other groups around it',
    base: payloadWithGroups,
    ops: [
      { op: 'group.move', id: G2, toIndex: 0 },
      { op: 'group.move', id: G3, toIndex: 0 },
      { op: 'group.delete', id: G2 },
      { op: 'group.move', id: G1, toIndex: 1 },
    ],
    expected: { [G1]: 1, [G2]: 2, [G3]: 4 },
  },
  {
    name: 'group.rename frees a name that another group then takes, then the first is deleted',
    base: payloadWithGroups,
    ops: [
      { op: 'group.rename', id: G2, name: 'Warehouse' },
      { op: 'group.rename', id: G3, name: 'Data' },
      { op: 'group.delete', id: G2 },
    ],
    expected: { [G2]: 2, [G3]: 4 },
  },
  {
    name: 'group.create, group.move and group.delete of a group that did not exist before',
    base: payloadWithGroups,
    ops: [
      { op: 'group.create', ref: 'g1', name: 'Mobile' },
      { op: 'group.move', id: 'g1', toIndex: 0 },
      { op: 'group.rename', id: 'g1', name: 'Apps' },
      { op: 'group.delete', id: G1 },
    ],
    expected: { [G1]: 1 },
  },
];

function stripEdges(model, id) {
  return {
    ...model,
    dependencies: model.dependencies.filter((d) => d.taskId !== id && d.dependsOnId !== id),
  };
}

for (const c of CASES) {
  test(`inverse: apply then inverse restores the model (${c.name})`, () => {
    let original = payloadToModel(c.base());
    if (c.withoutEdges) {
      // Edges are restored by dependency.add, which arrives with the dependency ops: undo of an edge-free delete here.
      original = stripEdges(original, P3);
    }
    const newId = makeNewId();
    const forward = applyOps(original, c.ops, { newId, expected: c.expected });
    assert.equal(forward.ok, true, JSON.stringify(forward.errors));
    assert.notDeepEqual(normalized(forward.model), normalized(original));

    // The inverse is itself a valid change set.
    assert.deepEqual(validateOps({ ops: forward.inverse.ops, expected: forward.inverse.expected }), []);
    const back = applyOps(forward.model, forward.inverse.ops, { newId, expected: forward.inverse.expected });
    assert.equal(back.ok, true, JSON.stringify(back.errors));
    assert.deepEqual(normalized(back.model), normalized(original));
  });
}

test('inverse: undoing a create leaves no trace even before the created entity was touched again', () => {
  const original = payloadToModel(payload());
  const forward = applyOps(original, [{ op: 'task.create', ref: 't1', name: 'Temp' }], { newId: makeNewId() });
  const back = applyOps(forward.model, forward.inverse.ops, { newId: makeNewId(900), expected: forward.inverse.expected });
  assert.equal(back.ok, true, JSON.stringify(back.errors));
  assert.equal(back.model.projects.size, original.projects.size);
});

test('inverse: a stale inverse (someone edited the entity after the change set) conflicts instead of overwriting', () => {
  const original = payloadToModel(payload());
  const forward = applyOps(original, [{ op: 'task.update', id: P1, patch: { name: 'Portal 2' } }], { newId: makeNewId(), expected: { [P1]: 3 } });
  // Someone else bumps the version meanwhile.
  const bumped = new Map(forward.model.projects);
  bumped.set(P1, { ...bumped.get(P1), version: 9 });
  const back = applyOps({ ...forward.model, projects: bumped }, forward.inverse.ops, { newId: makeNewId(), expected: forward.inverse.expected });
  assert.equal(back.ok, false);
  assert.deepEqual(back.errors.map((e) => e.code), ['CONFLICT']);
});

test('inverse: null when the change set failed', () => {
  const result = applyOps(payloadToModel(payload()), [{ op: 'task.delete', id: uuid(777) }], { newId: makeNewId(), expected: { [uuid(777)]: 1 } });
  assert.equal(result.inverse, null);
});

// A seeded random walk over the group ops: every set, followed by its inverse, must return the starting group order,
// names and flags (D-12). The deterministic generator keeps a failure reproducible from its seed.
test('inverse: random group.move / rename / delete sets are undone to the starting group order', () => {
  let seed = 20260101;
  const rand = (n) => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return Math.floor((seed / 4294967296) * n);
  };
  for (let round = 0; round < 400; round++) {
    const original = payloadToModel(payloadWithGroups());
    const live = [G1, G2, G3];
    const ops = [];
    const expected = {};
    const length = 1 + rand(5);
    let name = 0;
    for (let i = 0; i < length && live.length > 0; i++) {
      const id = live[rand(live.length)];
      expected[id] = original.groups.get(id).version;
      const kind = rand(3);
      if (kind === 0) ops.push({ op: 'group.move', id, toIndex: rand(live.length + 1) });
      else if (kind === 1) ops.push({ op: 'group.rename', id, name: 'N' + name++ });
      else {
        ops.push({ op: 'group.delete', id });
        live.splice(live.indexOf(id), 1);
      }
    }
    const newId = makeNewId();
    const forward = applyOps(original, ops, { newId, expected });
    assert.equal(forward.ok, true, JSON.stringify([ops, forward.errors]));
    const back = applyOps(forward.model, forward.inverse.ops, { newId, expected: forward.inverse.expected });
    assert.equal(back.ok, true, JSON.stringify([ops, back.errors]));
    assert.deepEqual(normalized(back.model), normalized(original), JSON.stringify(ops));
  }
});
