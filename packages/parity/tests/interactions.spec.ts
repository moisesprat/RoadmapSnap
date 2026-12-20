import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { comparePngs, MAX_DIFF_RATIO } from '../lib/compare'
import { FIXTURES, canonicalLiteConfig, newIsolatedContext, openLite } from '../lib/lite'
import { openSaas, recordedChangeSets } from '../lib/saas'
import { parkPointer, STATES } from '../lib/states'

// Behavior that a screenshot cannot show, checked on both products with the same steps (VIEW-03).
const LITE_URL = 'http://127.0.0.1:4302/'

async function openPages(browser: import('@playwright/test').Browser): Promise<{ name: string; page: Page }[]> {
  const context = await newIsolatedContext(browser)
  const config = FIXTURES.complex
  return [
    { name: 'Lite', page: await openLite(context, LITE_URL, { config: canonicalLiteConfig(config), theme: 'light' }) },
    { name: 'SaaS', page: await openSaas(context, { config, theme: 'light' }) },
  ]
}

test('after a debounced search the search input keeps focus with the caret at the end', async ({ browser }) => {
  for (const { name, page } of await openPages(browser)) {
    await STATES.search(page, 0)
    const focus = await page.evaluate(() => {
      const el = document.activeElement as HTMLInputElement | null
      return {
        isSearch: el?.classList.contains('filter-input') ?? false,
        value: el?.value ?? '',
        caret: el?.selectionStart ?? -1,
      }
    })
    expect(focus.isSearch, `${name}: focus is on the search input`).toBe(true)
    expect(focus.value, `${name}: the search term is kept`).toBe('Platform')
    expect(focus.caret, `${name}: the caret is at the end`).toBe(focus.value.length)
  }
})

test('a click outside the exclusion list clears an active status filter', async ({ browser }) => {
  for (const { name, page } of await openPages(browser)) {
    await STATES.status(page, 0)
    expect(await page.locator('.kpi-card.active').count(), `${name}: the status filter is active`).toBeGreaterThan(0)
    await page.locator('.page-footer').click()
    await expect(page.locator('.kpi-card.active'), `${name}: the status filter is cleared`).toHaveCount(0)
  }
})

// Editing behavior in a real browser (Phase 3): the marker drag (EDIT-05, D-06), the panel opening from a row name
// (D-01) and the header layout (UI-SPEC backstops). jsdom has no layout or pointer capture, so these cannot live in the
// component tests. Every case runs on the SaaS page with the complex fixture, light theme.
type Box = { x: number; y: number; width: number; height: number }

/** The bounding boxes of the elements matching `selector` inside `scope`, in DOM order. */
async function boxes(scope: import('@playwright/test').Locator, selector: string): Promise<Box[]> {
  return scope.locator(selector).evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, width: r.width, height: r.height }
    }),
  )
}

async function openEditing(
  browser: import('@playwright/test').Browser,
  role: 'viewer' | 'editor',
  config: unknown = FIXTURES.complex,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await newIsolatedContext(browser)
  const page = await openSaas(context, { config, theme: 'light', role })
  return { context, page }
}

/** Presses on the center of `marker`, moves `dx` pixels right in several steps and releases. */
async function dragBy(page: Page, point: { x: number; y: number }, dx: number): Promise<void> {
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  for (let step = 1; step <= 6; step++) await page.mouse.move(point.x + (dx * step) / 6, point.y)
  await page.mouse.up()
}

async function center(locator: import('@playwright/test').Locator): Promise<{ x: number; y: number }> {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Waits for running CSS transitions (a card fading out of its hover style) so a screenshot shows the resting state. */
async function finishTransitions(page: Page): Promise<void> {
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => null))))
}

function row(page: Page, name: string) {
  return page.locator('.lite-area .data-source-row').filter({ has: page.locator(`.source-name-text:text-is("${name}")`) })
}

test('EDIT-05: dragging a marker as an editor sends one milestone.set with a later date and moves nothing else', async ({
  browser,
}) => {
  const { context, page } = await openEditing(browser, 'editor')
  const area = page.locator('.lite-area')
  const identity = row(page, 'Identity Service')
  // The second marker (M1): the first stands under 2% of the track and is drawn as a small dot, which a move turns into a
  // labelled marker of another size (Lite's rule), so its box would change for that reason alone.
  const target = identity.locator('.milestone-marker').nth(1)

  const beforeMarkers = await boxes(area, '.milestone-marker')
  const beforeBars = await boxes(area, '.gantt-bar')
  const dragged = (await boxes(identity, '.milestone-marker'))[1]
  const draggedIndex = beforeMarkers.findIndex((b) => b.x === dragged.x && b.y === dragged.y)
  expect(draggedIndex, 'the dragged marker is found among all markers').toBeGreaterThanOrEqual(0)
  expect(await target.evaluate((el) => getComputedStyle(el).cursor), 'an editor sees a grab cursor').toBe('grab')

  await dragBy(page, await center(target), 60)

  await expect.poll(() => recordedChangeSets(page).length, 'one change set is sent').toBe(1)
  // Time for a second request to show up: a drag must never send two.
  await page.waitForTimeout(300)
  const sent = recordedChangeSets(page)
  expect(sent).toHaveLength(1)
  expect(sent[0].ops).toHaveLength(1)
  const op = sent[0].ops[0]
  expect(op.op).toBe('milestone.set')
  expect(op.key).toBe('M1')
  expect(op.date, 'the snapped date is a whole ISO day').toMatch(/^\d{4}-\d{2}-\d{2}$/)
  expect(op.date > '2025-03-15', 'the date is later than the original 15/03/2025').toBe(true)
  expect(Object.keys(sent[0].expected), 'the loaded version of the deliverable is sent').toEqual([op.task])

  // After the save and the refetch the marker stands at the new date, about 60px to the right.
  await expect
    .poll(async () => (await boxes(area, '.milestone-marker'))[draggedIndex].x - dragged.x, { timeout: 5000 })
    .toBeGreaterThan(40)
  const afterMarkers = await boxes(area, '.milestone-marker')
  expect(afterMarkers[draggedIndex].x - dragged.x, 'the marker moved about 60px').toBeLessThan(80)
  expect(afterMarkers[draggedIndex].y, 'the marker stayed on its row').toBe(dragged.y)
  afterMarkers.forEach((box, index) => {
    if (index !== draggedIndex) expect(box, `marker ${index} did not move`).toEqual(beforeMarkers[index])
  })
  // The dragged row's bar follows its milestones; the bars of every other row stay where they were.
  const afterBars = await boxes(area, '.gantt-bar')
  const ownBars = new Set<number>()
  const identityBarCount = await identity.locator('.gantt-bar').count()
  const firstOwn = await area.locator('.gantt-bar').evaluateAll(
    (els, name) => els.findIndex((el) => el.closest('.data-source-row')?.querySelector('.source-name-text')?.textContent === name),
    'Identity Service',
  )
  for (let i = 0; i < identityBarCount; i++) ownBars.add(firstOwn + i)
  expect(afterBars).toHaveLength(beforeBars.length)
  let compared = 0
  afterBars.forEach((box, index) => {
    if (ownBars.has(index)) return
    expect(box, `bar ${index} did not move`).toEqual(beforeBars[index])
    compared += 1
  })
  expect(compared, 'the bars of other rows were compared').toBeGreaterThan(0)
  await context.close()
})

test('with overlapping markers the topmost in DOM order is grabbed and exactly one of them moves', async ({
  browser,
}) => {
  // Lite keeps one marker of any cluster closer than 2% of the track, so two markers of a row never share a date. The
  // closest they can stand is just over that distance, which still overlaps in pixels on a narrow track: API Gateway's
  // M2 is 12 days (2.2% of the 545 day timeline) after its M1, on a 1024px page.
  const config = structuredClone(FIXTURES.complex)
  const gateway = config.DELIVERABLES.find((d) => d.name === 'API Gateway')!
  gateway.milestones.M1 = '01/06/2025'
  gateway.milestones.M2 = '13/06/2025'
  const { context, page } = await openEditing(browser, 'editor', config)
  await page.setViewportSize({ width: 1024, height: 3000 })
  await page.evaluate(async () => {
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
  })
  const gatewayRow = row(page, 'API Gateway')
  const before = await boxes(gatewayRow, '.milestone-marker')
  const labels = await gatewayRow.locator('.milestone-marker').evaluateAll((els) => els.map((el) => el.textContent ?? ''))
  const first = labels.findIndex((text) => text.startsWith('M1'))
  const second = labels.findIndex((text) => text.startsWith('M2'))
  expect(first, 'the M1 marker is drawn').toBeGreaterThanOrEqual(0)
  expect(second, 'the M2 marker is drawn after it').toBe(first + 1)
  const [a, b] = [before[first], before[second]]
  expect(a.x + a.width, 'the two markers overlap in pixels').toBeGreaterThan(b.x)

  // A point inside both markers.
  const point = { x: (b.x + a.x + a.width) / 2, y: a.y + a.height / 2 }
  const topIndex = await page.evaluate(({ x, y }) => {
    const top = document.elementFromPoint(x, y)?.closest('.milestone-marker')
    return top ? Array.from(top.parentElement!.querySelectorAll('.milestone-marker')).indexOf(top) : -1
  }, point)
  expect(topIndex, 'the topmost marker is the later one in DOM order').toBe(second)

  await dragBy(page, point, 60)
  await expect.poll(() => recordedChangeSets(page).length).toBe(1)
  await page.waitForTimeout(300)
  expect(recordedChangeSets(page)).toHaveLength(1)
  const [op, ...others] = recordedChangeSets(page)[0].ops
  expect(others, 'one op').toEqual([])
  expect(op.key, 'the grabbed marker is the topmost, M2').toBe('M2')
  await expect
    .poll(async () => {
      const now = await boxes(gatewayRow, '.milestone-marker')
      return now.map((box, i) => (box.x !== before[i]?.x ? i : -1)).filter((i) => i >= 0)
    })
    .toEqual([second])
  await context.close()
})

test('as a viewer markers have no grab cursor and a drag sends no request', async ({ browser }) => {
  const { context, page } = await openEditing(browser, 'viewer')
  const target = row(page, 'Identity Service').locator('.milestone-marker').first()
  expect(await target.evaluate((el) => getComputedStyle(el).cursor)).not.toBe('grab')
  const before = await boxes(page.locator('.lite-area'), '.milestone-marker')
  await dragBy(page, await center(target), 60)
  await page.waitForTimeout(500)
  expect(recordedChangeSets(page)).toHaveLength(0)
  expect(await boxes(page.locator('.lite-area'), '.milestone-marker'), 'nothing moved').toEqual(before)
  await context.close()
})

test('D-01: opening the panel from a row name leaves the Lite area as it was', async ({ browser }, testInfo) => {
  const { context, page } = await openEditing(browser, 'editor')
  const area = page.locator('.lite-area')
  // A view state to lose: the 6 month zoom and a status filter.
  await STATES.zoom6(page, 0)
  await STATES.status(page, 0)
  const viewState = () =>
    page.evaluate(() => ({
      zoom: document.querySelector('.zoom-btn.active')?.textContent ?? null,
      activeKpi: document.querySelectorAll('.kpi-card.active').length,
      search: (document.querySelector('.filter-input') as HTMLInputElement | null)?.value ?? null,
      rows: document.querySelectorAll('.data-source-row').length,
      collapsed: document.querySelectorAll('.group-header.collapsed, .group-collapsed').length,
    }))
  const state = await viewState()
  expect(state.activeKpi, 'a status filter is active').toBeGreaterThan(0)
  await parkPointer(page)
  await finishTransitions(page)
  const before = await area.screenshot()

  await area.locator('.source-name-text').first().click()
  await expect(page.getByRole('dialog', { name: /./ })).toBeVisible()
  expect(await viewState(), 'the view state while the panel is open').toEqual(state)

  await page.getByRole('button', { name: 'Close deliverable panel' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await viewState(), 'the view state after the panel closed').toEqual(state)
  await parkPointer(page)
  await finishTransitions(page)
  const result = comparePngs(before, await area.screenshot())
  if (result.ratio > MAX_DIFF_RATIO) await testInfo.attach('diff-panel.png', { body: result.diffPng, contentType: 'image/png' })
  expect(result.ratio, `${result.diffPixels} pixels differ after the panel closed`).toBeLessThanOrEqual(MAX_DIFF_RATIO)
  await context.close()
})

for (const width of [768, 1024]) {
  test(`at ${width}px the header wraps with no horizontal scroll and the filter bar still sticks at 10px`, async ({
    browser,
  }) => {
    const { context, page } = await openEditing(browser, 'editor')
    await page.setViewportSize({ width, height: 700 })
    await page.evaluate(async () => {
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    })
    const widths = () =>
      page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }))
    const initial = await widths()
    expect(initial.scroll, `no horizontal page scroll at ${width}px`).toBe(initial.client)
    await page.evaluate(() => window.scrollTo(0, 400))
    await page.evaluate(async () => {
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    })
    expect(await page.evaluate(() => window.scrollY), 'the page scrolled').toBe(400)
    const top = await page.locator('.filter-bar').evaluate((el) => el.getBoundingClientRect().top)
    expect(top, 'the filter bar sticks at top 10px').toBe(10)
    const after = await widths()
    expect(after.scroll).toBe(after.client)
    await context.close()
  })
}
