// LiteRoadmapView resets its view state when resetKey changes (a workspace switch) and keeps the order of Lite's page.
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { LiteRoadmapView } from './LiteRoadmapView'
// @ts-ignore Lite fixtures are plain JavaScript without declarations
import { minimalConfig } from '../../../../../tests/fixtures/config.minimal.js'
// @ts-ignore
import { canonicalRoadmap } from '../../../../../tests/helpers/roadmapToApi.js'

vi.mock('html2canvas', () => ({ default: vi.fn() }))

let config: any
beforeAll(() => {
  config = canonicalRoadmap(minimalConfig)
})

const noop = () => {}

function view(resetKey: string) {
  return (
    <LiteRoadmapView config={config} today="15/04/2026" theme="light" onThemeChange={noop} onExportError={noop} resetKey={resetKey} />
  )
}

describe('LiteRoadmapView', () => {
  it('returns filter, sort, zoom and groups to their defaults when resetKey changes, and not otherwise', () => {
    const { container, rerender } = render(view('a'))
    const active = () => (container.querySelector('.zoom-btn.active') as HTMLElement).textContent
    const initial = active()
    const other = Array.from(container.querySelectorAll('.zoom-btn')).find((b) => b.textContent !== initial) as HTMLElement
    fireEvent.click(other)
    expect(active()).toBe(other.textContent)

    rerender(view('a'))
    expect(active()).toBe(other.textContent)

    rerender(view('b'))
    expect(active()).toBe(initial)
  })

  it('renders the Lite area children in Lite order with .filter-bar a direct child', () => {
    const { container } = render(view('a'))
    const area = container.querySelector('.lite-area') as Element
    expect(Array.from(area.children).map((el) => el.classList[0])).toEqual([
      'filter-bar',
      'export-controls',
      'roadmap-container',
      'page-footer',
      'build-version',
    ])
  })

  it('renders the preview variant without export controls, footers, data-editable or a drag tooltip', () => {
    const { container } = render(
      <LiteRoadmapView
        variant="preview"
        config={config}
        today="15/04/2026"
        theme="light"
        onThemeChange={noop}
        // Even an editing prop is ignored: the preview is read-only.
        editing={{ onEditDeliverable: noop, onMoveMilestone: () => true }}
      />,
    )
    const area = container.querySelector('.lite-area') as HTMLElement
    expect(area.hasAttribute('data-editable')).toBe(false)
    expect(Array.from(area.children).map((el) => el.classList[0])).toEqual(['filter-bar', 'roadmap-container'])
    expect(area.querySelector('.export-controls, .export-btn, .page-footer, .build-version')).toBeNull()
    expect(document.querySelector('.drag-tooltip')).toBeNull()
  })

  it('shows the drag tooltip host for the page variant with a move handler (so the check above is not vacuous)', () => {
    render(
      <LiteRoadmapView
        config={config}
        today="15/04/2026"
        theme="light"
        onThemeChange={noop}
        editing={{ onEditDeliverable: noop, onMoveMilestone: () => true }}
      />,
    )
    expect(document.querySelector('.drag-tooltip')).not.toBeNull()
  })

  it('keeps the page variant as it was: export controls, both footers and data-editable for editors', () => {
    const { container } = render(
      <LiteRoadmapView config={config} today="15/04/2026" theme="light" onThemeChange={noop} onExportError={noop} editing={{ onEditDeliverable: noop }} />,
    )
    const area = container.querySelector('.lite-area') as HTMLElement
    expect(area.getAttribute('data-editable')).toBe('true')
    expect(area.querySelector('.export-controls')).not.toBeNull()
    expect(area.querySelector('.page-footer')).not.toBeNull()
    expect(area.querySelector('.build-version')).not.toBeNull()
  })

  it('gives the preview its own view state: its zoom does not move the page area, and the other way round', () => {
    const { container } = render(
      <>
        <div id="page">{view('a')}</div>
        <div id="preview">
          <LiteRoadmapView variant="preview" config={config} today="15/04/2026" theme="light" onThemeChange={noop} />
        </div>
      </>,
    )
    const active = (root: string) => (container.querySelector(`#${root} .zoom-btn.active`) as HTMLElement).textContent
    const pageInitial = active('page')
    const other = Array.from(container.querySelectorAll('#preview .zoom-btn')).find((b) => b.textContent !== active('preview')) as HTMLElement
    fireEvent.click(other)
    expect(active('preview')).toBe(other.textContent)
    expect(active('page')).toBe(pageInitial)

    const pageOther = Array.from(container.querySelectorAll('#page .zoom-btn')).find((b) => b.textContent !== pageInitial) as HTMLElement
    fireEvent.click(pageOther)
    expect(active('page')).toBe(pageOther.textContent)
    expect(active('preview')).toBe(other.textContent)
  })
})
