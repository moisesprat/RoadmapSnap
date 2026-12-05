// Golden-markup test (D-01): the React timeline grid must equal Lite's renderTimelineGrid for the same core
// TimelineModel, including every title attribute (resolved OQ3: tooltip text is asserted on the DOM).
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { LiteTimelineGrid } from './LiteTimelineGrid'
import { normalizeHtmlString, normalizeMarkup } from '../../test/goldenMarkup'
import { liteModelFor } from '../../test/liteRenderer'
import { firePointer } from '../../test/pointer'
// @ts-ignore Lite fixtures are plain JavaScript without declarations
import { minimalConfig } from '../../../../../tests/fixtures/config.minimal.js'
// @ts-ignore
import { complexConfig } from '../../../../../tests/fixtures/config.complex.js'
// @ts-ignore
import { canonicalRoadmap } from '../../../../../tests/helpers/roadmapToApi.js'

const ALL = { status: 'ALL', riskOnly: false, descopedOnly: false, search: '' }

const states: { name: string; patch: Record<string, unknown> }[] = [
  { name: 'default', patch: {} },
  { name: 'collapsed group', patch: { groupCollapsed: { Platform: true } } },
  { name: 'active graph', patch: { activeDependencyGraph: 'Event Bus' } },
  { name: 'zoom 6mo', patch: { zoom: '6mo' } },
  { name: 'riskOnly', patch: { filter: { ...ALL, riskOnly: true } } },
  { name: 'gantt off', patch: { showGantt: false } },
]

const fixtures: Record<string, unknown> = {}

beforeAll(() => {
  fixtures.minimal = canonicalRoadmap(minimalConfig)
  fixtures.complex = canonicalRoadmap(complexConfig)
})

const noop = () => {}

describe('LiteTimelineGrid golden markup', () => {
  for (const fixtureName of ['minimal', 'complex']) {
    for (const state of states) {
      it(`${fixtureName} / ${state.name} equals Lite's renderTimelineGrid`, async () => {
        const { roadmapModel, liteHtml } = await liteModelFor(fixtures[fixtureName], state.patch)
        const { container } = render(
          <LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={noop} onToggleGraph={noop} />,
        )
        expect(normalizeMarkup(container.firstElementChild as Element)).toBe(normalizeHtmlString(liteHtml.timeline))
      })

      // D-01 parity guardrail: editing adds role, tabindex, aria-label, data-* and handlers, nothing a screenshot sees.
      // Normalizing those away must leave exactly the editable-false markup, and so Lite's own.
      it(`${fixtureName} / ${state.name} with editable differs from the editable-false markup in attributes only`, async () => {
        const { roadmapModel, liteHtml } = await liteModelFor(fixtures[fixtureName], state.patch)
        const plain = render(<LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={noop} onToggleGraph={noop} />)
        const plainMarkup = normalizeMarkup(plain.container.firstElementChild as Element)
        plain.unmount()
        const { container } = render(
          <LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={noop} onToggleGraph={noop} editable onEditRow={noop} />,
        )
        const editable = normalizeMarkup(container.firstElementChild as Element)
        expect(editable).toBe(plainMarkup)
        expect(editable).toBe(normalizeHtmlString(liteHtml.timeline))
      })
    }
  }
})

describe('LiteTimelineGrid tooltips (OQ3)', () => {
  const titlesOf = (root: ParentNode) => Array.from(root.querySelectorAll('[title]')).map((el) => el.getAttribute('title'))

  for (const state of states) {
    it(`complex / ${state.name}: every title value and its order equal Lite's`, async () => {
      const { roadmapModel, liteHtml } = await liteModelFor(fixtures.complex, state.patch)
      const { container } = render(
        <LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={noop} onToggleGraph={noop} />,
      )
      const lite = document.createElement('div')
      lite.innerHTML = liteHtml.timeline
      const expected = titlesOf(lite)
      expect(expected.length).toBeGreaterThan(0)
      expect(titlesOf(container)).toEqual(expected)
    })
  }

  it('keeps the newlines of a multi-line gantt tooltip', async () => {
    const { roadmapModel } = await liteModelFor(fixtures.complex)
    const { container } = render(
      <LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={noop} onToggleGraph={noop} />,
    )
    const bar = container.querySelector('.gantt-bar') as HTMLElement
    expect(bar.getAttribute('title')).toContain('\n')
  })

  it('renders the gantt tooltip overlay in place of the bars when the gantt is off', async () => {
    const { roadmapModel } = await liteModelFor(fixtures.complex, { showGantt: false })
    const { container } = render(
      <LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={noop} onToggleGraph={noop} />,
    )
    expect(container.querySelector('.gantt-bar')).toBeNull()
    expect(container.querySelector('.gantt-tooltip-overlay')).not.toBeNull()
  })
})

describe('LiteTimelineGrid links (T-02-24)', () => {
  it('renders an .info-link only for http(s) links', async () => {
    const { roadmapModel } = await liteModelFor(fixtures.complex)
    const model = structuredClone(roadmapModel.timeline)
    const rows = model.sections.flatMap((section) => section.rows)
    const links = ['javascript:alert(1)', 'data:text/html,x', '/relative/path', 'https://example.com/ok']
    rows.slice(0, links.length).forEach((row, index) => {
      row.link = links[index]
      row.safeLink = links[index].startsWith('http') ? links[index] : null
    })
    rows.slice(links.length).forEach((row) => {
      row.link = null
      row.safeLink = null
    })
    const { container } = render(<LiteTimelineGrid model={model} onToggleGroup={noop} onToggleGraph={noop} />)
    const anchors = Array.from(container.querySelectorAll('.info-link'))
    expect(anchors.map((a) => a.getAttribute('href'))).toEqual(['https://example.com/ok'])
    expect(container.innerHTML).not.toContain('javascript:')
    expect(container.innerHTML).not.toContain('data:text')
    const anchor = anchors[0]
    expect(anchor.getAttribute('target')).toBe('_blank')
    expect(anchor.getAttribute('rel')).toBe('noopener noreferrer')
    expect(anchor.getAttribute('title')).toBe('More info')
  })
})

describe('LiteTimelineGrid interactions', () => {
  it('toggles a group from its header with click, Enter and Space', async () => {
    const { roadmapModel } = await liteModelFor(fixtures.complex)
    const onToggleGroup = vi.fn()
    const { container } = render(
      <LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={onToggleGroup} onToggleGraph={noop} />,
    )
    const header = container.querySelector('.group-header') as HTMLElement
    const name = (roadmapModel.timeline.sections.find((s) => s.kind === 'group') as { name: string }).name
    fireEvent.click(header)
    fireEvent.keyDown(header, { key: 'Enter' })
    fireEvent.keyDown(header, { key: ' ' })
    fireEvent.keyDown(header, { key: 'a' })
    expect(onToggleGroup).toHaveBeenCalledTimes(3)
    expect(onToggleGroup).toHaveBeenCalledWith(name)
  })

  it('toggles the dependency graph from the icon without bubbling to the document', async () => {
    const { roadmapModel } = await liteModelFor(fixtures.complex)
    const onToggleGraph = vi.fn()
    const onDocumentClick = vi.fn()
    document.addEventListener('click', onDocumentClick)
    const { container } = render(
      <LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={noop} onToggleGraph={onToggleGraph} />,
    )
    const icon = container.querySelector('.dependency-icon') as HTMLElement
    const rowName = (icon.closest('.data-source-row') as HTMLElement).querySelector('.source-name-text')!.textContent
    fireEvent.click(icon)
    document.removeEventListener('click', onDocumentClick)
    expect(onToggleGraph).toHaveBeenCalledWith(rowName)
    expect(onDocumentClick).not.toHaveBeenCalled()
  })
})

describe('LiteTimelineGrid edit entry points (D-01, D-04)', () => {
  const nameOf = (el: Element) => (el.textContent ?? '').trim()

  it('opens the editor from a row name by click, Enter and Space, and gives it button semantics and a name', async () => {
    const { roadmapModel } = await liteModelFor(fixtures.complex)
    const onEditRow = vi.fn()
    const { container } = render(
      <LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={noop} onToggleGraph={noop} editable onEditRow={onEditRow} />,
    )
    const label = container.querySelector('.source-name-text') as HTMLElement
    const name = nameOf(label)
    expect(label.getAttribute('role')).toBe('button')
    expect(label.getAttribute('tabindex')).toBe('0')
    expect(label.getAttribute('aria-label')).toBe(`Edit ${name}`)
    fireEvent.click(label)
    fireEvent.keyDown(label, { key: 'Enter' })
    fireEvent.keyDown(label, { key: ' ' })
    fireEvent.keyDown(label, { key: 'a' })
    expect(onEditRow).toHaveBeenCalledTimes(3)
    expect(onEditRow).toHaveBeenCalledWith(name)
  })

  it('opens the editor from a gantt bar by mouse only (no tab stop)', async () => {
    const { roadmapModel } = await liteModelFor(fixtures.complex)
    const onEditRow = vi.fn()
    const { container } = render(
      <LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={noop} onToggleGraph={noop} editable onEditRow={onEditRow} />,
    )
    const bar = container.querySelector('.gantt-bar') as HTMLElement
    const rowName = nameOf(bar.closest('.data-source-row')!.querySelector('.source-name-text')!)
    expect(bar.hasAttribute('tabindex')).toBe(false)
    expect(bar.hasAttribute('role')).toBe(false)
    fireEvent.click(bar)
    expect(onEditRow).toHaveBeenCalledWith(rowName)
  })

  it('never opens the editor from the group header, dependency icon, info link, status or risk indicator', async () => {
    const { roadmapModel } = await liteModelFor(fixtures.complex)
    const onEditRow = vi.fn()
    const { container } = render(
      <LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={noop} onToggleGraph={noop} editable onEditRow={onEditRow} />,
    )
    // Group toggling and the dependency graph keep their own meaning; neither may also open the editor.
    expect(container.querySelector('.group-header')).not.toBeNull()
    expect(container.querySelector('.dependency-icon')).not.toBeNull()
    for (const selector of ['.group-header', '.dependency-icon', '.info-link', '.status-indicator', '.risk-indicator']) {
      const targets = Array.from(container.querySelectorAll(selector))
      for (const target of targets) {
        fireEvent.click(target)
        fireEvent.keyDown(target, { key: 'Enter' })
      }
    }
    expect(onEditRow).not.toHaveBeenCalled()
  })

  it('adds attributes and handlers only: same elements and text as without editing', async () => {
    const { roadmapModel } = await liteModelFor(fixtures.complex)
    const plain = render(<LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={noop} onToggleGraph={noop} />)
    const plainTags = Array.from(plain.container.querySelectorAll('*')).map((el) => el.tagName)
    const plainText = plain.container.textContent
    plain.unmount()
    const { container } = render(
      <LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={noop} onToggleGraph={noop} editable onEditRow={noop} />,
    )
    expect(Array.from(container.querySelectorAll('*')).map((el) => el.tagName)).toEqual(plainTags)
    expect(container.textContent).toBe(plainText)
  })

  it('gives rows no roles, tab stops or labels when editable is false, even with a handler', async () => {
    const { roadmapModel } = await liteModelFor(fixtures.complex)
    const onEditRow = vi.fn()
    const { container } = render(
      <LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={noop} onToggleGraph={noop} editable={false} onEditRow={onEditRow} />,
    )
    const label = container.querySelector('.source-name-text') as HTMLElement
    expect(label.hasAttribute('role')).toBe(false)
    expect(label.hasAttribute('tabindex')).toBe(false)
    expect(label.hasAttribute('aria-label')).toBe(false)
    fireEvent.click(label)
    fireEvent.click(container.querySelector('.gantt-bar') as Element)
    expect(onEditRow).not.toHaveBeenCalled()
  })
})

describe('LiteTimelineGrid marker press (D-06)', () => {
  it('passes the deliverable name, the marker key and its short label to onMarkerPointerDown, for editors only', async () => {
    const { roadmapModel } = await liteModelFor(fixtures.complex)
    const onMarkerPointerDown = vi.fn()
    const { container } = render(
      <LiteTimelineGrid
        model={roadmapModel.timeline}
        onToggleGroup={noop}
        onToggleGraph={noop}
        editable
        onMarkerPointerDown={onMarkerPointerDown}
      />,
    )
    const row = Array.from(container.querySelectorAll('.data-source-row')).find((r) => r.querySelector('.milestone-marker'))!
    const rowName = (row.querySelector('.source-name-text')!.textContent ?? '').trim()
    const modelRow = roadmapModel.timeline.sections.flatMap((s: any) => s.rows).find((r: any) => r.name === rowName)
    const marker = row.querySelector('.milestone-marker') as HTMLElement
    firePointer(marker, 'pointerdown', { clientX: 10, clientY: 10 })
    expect(onMarkerPointerDown).toHaveBeenCalledTimes(1)
    expect(onMarkerPointerDown.mock.calls[0][1]).toEqual({
      name: rowName,
      key: modelRow.markers[0].key,
      short: modelRow.markers[0].short,
    })
  })

  it('attaches nothing to markers when editable is false, even with a handler', async () => {
    const { roadmapModel } = await liteModelFor(fixtures.complex)
    const onMarkerPointerDown = vi.fn()
    const { container } = render(
      <LiteTimelineGrid
        model={roadmapModel.timeline}
        onToggleGroup={noop}
        onToggleGraph={noop}
        editable={false}
        onMarkerPointerDown={onMarkerPointerDown}
      />,
    )
    firePointer(container.querySelector('.milestone-marker') as Element, 'pointerdown', { clientX: 10, clientY: 10 })
    expect(onMarkerPointerDown).not.toHaveBeenCalled()
  })
})

// The app has no Node type declarations, so the fs module is reached through a dynamic import of a variable (as in
// pageIsolation.test.tsx). A ?raw import of a stylesheet is empty under Vitest's CSS handling.
const FS_MODULE = 'node:fs'
const tokensRoot = decodeURIComponent(import.meta.url.replace(/^file:\/\//, '')).replace(/app\/src\/components\/lite\/[^/]*$/, 'tokens/')

describe('LiteTimelineGrid marker accessibility and interaction CSS (D-06)', () => {
  let componentsCss = ''
  beforeAll(async () => {
    const fs = await import(/* @vite-ignore */ FS_MODULE)
    componentsCss = fs.readFileSync(tokensRoot + 'components.css', 'utf8') as string
    expect(componentsCss.length).toBeGreaterThan(0)
  })

  it('names each marker for editors, without a tab stop; with editable false markers have no name and no handler', async () => {
    const { roadmapModel } = await liteModelFor(fixtures.complex)
    const editable = render(
      <LiteTimelineGrid
        model={roadmapModel.timeline}
        onToggleGroup={noop}
        onToggleGraph={noop}
        editable
        onMarkerPointerDown={noop}
      />,
    )
    const rows = roadmapModel.timeline.sections.flatMap((s: any) => s.rows).filter((r: any) => r.markers.length > 0)
    const row = rows[0]
    const rowEl = Array.from(editable.container.querySelectorAll('.data-source-row')).find(
      (el) => (el.querySelector('.source-name-text')!.textContent ?? '').trim() === row.name,
    ) as Element
    const markers = Array.from(rowEl.querySelectorAll('.milestone-marker'))
    expect(markers).toHaveLength(row.markers.length)
    markers.forEach((el, i) => {
      const m = row.markers[i]
      expect(el.getAttribute('aria-label')).toBe(
        `${row.name}, ${m.title}, ${m.dateText}. Drag to move, or open the deliverable to edit.`,
      )
      expect(el.hasAttribute('tabindex')).toBe(false)
    })
    editable.unmount()

    const plain = render(
      <LiteTimelineGrid model={roadmapModel.timeline} onToggleGroup={noop} onToggleGraph={noop} editable={false} onMarkerPointerDown={noop} />,
    )
    for (const el of Array.from(plain.container.querySelectorAll('.milestone-marker'))) {
      expect(el.hasAttribute('aria-label')).toBe(false)
      expect(el.hasAttribute('role')).toBe(false)
      expect(el.hasAttribute('tabindex')).toBe(false)
    }
  })

  const rulesOf = (css: string) =>
    Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g)).map((m) => ({ selector: m[1].trim(), body: m[2] }))

  it('gives markers grab, grabbing, touch-action none and a 2px accent outline only under data-editable and while dragging', () => {
    const rules = rulesOf(componentsCss.replace(/\/\*[\s\S]*?\*\//g, ''))
    const grab = rules.find((r) => r.selector === '.lite-area[data-editable="true"] .milestone-marker')
    expect(grab?.body).toMatch(/cursor:\s*grab\b/)
    expect(grab?.body).toMatch(/touch-action:\s*none/)
    const dragging = rules.find((r) => r.selector === '.lite-area[data-editable="true"] .milestone-marker.is-dragging')
    expect(dragging?.body).toMatch(/cursor:\s*grabbing/)
    expect(dragging?.body).toMatch(/outline:\s*2px solid var\(--color-accent\)/)
    expect(dragging?.body).toMatch(/z-index:/)
    // Nothing that styles .is-dragging or the marker's interaction is reachable outside the editable scope.
    const loose = rules.filter((r) => /is-dragging|\.drag-tooltip/.test(r.selector) && !r.selector.startsWith('.lite-area[data-editable="true"]'))
    expect(loose.filter((r) => /is-dragging/.test(r.selector))).toEqual([])
  })
})
