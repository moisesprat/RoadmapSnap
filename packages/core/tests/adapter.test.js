import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  apiToRoadmap,
  buildTimelineModel,
  buildRoadmapModel,
  DEFAULT_VIEW_STATE,
  deriveTimelineRange,
  DEFAULT_ENTITY_LABELS,
  DEFAULT_DASHBOARD_TEXT,
  normalizeWorkflow,
  getMilestones,
} from '../src/index.js';
import { roadmapToApi, canonicalRoadmap } from '../../../tests/helpers/roadmapToApi.js';
import { minimalConfig } from '../../../tests/fixtures/config.minimal.js';
import { complexConfig } from '../../../tests/fixtures/config.complex.js';

const TODAY = '15/04/2026';

const workflow = [
  { type: 'state', key: 'NS', short: 'NS', title: 'Not Started' },
  { type: 'milestone', key: 'START', short: 'GO', title: 'Start' },
  { type: 'state', key: 'DEV', short: 'DEV', title: 'In Development' },
  { type: 'milestone', key: 'M1', short: 'M1', title: 'Done' },
  { type: 'state', key: 'DONE', short: 'DONE', title: 'Done' },
];

function api(projects, settings = {}, extra = {}) {
  return { workspace: { id: 'w', name: 'W', workflow_definition: workflow, entity_labels: {}, dashboard_text: {}, settings, ...extra }, projects };
}

function project(over = {}) {
  return {
    id: 'p1', name: 'A', group_name: null, at_risk: false, descoped: false, show_in_timeline: true,
    tags: [], external_link: null, display_order: 0, milestones: {}, dependencies: [], ...over,
  };
}

// --- defaults ---
test('defaults: config_base labels and dashboard text, frozen', () => {
  assert.deepEqual({ ...DEFAULT_ENTITY_LABELS }, { singular: 'Deliverable', plural: 'Deliverables', columnHeader: 'Deliverable', scopeLabel: 'deliverables' });
  assert.deepEqual({ ...DEFAULT_DASHBOARD_TEXT }, { title: 'Project Roadmap Dashboard', totalSubtitleSuffix: 'in roadmap scope' });
  assert.equal(Object.isFrozen(DEFAULT_ENTITY_LABELS), true);
  assert.equal(Object.isFrozen(DEFAULT_DASHBOARD_TEXT), true);
});

// --- project conversion ---
test('apiToRoadmap: ISO dates become DD/MM/YYYY and null dates remove the key', () => {
  const out = apiToRoadmap(api([project({ milestones: { START: '2026-03-31', M1: null } })]), { today: TODAY });
  assert.deepEqual(out.DELIVERABLES[0].milestones, { START: '31/03/2026' });
});

test('apiToRoadmap: null group_name and external_link omit group and link', () => {
  const out = apiToRoadmap(api([project(), project({ id: 'p2', name: 'B', group_name: 'G', external_link: 'https://x.example' })]), { today: TODAY });
  assert.equal('group' in out.DELIVERABLES[0], false);
  assert.equal('link' in out.DELIVERABLES[0], false);
  assert.equal(out.DELIVERABLES[1].group, 'G');
  assert.equal(out.DELIVERABLES[1].link, 'https://x.example');
});

test('apiToRoadmap: deliverable keys follow the canonical order', () => {
  const out = apiToRoadmap(api([project({ group_name: 'G', external_link: 'https://x.example', dependencies: [{ task: 'Z' }] })]), { today: TODAY });
  assert.deepEqual(Object.keys(out.DELIVERABLES[0]), ['name', 'atRisk', 'descoped', 'showInTimeline', 'group', 'tags', 'link', 'milestones', 'dependencies']);
  const bare = apiToRoadmap(api([project()]), { today: TODAY });
  assert.deepEqual(Object.keys(bare.DELIVERABLES[0]), ['name', 'atRisk', 'descoped', 'showInTimeline', 'tags', 'milestones']);
});

test('apiToRoadmap: dependencies without from/to are plain strings, others keep only the present keys', () => {
  const out = apiToRoadmap(api([project({ dependencies: [
    { task: 'A' }, { task: 'B', from: 'M1' }, { task: 'C', to: 'M1' }, { task: 'D', from: 'START', to: 'M1' }, { task: 'E', from: null, to: null },
  ] })]), { today: TODAY });
  assert.deepEqual(out.DELIVERABLES[0].dependencies, ['A', { task: 'B', from: 'M1' }, { task: 'C', to: 'M1' }, { task: 'D', from: 'START', to: 'M1' }, 'E']);
});

test('apiToRoadmap: milestone keys follow the workflow order, not the API order', () => {
  const out = apiToRoadmap(api([project({ milestones: { M1: '2026-06-01', START: '2026-01-01', X9: '2026-02-02' } })]), { today: TODAY });
  assert.deepEqual(Object.keys(out.DELIVERABLES[0].milestones), ['START', 'M1', 'X9']);
});

test('apiToRoadmap: projects keep API order', () => {
  const out = apiToRoadmap(api([project({ id: 'a', name: 'Zed' }), project({ id: 'b', name: 'Abe' })]), { today: TODAY });
  assert.deepEqual(out.DELIVERABLES.map((d) => d.name), ['Zed', 'Abe']);
});

// --- settings, labels, workflow ---
test('apiToRoadmap: settings start_month and end_month become TIMELINE, groups become GROUP_ORDER', () => {
  const payload = { ...api([project()], { start_month: '01/2025', end_month: '06/2026' }), groups: [{ name: 'B', position: 0 }, { name: 'A', position: 1 }] };
  const out = apiToRoadmap(payload, { today: TODAY });
  assert.deepEqual(out.TIMELINE, { TODAY, START_MONTH: '01/2025', END_MONTH: '06/2026' });
  assert.deepEqual(out.GROUP_ORDER, ['B', 'A']);
  assert.equal('NON_FILTERABLE_GROUPS' in out, false);
});

test('apiToRoadmap: no GROUP_ORDER key without payload.groups, and settings.group_order is ignored (D-18)', () => {
  assert.equal('GROUP_ORDER' in apiToRoadmap(api([project()]), { today: TODAY }), false);
  assert.equal('GROUP_ORDER' in apiToRoadmap(api([project()], { group_order: ['B', 'A'] }), { today: TODAY }), false);
  assert.equal('GROUP_ORDER' in apiToRoadmap({ ...api([project()]), groups: null }, { today: TODAY }), false);
});

test('apiToRoadmap: entity_labels and dashboard_text merge over the config_base defaults', () => {
  const out = apiToRoadmap(api([project()], {}, { entity_labels: { scopeLabel: 'teams' }, dashboard_text: { title: 'Mine' } }), { today: TODAY });
  assert.deepEqual(out.ENTITY_LABELS, { ...DEFAULT_ENTITY_LABELS, scopeLabel: 'teams' });
  assert.deepEqual(out.DASHBOARD_TEXT, { ...DEFAULT_DASHBOARD_TEXT, title: 'Mine' });
});

test('apiToRoadmap: WORKFLOW is the workspace workflow_definition', () => {
  assert.deepEqual(apiToRoadmap(api([project()]), { today: TODAY }).WORKFLOW, workflow);
});

// --- default range (resolved OQ4) ---
test('deriveTimelineRange: earliest and latest milestone months', () => {
  const projects = [
    project({ milestones: { START: '2025-02-14', M1: '2026-01-01' } }),
    project({ id: 'b', milestones: { START: '2025-06-01', M1: '2026-09-03' } }),
  ];
  assert.deepEqual(deriveTimelineRange(projects, TODAY), { START_MONTH: '02/2025', END_MONTH: '09/2026' });
});

test('deriveTimelineRange: no milestone dates gives January to December of the year of today', () => {
  assert.deepEqual(deriveTimelineRange([project({ milestones: { START: null } })], TODAY), { START_MONTH: '01/2026', END_MONTH: '12/2026' });
  assert.deepEqual(deriveTimelineRange([], TODAY), { START_MONTH: '01/2026', END_MONTH: '12/2026' });
});

test('apiToRoadmap: empty settings derive the range from the milestones', () => {
  const out = apiToRoadmap(api([project({ milestones: { START: '2025-02-14', M1: '2026-09-03' } })], {}), { today: TODAY });
  assert.equal(out.TIMELINE.START_MONTH, '02/2025');
  assert.equal(out.TIMELINE.END_MONTH, '09/2026');
});

test('apiToRoadmap: one setting given, the other derived', () => {
  const out = apiToRoadmap(api([project({ milestones: { START: '2025-02-14', M1: '2026-09-03' } })], { start_month: '01/2025' }), { today: TODAY });
  assert.equal(out.TIMELINE.START_MONTH, '01/2025');
  assert.equal(out.TIMELINE.END_MONTH, '09/2026');
});

test('apiToRoadmap: no milestone dates and no settings use the year of today', () => {
  const out = apiToRoadmap(api([project()]), { today: TODAY });
  assert.equal(out.TIMELINE.START_MONTH, '01/2026');
  assert.equal(out.TIMELINE.END_MONTH, '12/2026');
});

// --- null safety (T-02-17) ---
test('apiToRoadmap: missing or malformed input never throws', () => {
  for (const input of [undefined, null, {}, { workspace: null, projects: null }, { workspace: {}, projects: [{}] }]) {
    const out = apiToRoadmap(input, { today: TODAY });
    assert.ok(Array.isArray(out.DELIVERABLES));
    assert.ok(Array.isArray(out.WORKFLOW) && out.WORKFLOW.length > 0);
    assert.deepEqual(out.ENTITY_LABELS, { ...DEFAULT_ENTITY_LABELS });
  }
  const odd = apiToRoadmap(api([project({ tags: null, dependencies: null, milestones: { START: 5, M1: 'garbage' } })]), { today: TODAY });
  assert.deepEqual(odd.DELIVERABLES[0].tags, []);
  assert.equal('dependencies' in odd.DELIVERABLES[0], false);
  assert.deepEqual(odd.DELIVERABLES[0].milestones, { M1: 'garbage' });
});

// --- round trip through the test-only inverse ---
// A fixture row with { START: '' } (the "no dates" row, kept because validateConfig rejects milestones: {})
// has a null date in the API shape, and a null date removes the key, so the round trip yields {}.
function withoutEmptyDates(config) {
  const copy = structuredClone(config);
  for (const d of copy.DELIVERABLES) {
    for (const [k, v] of Object.entries(d.milestones || {})) {
      if (v === '') delete d.milestones[k];
    }
  }
  return copy;
}

// GROUP_ORDER is the one key that differs: the groups table always lists every group, so the round trip returns the
// effective order (listed groups first, then the rest) and not the possibly partial or absent list the fixture had.
// The 'GROUP_ORDER orders groups exactly as Lite renders them' test below proves the two render alike.
function withoutGroupOrder(config) {
  const { GROUP_ORDER: _ignored, ...rest } = config;
  return rest;
}

test('round trip: apiToRoadmap(roadmapToApi(complexConfig)) equals complexConfig (empty dates become absent)', () => {
  const out = apiToRoadmap(roadmapToApi(complexConfig), { today: TODAY });
  assert.deepEqual(withoutGroupOrder(out), withoutGroupOrder(withoutEmptyDates(complexConfig)));
  assert.deepEqual(out.GROUP_ORDER.slice(0, complexConfig.GROUP_ORDER.length), complexConfig.GROUP_ORDER);
});

test('roadmapToApi emits the GET snapshot shape: groups with ids and versions, group_id, task_id, no settings.group_order', () => {
  const payload = roadmapToApi(complexConfig);
  assert.equal('group_order' in payload.workspace.settings, false);
  assert.deepEqual(payload.groups.map((g) => [g.name, g.position, g.version]), [['Platform', 0, 1], ['Apps', 1, 1], ['Data', 2, 1], ['Ops', 3, 1]]);
  assert.equal(new Set(payload.groups.map((g) => g.id)).size, payload.groups.length);
  const byName = new Map(payload.groups.map((g) => [g.name, g.id]));
  for (const project of payload.projects) {
    assert.equal(project.version, 1);
    assert.equal(project.group_id, project.group_name === null ? null : byName.get(project.group_name));
  }
  const ids = new Map(payload.projects.map((p) => [p.name, p.id]));
  const dependencies = payload.projects.flatMap((p) => p.dependencies);
  assert.ok(dependencies.length > 0);
  for (const dep of dependencies) assert.equal(dep.task_id, ids.get(dep.task));
});

test('roadmapToApi carries NON_FILTERABLE_GROUPS into settings.non_filterable_groups', () => {
  const config = { ...complexConfig, NON_FILTERABLE_GROUPS: ['Data'] };
  assert.deepEqual(roadmapToApi(config).workspace.settings.non_filterable_groups, ['Data']);
  assert.equal('non_filterable_groups' in roadmapToApi(complexConfig).workspace.settings, false);
  assert.deepEqual(canonicalRoadmap(config).NON_FILTERABLE_GROUPS, ['Data']);
});

// Lite orders the group sections with core orderGroupNames: GROUP_ORDER first, then the rest alphabetically
// (localeCompare with a GROUP_ORDER, plain code-unit order without one). canonicalRoadmap(...).GROUP_ORDER must
// reproduce that order so the SaaS page, which renders from the groups table, matches Lite.
function renderedGroupOrder(config) {
  const roadmap = buildRoadmapModel({ config, state: structuredClone({ ...DEFAULT_VIEW_STATE }), today: config.TIMELINE.TODAY, theme: 'light' });
  return buildTimelineModel(roadmap).sections.filter((s) => s.kind === 'group').map((s) => s.name);
}

test('canonicalRoadmap(fixture).GROUP_ORDER orders groups exactly as Lite renders them', () => {
  for (const config of [minimalConfig, complexConfig]) {
    const canonical = canonicalRoadmap(config);
    const lite = renderedGroupOrder(config);
    assert.deepEqual(canonical.GROUP_ORDER.filter((name) => lite.includes(name)), lite);
    assert.deepEqual(renderedGroupOrder(canonical), lite);
  }
  // Ops is used by deliverables but missing from the fixture's GROUP_ORDER, so it follows the listed groups.
  assert.deepEqual(canonicalRoadmap(complexConfig).GROUP_ORDER, ['Platform', 'Apps', 'Data', 'Ops']);
});

test('canonicalRoadmap: groups outside GROUP_ORDER follow it, a config without GROUP_ORDER sorts plainly', () => {
  const grouped = (name, group) => ({ ...minimalConfig.DELIVERABLES[0], name, group });
  const base = { ...minimalConfig, DELIVERABLES: [grouped('a', 'b'), grouped('c', 'Z'), grouped('d', 'a'), grouped('e', 'C')] };
  const plain = canonicalRoadmap(base);
  assert.deepEqual(plain.GROUP_ORDER, ['C', 'Z', 'a', 'b']);
  assert.deepEqual(renderedGroupOrder(plain), renderedGroupOrder(base));
  const ordered = canonicalRoadmap({ ...base, GROUP_ORDER: ['b'] });
  assert.equal(ordered.GROUP_ORDER[0], 'b');
  assert.deepEqual(renderedGroupOrder(ordered), renderedGroupOrder({ ...base, GROUP_ORDER: ['b'] }));
});

test('round trip: canonicalRoadmap is idempotent for minimalConfig and complexConfig', () => {
  for (const config of [minimalConfig, complexConfig]) {
    const once = canonicalRoadmap(config);
    assert.deepEqual(canonicalRoadmap(once), once);
  }
});

test('round trip: the canonical workflow of a legacy MILESTONES config is the normalized one', () => {
  const legacy = { TIMELINE: { TODAY, START_MONTH: '01/2026', END_MONTH: '12/2026' }, DELIVERABLES: [{ name: 'A', milestones: { START: '01/02/2026' } }] };
  const out = canonicalRoadmap(legacy);
  assert.deepEqual(out.WORKFLOW, normalizeWorkflow(legacy));
  assert.equal(getMilestones(out.WORKFLOW).length > 0, true);
});

// --- groups table and non-filterable settings (D-18) ---
test('apiToRoadmap: GROUP_ORDER comes from payload.groups ordered by position', () => {
  const payload = { ...api([project()]), groups: [{ name: 'B', position: 0 }, { name: 'A', position: 1 }] };
  assert.deepEqual(apiToRoadmap(payload, { today: TODAY }).GROUP_ORDER, ['B', 'A']);
  const reversed = { ...api([project()]), groups: [{ name: 'A', position: 1 }, { name: 'B', position: 0 }, { name: 'C', position: 2 }] };
  assert.deepEqual(apiToRoadmap(reversed, { today: TODAY }).GROUP_ORDER, ['B', 'A', 'C']);
});

test('apiToRoadmap: a stored settings.group_order never overrides payload.groups', () => {
  const payload = { ...api([project()], { group_order: ['X', 'Y'] }), groups: [{ name: 'B', position: 0 }, { name: 'A', position: 1 }] };
  assert.deepEqual(apiToRoadmap(payload, { today: TODAY }).GROUP_ORDER, ['B', 'A']);
});

test('apiToRoadmap: an empty groups array gives an empty GROUP_ORDER (alphabetical sections)', () => {
  const out = apiToRoadmap({ ...api([project()]), groups: [] }, { today: TODAY });
  assert.deepEqual(out.GROUP_ORDER, []);
});

test('apiToRoadmap: settings.non_filterable_groups becomes NON_FILTERABLE_GROUPS', () => {
  const out = apiToRoadmap(api([project()], { non_filterable_groups: ['A'] }), { today: TODAY });
  assert.deepEqual(out.NON_FILTERABLE_GROUPS, ['A']);
});

test('apiToRoadmap: NON_FILTERABLE_GROUPS is absent unless the setting is an array of strings', () => {
  for (const value of [undefined, 'A', ['A', 1], null, { 0: 'A' }]) {
    const out = apiToRoadmap(api([project()], { non_filterable_groups: value }), { today: TODAY });
    assert.equal('NON_FILTERABLE_GROUPS' in out, false, JSON.stringify(value));
  }
});

test('apiToRoadmap: group names that look like object keys survive in both lists', () => {
  const payload = { ...api([project({ group_name: '__proto__' })], { non_filterable_groups: ['__proto__'] }), groups: [{ name: '__proto__', position: 0 }, { name: 'constructor', position: 1 }] };
  const out = apiToRoadmap(payload, { today: TODAY });
  assert.deepEqual(out.GROUP_ORDER, ['__proto__', 'constructor']);
  assert.deepEqual(out.NON_FILTERABLE_GROUPS, ['__proto__']);
});

test('an empty group adds no timeline section', () => {
  const payload = {
    ...api([project({ id: 'p1', name: 'A', group_name: 'Full' })]),
    groups: [{ name: 'Empty', position: 0 }, { name: 'Full', position: 1 }],
  };
  const config = apiToRoadmap(payload, { today: TODAY });
  const roadmap = buildRoadmapModel({ config, state: { ...structuredClone({ ...DEFAULT_VIEW_STATE }) }, today: TODAY, theme: 'light' });
  const sections = buildTimelineModel(roadmap).sections.map((section) => (section.kind === 'group' ? section.name : section.kind));
  assert.deepEqual(sections, ['Full', 'ungrouped']);
});
