import { readFileSync } from 'node:fs'
import { test, expect } from '@playwright/test'
import { comparePngs, MAX_DIFF_RATIO } from '../lib/compare'
import { FIXTURES, newIsolatedContext, openLite, todayOf } from '../lib/lite'
import { openSaas } from '../lib/saas'
// @ts-ignore plain JavaScript source without declarations
import { parseConfigSource } from '../../api/src/services/liteImport/evaluate.js'
// @ts-ignore relative path: the container installs only this workspace, so the core package is not linked
import { buildLiteImport } from '../../core/src/index.js'

// IMP-02, D-21: an imported roadmap looks exactly like the Lite page of the same config. Lite is the oracle: it renders
// the RAW config (no canonicalization) with the clock frozen on the config's own TIMELINE.TODAY. The SaaS page renders
// the preview buildLiteImport produced, served as the workspace payload (the preview is by contract the exact payload
// the workspace GET returns after the import is saved, 03-13), under the same frozen clock. Both sides are rendered
// live in the same run: no committed baselines (D-10).
const LITE_URL = 'http://127.0.0.1:4302/'

const THEMES = ['light', 'dark'] as const

/**
 * The payload GET /workspaces/:id/projects returns once the import is saved: the preview plus the two fields the server
 * assigns on create (the preview carries an empty workspace id and no slug). Everything the Lite area draws is the
 * preview's own.
 */
function servedAfterSave(preview: any): any {
  return {
    ...preview,
    workspace: { ...preview.workspace, id: '00000000-0000-4000-8000-0000000000b1', slug: 'imported' },
  }
}

/** Reads js/config_base.js the way the import route does: as text, through the real evaluator, never executed. */
function configBase(): any {
  const source = readFileSync(new URL('../../../js/config_base.js', import.meta.url), 'utf8')
  const parsed = parseConfigSource(source)
  if (parsed.errors.length > 0) {
    throw new Error(`js/config_base.js does not parse: ${JSON.stringify(parsed.errors)}`)
  }
  return parsed.config
}

const CASES = [
  { name: 'config_base', config: configBase() },
  { name: 'minimal', config: FIXTURES.minimal },
  { name: 'complex', config: FIXTURES.complex },
] as const

// A skipped config or theme must not pass silently: the suite asserts its own case count.
test('the import matrix covers 3 configs x 2 themes', () => {
  expect(CASES.map((c) => c.name)).toEqual(['config_base', 'minimal', 'complex'])
  expect(THEMES).toHaveLength(2)
  expect(CASES.length * THEMES.length).toBe(6)
})

test('js/config_base.js parses through the import evaluator with zero errors', () => {
  const parsed = parseConfigSource(readFileSync(new URL('../../../js/config_base.js', import.meta.url), 'utf8'))
  expect(parsed.errors).toEqual([])
  expect(parsed.config).not.toBeNull()
})

for (const { name, config } of CASES) {
  for (const theme of THEMES) {
    test(`the import preview matches Lite with a frozen today: ${name} / ${theme}`, async ({ browser }, testInfo) => {
      const built = buildLiteImport(config, { filename: `${name}.js` })
      expect(built.report.errors, `${name}: the import report has errors`).toEqual([])
      expect(built.preview, `${name}: the import has a preview`).not.toBeNull()
      const now = todayOf(config)

      const context = await newIsolatedContext(browser)
      const lite = await openLite(context, LITE_URL, { config, theme, now })
      const saas = await openSaas(context, { config, theme, now, payload: servedAfterSave(built.preview) })
      const a = await lite.locator('body').screenshot()
      const b = await saas.locator('.lite-area').screenshot()
      const result = comparePngs(a, b)
      if (result.ratio > MAX_DIFF_RATIO) {
        await testInfo.attach(`diff-${name}-${theme}.png`, { body: result.diffPng, contentType: 'image/png' })
      }
      expect(
        result.ratio,
        `${name}/${theme}: ${result.diffPixels} of ${result.width * result.height} pixels differ`,
      ).toBeLessThanOrEqual(MAX_DIFF_RATIO)
      await context.close()
    })
  }
}
