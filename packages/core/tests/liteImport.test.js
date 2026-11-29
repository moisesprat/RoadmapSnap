import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../src/index.js';
import { minimalConfig } from '../../../tests/fixtures/config.minimal.js';
import { complexConfig } from '../../../tests/fixtures/config.complex.js';

const { buildLiteImport } = core;

const workflow = [
  { type: 'state', key: 'NS', short: 'NS', title: 'Not Started' },
  { type: 'milestone', key: 'START', short: 'GO', title: 'Start' },
  { type: 'state', key: 'DEV', short: 'DEV', title: 'In Development' },
  { type: 'milestone', key: 'A1', short: 'A1', title: 'Built' },
  { type: 'state', key: 'DONE', short: 'DONE', title: 'Done' },
];

function task(name, extra = {}) {
  return { name, atRisk: false, showInTimeline: true, milestones: { START: '01/01/2026', A1: '01/06/2026' }, ...extra };
}

function config(deliverables, extra = {}) {
  return {
    TIMELINE: { TODAY: '15/04/2026', START_MONTH: '01/2026', END_MONTH: '12/2026' },
    WORKFLOW: workflow,
    DELIVERABLES: deliverables,
    ...extra,
  };
}

const byCode = (entries, code) => entries.filter((entry) => entry.code === code);

// --- validateConfig in core ---

test('core validateConfig builds every message from the root it is given', () => {
  assert.equal(typeof core.validateConfig, 'function');
  assert.deepEqual(core.validateConfig(null, { root: 'CONFIG' }).errors, ['CONFIG is missing.']);
  assert.deepEqual(core.validateConfig({}, { root: 'CONFIG' }).errors.slice(0, 2), [
    'CONFIG.TIMELINE must exist and be an object.',
    'CONFIG.WORKFLOW must be an array.',
  ]);
  assert.deepEqual(core.validateConfig({}).errors.slice(0, 1), ['config.TIMELINE must exist and be an object.']);
});

test('core validateConfig accepts the fixtures with no errors', () => {
  assert.equal(typeof core.validateConfig, 'function');
  assert.deepEqual(core.validateConfig(minimalConfig, { root: 'CONFIG' }).errors, []);
  assert.deepEqual(core.validateConfig(complexConfig, { root: 'CONFIG' }).errors, []);
});

// --- blocking errors (D-19) ---

test('two deliverables named alike after trimming are a blocking error at the second name', () => {
  const result = buildLiteImport(config([task('A'), task(' A ')]));
  const errors = byCode(result.report.errors, 'DUPLICATE_NAME');
  assert.deepEqual(errors, [{ code: 'DUPLICATE_NAME', message: 'Two deliverables are named "A". Names must be unique.', path: 'DELIVERABLES[1].name' }]);
  assert.equal(result.preview, null);
});

test('a reserved workflow state key is a blocking error at WORKFLOW[i].key (WR-01)', () => {
  const reserved = workflow.map((item, index) => (index === 0 ? { ...item, key: 'total' } : item));
  const result = buildLiteImport(config([task('A')], { WORKFLOW: reserved }));
  assert.deepEqual(byCode(result.report.errors, 'RESERVED_KEY').map((e) => e.path), ['WORKFLOW[0].key']);
  assert.equal(result.preview, null);
});

test('a timeline before 1970 and a span of 700 months are blocking errors at TIMELINE (WR-02)', () => {
  const early = buildLiteImport(config([task('A')], { TIMELINE: { START_MONTH: '01/1960', END_MONTH: '01/2026' } }));
  assert.deepEqual(byCode(early.report.errors, 'TIMELINE_RANGE').map((e) => e.path), ['TIMELINE']);
  const long = buildLiteImport(config([task('A')], { TIMELINE: { START_MONTH: '01/2000', END_MONTH: '05/2058' } }));
  assert.deepEqual(byCode(long.report.errors, 'TIMELINE_RANGE').map((e) => e.path), ['TIMELINE']);
  assert.equal(long.preview, null);
});

test('a timeline that ends before it starts is a blocking error', () => {
  const result = buildLiteImport(config([task('A')], { TIMELINE: { START_MONTH: '06/2026', END_MONTH: '01/2026' } }));
  assert.equal(byCode(result.report.errors, 'TIMELINE_RANGE').length, 1);
});

test('an impossible calendar date is a blocking error naming the milestone (D-24)', () => {
  const result = buildLiteImport(config([task('A', { milestones: { START: '01/01/2026', A1: '31/04/2026' } })]));
  assert.deepEqual(byCode(result.report.errors, 'INVALID_DATE').map((e) => e.path), ['DELIVERABLES[0].milestones.A1']);
  assert.equal(result.preview, null);
});

test('prototype keys anywhere in the config are blocking errors (T-03-16)', () => {
  const polluted = JSON.parse('{"name":"A","milestones":{"START":"01/01/2026","A1":"01/06/2026"},"__proto__":{"x":1}}');
  const result = buildLiteImport(config([polluted, task('B', { constructor: 1 })]));
  assert.deepEqual(byCode(result.report.errors, 'FORBIDDEN_KEY').map((e) => e.path), ['DELIVERABLES[0].__proto__', 'DELIVERABLES[1].constructor']);
  assert.equal(result.preview, null);
});

test('a config that fails validateConfig is reported as CONFIG_INVALID and never throws', () => {
  const result = buildLiteImport(null);
  assert.deepEqual(result.report.errors.map((e) => e.code), ['CONFIG_INVALID']);
  assert.equal(result.preview, null);
  assert.equal(buildLiteImport({ ...minimalConfig, DELIVERABLES: [] }).preview, null);
});

// --- warnings never block (D-24) ---

test('a dependency on an unknown task is skipped with a warning at its config path', () => {
  const result = buildLiteImport(config([task('A'), task('B'), task('C', { dependencies: ['Nope', 'A'] })]));
  assert.deepEqual(result.report.errors, []);
  const unknown = byCode(result.report.warnings, 'UNKNOWN_TASK');
  assert.deepEqual(unknown.map((w) => w.path), ['DELIVERABLES[2].dependencies[0]']);
  assert.equal(result.report.counts.dependencies, 1);
  assert.equal(result.preview.projects[2].dependencies.length, 1);
});

test('a self dependency, a repeat and an unknown milestone key are skipped with warnings', () => {
  const result = buildLiteImport(config([
    task('A'),
    task('B', { dependencies: ['B', 'A', 'A', { task: 'A', from: 'ZZ' }] }),
  ]));
  assert.deepEqual(result.report.errors, []);
  assert.deepEqual(byCode(result.report.warnings, 'SELF_DEPENDENCY').map((w) => w.path), ['DELIVERABLES[1].dependencies[0]']);
  assert.deepEqual(byCode(result.report.warnings, 'DUPLICATE_DEPENDENCY').map((w) => w.path), ['DELIVERABLES[1].dependencies[2]']);
  assert.deepEqual(byCode(result.report.warnings, 'UNKNOWN_MILESTONE').map((w) => w.path), ['DELIVERABLES[1].dependencies[3]']);
  assert.equal(result.report.counts.dependencies, 1);
});

test('a loop that is already in the file imports as it is with one CYCLE warning', () => {
  const result = buildLiteImport(config([task('A', { dependencies: ['B'] }), task('B', { dependencies: ['A'] })]));
  assert.deepEqual(result.report.errors, []);
  const loops = byCode(result.report.warnings, 'CYCLE');
  assert.equal(loops.length, 1);
  assert.match(loops[0].message, /^Would create a loop: /);
  assert.equal(loops[0].path, 'DELIVERABLES[1].dependencies[0]');
  assert.notEqual(result.preview, null);
  assert.equal(result.report.counts.dependencies, 2);
});

test('a GROUP_ORDER name with no deliverables is an empty group and one warning', () => {
  const result = buildLiteImport(config([task('A', { group: 'Alpha' })], { GROUP_ORDER: ['Ghosts', 'Alpha'] }));
  assert.deepEqual(result.report.errors, []);
  assert.deepEqual(byCode(result.report.warnings, 'EMPTY_GROUP').map((w) => w.path), ['GROUP_ORDER[0]']);
  assert.equal(result.report.warnings.filter((w) => /GROUP_ORDER/.test(w.message)).length, 1);
  assert.deepEqual(result.preview.groups.map((g) => g.name), ['Ghosts', 'Alpha']);
  assert.deepEqual(result.preview.groups.map((g) => g.position), [0, 1]);
});

test('groups follow GROUP_ORDER first, then the rest alphabetically', () => {
  const result = buildLiteImport(config(
    [task('1', { group: 'Zeta' }), task('2', { group: 'Beta' }), task('3', { group: 'Alpha' }), task('4', { group: 'Mid' }), task('5')],
    { GROUP_ORDER: ['Zeta', 'Mid'] },
  ));
  assert.deepEqual(result.preview.groups.map((g) => g.name), ['Zeta', 'Mid', 'Alpha', 'Beta']);
  assert.equal(result.preview.projects[4].group_id, null);
});

test('a date that is not DD/MM/YYYY, a dropped milestone key and a non-http link are warnings with paths', () => {
  const result = buildLiteImport(config([
    task('A', { milestones: { START: '2026-01-15', A1: '01/06/2026', EXTRA: '01/07/2026' }, link: 'javascript:alert(1)' }),
  ]));
  assert.deepEqual(result.report.errors, []);
  assert.deepEqual(byCode(result.report.warnings, 'NOT_A_DATE').map((w) => w.path), ['DELIVERABLES[0].milestones.START']);
  assert.deepEqual(byCode(result.report.warnings, 'DROPPED_KEY').map((w) => w.path), ['DELIVERABLES[0].milestones.EXTRA']);
  assert.deepEqual(byCode(result.report.warnings, 'DROPPED_LINK').map((w) => w.path), ['DELIVERABLES[0].link']);
  assert.deepEqual(result.preview.projects[0].milestones, { A1: '2026-06-01' });
  assert.equal(result.preview.projects[0].external_link, null);
});

test('a warning that Lite validation already raises with a path is not reported twice', () => {
  const result = buildLiteImport(config([task('A', { dependencies: ['Nope'], milestones: { START: 'soon', A1: '01/06/2026' } })]));
  assert.equal(result.report.warnings.filter((w) => /Nope/.test(w.message)).length, 1);
  assert.equal(result.report.warnings.filter((w) => /soon/.test(w.message)).length, 1);
});

// --- workspace mapping (D-18, D-25) ---

test('the workspace holds the workflow, labels, texts and settings, and never today', () => {
  const result = buildLiteImport({ ...complexConfig, NON_FILTERABLE_GROUPS: ['Ops'] });
  assert.deepEqual(result.workspace.workflow_definition, complexConfig.WORKFLOW);
  assert.deepEqual(result.workspace.entity_labels, complexConfig.ENTITY_LABELS);
  assert.deepEqual(result.workspace.dashboard_text, complexConfig.DASHBOARD_TEXT);
  assert.deepEqual(result.workspace.settings, { start_month: '01/2025', end_month: '06/2026', non_filterable_groups: ['Ops'] });
  assert.deepEqual(result.preview.workspace.settings, result.workspace.settings);
  assert.equal(JSON.stringify(result.workspace).includes('15/04/2026'), false);
});

test('a config without labels or texts stores the fallbacks Lite renders', () => {
  const { workspace } = buildLiteImport(minimalConfig);
  assert.deepEqual(workspace.entity_labels, { singular: 'Item', plural: 'Items', columnHeader: 'Item', scopeLabel: 'items' });
  assert.deepEqual(workspace.dashboard_text, { title: 'Roadmap Dashboard', totalSubtitleSuffix: 'in scope' });
  assert.deepEqual(workspace.settings, { start_month: '01/2026', end_month: '12/2026' });
});

test('import never widens the stored timeline range (D-25)', () => {
  const result = buildLiteImport(config([task('A', { milestones: { START: '01/01/2031', A1: '01/06/2031' } })]));
  assert.deepEqual(result.report.errors, []);
  assert.deepEqual(result.preview.workspace.settings, { start_month: '01/2026', end_month: '12/2026' });
  assert.equal(byCode(result.report.warnings, 'RANGE_WIDENED').length, 0);
});

test('a milestone that is dated before the one preceding it is a MILESTONE_ORDER warning with a path', () => {
  const result = buildLiteImport(config([task('A', { milestones: { START: '01/06/2026', A1: '01/01/2026' } })]));
  assert.deepEqual(result.report.errors, []);
  assert.deepEqual(byCode(result.report.warnings, 'MILESTONE_ORDER').map((w) => w.path), ['DELIVERABLES[0]']);
});

// --- suggested name (D-17) and determinism ---

test('suggestedName is the dashboard title, else the file name without directory and extension', () => {
  assert.equal(buildLiteImport(complexConfig, { filename: 'x.js' }).suggestedName, 'Complex Program Dashboard');
  assert.equal(buildLiteImport(minimalConfig, { filename: 'plans/Q3 roadmap.js' }).suggestedName, 'Q3 roadmap');
  assert.equal(buildLiteImport({ ...minimalConfig, DASHBOARD_TEXT: { title: '  ' } }, { filename: 'config_a.b.js' }).suggestedName, 'config_a.b');
});

test('the default ids are deterministic UUID-shaped values and newId overrides them', () => {
  const first = buildLiteImport(complexConfig);
  const second = buildLiteImport(complexConfig);
  assert.deepEqual(first.preview, second.preview);
  for (const row of [...first.preview.groups, ...first.preview.projects]) assert.match(row.id, core.UUID_PATTERN);
  let n = 0;
  const custom = buildLiteImport(minimalConfig, { newId: () => `11111111-1111-4111-8111-${String(++n).padStart(12, '0')}` });
  assert.match(custom.preview.projects[0].id, /^11111111-/);
});

// --- hardening ---

test('configs of the wrong shape never throw and never produce a preview', () => {
  for (const junk of ['x', 7, [], {}, { WORKFLOW: [null, 1, 'a'], DELIVERABLES: [null, 5], TIMELINE: 3 }, { ...minimalConfig, DELIVERABLES: [null, { name: 4 }] }]) {
    const result = buildLiteImport(junk);
    assert.ok(result.report.errors.length > 0);
    assert.equal(result.preview, null);
  }
});

test('a file that needs more changes than one change set holds is a TOO_LARGE error', () => {
  const many = Array.from({ length: core.LIMITS.OPS_MAX + 1 }, (_, i) => task('Item ' + i));
  const result = buildLiteImport(config(many));
  assert.deepEqual(result.report.errors.map((e) => e.code), ['TOO_LARGE']);
  assert.equal(result.preview, null);
});

test('a change set of exactly the limit imports', () => {
  const result = buildLiteImport(config(Array.from({ length: core.LIMITS.OPS_MAX }, (_, i) => task('Item ' + i))));
  assert.deepEqual(result.report.errors, []);
  assert.equal(result.preview.projects.length, core.LIMITS.OPS_MAX);
});

test('an applyOps rule error carries the path of the deliverable it came from', () => {
  const result = buildLiteImport(config([task('A'), task('B', { milestones: { START: '01/01/1999', A1: '01/06/2026' } })]));
  assert.deepEqual(result.report.errors.map((e) => [e.code, e.path]), [['INVALID_DATE', 'DELIVERABLES[1]']]);
});
