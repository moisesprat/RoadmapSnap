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

