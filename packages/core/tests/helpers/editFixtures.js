// Shared fixtures for the change-engine tests (applyOps, inverse). Not a test file: it does not match tests/*.test.js.

export const WORKFLOW = [
  { type: 'state', key: 'NS', short: 'NS', title: 'Not Started' },
  { type: 'milestone', key: 'START', short: 'GO', title: 'Start' },
  { type: 'state', key: 'S1', short: 'S1', title: 'Phase 1' },
  { type: 'milestone', key: 'M1', short: 'M1', title: 'Dev Complete' },
  { type: 'state', key: 'S2', short: 'S2', title: 'Phase 2' },
  { type: 'milestone', key: 'M2', short: 'M2', title: 'Deployed' },
  { type: 'state', key: 'S3', short: 'S3', title: 'Done' },
];

export const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const G1 = uuid(101);
export const P1 = uuid(1);
export const P2 = uuid(2);
export const SIBLING = uuid(999);

/** A deterministic id source that yields UUIDs, so the inverse of a create can be validated and applied. */
export function makeNewId(start = 500) {
  let n = start;
  return () => uuid(n++);
}

export function payload(over = {}) {
  return {
    workspace: {
      id: uuid(900),
      name: 'Acme',
      workflow_definition: WORKFLOW,
      entity_labels: {},
      dashboard_text: {},
      settings: { start_month: '01/2026', end_month: '12/2026' },
      ...over,
    },
    groups: [{ id: G1, name: 'Platform', position: 0, version: 1 }],
    projects: [
      {
        id: P1, name: 'Portal', group_id: G1, group_name: 'Platform', at_risk: false, descoped: false,
        show_in_timeline: true, tags: ['web'], external_link: null, display_order: 0, version: 3,
        milestones: { START: '2026-02-01', M1: '2026-04-15', M2: null }, dependencies: [],
      },
      {
        id: P2, name: 'Billing', group_id: null, group_name: null, at_risk: true, descoped: false,
        show_in_timeline: true, tags: [], external_link: 'https://example.com/billing', display_order: 1, version: 5,
        milestones: { START: '2026-03-01', M1: '2026-05-01', M2: '2026-08-01' },
        dependencies: [{ task: 'Portal', task_id: P1, from: 'M1' }],
      },
    ],
  };
}


export const P3 = uuid(3);
export const G2 = uuid(102);
export const G3 = uuid(103);

/**
 * The base payload plus a third deliverable 'Gateway' (P3) with Portal depending on it (to M1) and Billing depending
 * on Portal (from M1): Portal has one inbound and one outbound edge.
 */
export function payloadWithChain() {
  const p = payload();
  p.projects.push({
    id: P3, name: 'Gateway', group_id: null, group_name: null, at_risk: false, descoped: false,
    show_in_timeline: true, tags: [], external_link: null, display_order: 2, version: 2,
    milestones: { START: '2026-01-10', M1: '2026-03-10' }, dependencies: [],
  });
  p.projects[0].dependencies = [{ task: 'Gateway', task_id: P3, to: 'M1' }];
  return p;
}

/**
 * payloadWithChain with three groups: Platform (G1, holds Portal), Data (G2, holds Billing and Gateway) and Ops (G3, no
 * members, listed as non-filterable). Positions are 0, 1, 2.
 */
export function payloadWithGroups() {
  const p = payloadWithChain();
  p.workspace.settings = { ...p.workspace.settings, non_filterable_groups: ['Ops'] };
  p.groups = [
    { id: G1, name: 'Platform', position: 0, version: 1 },
    { id: G2, name: 'Data', position: 1, version: 2 },
    { id: G3, name: 'Ops', position: 2, version: 4 },
  ];
  p.projects[1].group_id = G2;
  p.projects[1].group_name = 'Data';
  p.projects[2].group_id = G2;
  p.projects[2].group_name = 'Data';
  return p;
}

/**
 * Comparable form of a model for undo tests: ignores ids and versions but keeps displayOrder (an undone delete must
 * return the deliverable to its old place), and treats a null milestone like
 * an absent one (both mean no planned date). Deliverables are keyed by name.
 */
export function normalized(model) {
  const groupName = (id) => (id == null ? null : model.groups.get(id).name);
  const nameOf = (id) => model.projects.get(id).name;
  const projects = [...model.projects.values()]
    .map((p) => ({
      name: p.name,
      group: groupName(p.groupId),
      atRisk: p.atRisk,
      descoped: p.descoped,
      showInTimeline: p.showInTimeline,
      tags: [...p.tags],
      link: p.link,
      displayOrder: p.displayOrder,
      milestones: Object.fromEntries(Object.entries(p.milestones).filter(([, v]) => v != null).sort()),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  const dependencies = model.dependencies
    .map((d) => [nameOf(d.taskId), nameOf(d.dependsOnId), d.fromMilestone, d.toMilestone].join('|'))
    .sort();
  const groups = [...model.groups.values()].map((g) => [g.position, g.name]).sort();
  // The by-name list has no meaningful order, and an empty list means the same as none.
  const { non_filterable_groups: nonFilterable, ...settings } = model.workspace.settings;
  return { settings: { ...settings, non_filterable_groups: [...(nonFilterable || [])].sort() }, groups, projects, dependencies };
}
