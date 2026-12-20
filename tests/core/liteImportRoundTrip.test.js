// IMP-02 (core half): a Lite config imported through buildLiteImport renders the same Lite HTML as the config itself.
// Lite is the oracle (D-21): when this fails, change the import mapping, never Lite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderLiteHTML } from '../helpers/liteRender.js';
import { minimalConfig } from '../fixtures/config.minimal.js';
import { complexConfig } from '../fixtures/config.complex.js';

const { buildLiteImport, apiToRoadmap } = await import('../../packages/core/src/index.js');

for (const [name, config] of [['minimal', minimalConfig], ['complex', complexConfig]]) {
  test(`the ${name} fixture imports without errors and renders the same Lite HTML`, async () => {
    const result = buildLiteImport(config);
    assert.deepEqual(result.report.errors, []);
    assert.notEqual(result.preview, null);
    const imported = await renderLiteHTML(apiToRoadmap(result.preview, { today: config.TIMELINE.TODAY }));
    const original = await renderLiteHTML(config);
    assert.equal(imported, original);
  });
}

test('the complex fixture reports the counts of its deliverables, groups and dependencies', () => {
  const dependencies = complexConfig.DELIVERABLES.reduce((sum, d) => sum + (d.dependencies || []).length, 0);
  const groups = new Set(complexConfig.DELIVERABLES.map((d) => d.group).filter(Boolean));
  const { report } = buildLiteImport(complexConfig);
  assert.deepEqual(report.counts, { deliverables: complexConfig.DELIVERABLES.length, groups: groups.size, dependencies });
});
