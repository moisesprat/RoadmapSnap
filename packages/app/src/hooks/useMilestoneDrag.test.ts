// Milestone drag (D-06): the date a dragged marker saves is the date the timeline draws at the pointer, one commit per
// release, and a press under 3px opens the panel instead. jsdom has no layout, so the track is the rectMock's
// (x 260, 740px wide) and pointer events are MouseEvents carrying the pointer event names.
import { createElement, useRef } from 'react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { generateMonths, liteToIso, positionToDate } from '@roadmapsnap/core'
import { dateAtPointer, useMilestoneDrag } from './useMilestoneDrag'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { MarkerTarget, MilestoneChange } from './useMilestoneDrag'
import DragTooltip from '../components/edit/DragTooltip'
import type { DragTooltipHandle } from '../components/edit/DragTooltip'
import { firePointer } from '../test/pointer'
import { installRectMock } from '../test/rectMock'

const MONTHS = generateMonths('01/2026', '12/2026')
const TRACK = { left: 260, width: 740 }
const MARKER_LEFT_PCT = 40
const MARKER_X = TRACK.left + (MARKER_LEFT_PCT / 100) * TRACK.width

beforeAll(() => {
  installRectMock()
})

const isoAt = (pct: number) => liteToIso(positionToDate(pct, MONTHS))

describe('dateAtPointer', () => {
  it('maps 0, 50 and 100 percent of the track to the days core positionToDate gives for the same percents', () => {
    for (const pct of [0, 50, 100]) {
      const clientX = TRACK.left + (pct / 100) * TRACK.width
      expect(dateAtPointer({ clientX, trackRect: TRACK, months: MONTHS })).toBe(isoAt(pct))
    }
  })

  it('clamps a pointer beyond either end of the track to the first and last visible day', () => {
    expect(dateAtPointer({ clientX: TRACK.left - 500, trackRect: TRACK, months: MONTHS })).toBe('2026-01-01')
    expect(dateAtPointer({ clientX: TRACK.left + TRACK.width + 500, trackRect: TRACK, months: MONTHS })).toBe('2026-12-31')
  })

  it('is null for a zero-width track', () => {
    expect(dateAtPointer({ clientX: 300, trackRect: { left: 260, width: 0 }, months: MONTHS })).toBeNull()
  })
})

interface HarnessProps {
  onCommit: (change: MilestoneChange) => boolean | void
  onClickOpen: (target: MarkerTarget) => void
  /** The short of the milestone the date would be earlier than, when it is. */
  previousFor?: (target: MarkerTarget, iso: string) => string | null
}

// A row with two markers and the tooltip, built without JSX so the file keeps the .ts name. The wrapper is .lite-area
// so a test can tell the tooltip is not inside it.
function Harness({ onCommit, onClickOpen, previousFor }: HarnessProps) {
  const tooltipRef = useRef<DragTooltipHandle>(null)
  const drag = useMilestoneDrag({ months: MONTHS, onCommit, onClickOpen, tooltipRef, previousFor })
  const marker = (testId: string, left: string, key: string, short: string) =>
    createElement('div', {
      className: 'milestone-marker',
      'data-testid': testId,
      style: { left },
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => drag.onPointerDown(event, { name: 'Alpha', key, short }),
    })
  return createElement(
    'div',
    { className: 'lite-area' },
    createElement(
      'div',
      { className: 'data-source-row' },
      createElement(
        'div',
        { className: 'timeline-track' },
        marker('marker', `${MARKER_LEFT_PCT}%`, 'A1', 'A1'),
        marker('other', '70%', 'B1', 'LONGSHORT123'),
      ),
    ),
    createElement(DragTooltip, { ref: tooltipRef }),
  )
}

function setup(extra: Partial<HarnessProps> = {}) {
  const onCommit = (extra.onCommit as ReturnType<typeof vi.fn> | undefined) ?? vi.fn()
  const onClickOpen = vi.fn()
  const utils = render(createElement(Harness, { onCommit, onClickOpen, ...extra }))
  const marker = utils.getByTestId('marker')
  return { ...utils, marker, onCommit, onClickOpen }
}

describe('useMilestoneDrag', () => {
  it('commits one { name, key, date } on release, with the day the timeline draws at the release position', () => {
    const { marker, onCommit, onClickOpen } = setup()
    firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 120 })
    firePointer(document, 'pointermove', { clientX: MARKER_X + 20, clientY: 120 })
    firePointer(document, 'pointermove', { clientX: MARKER_X + 40, clientY: 400 })
    firePointer(document, 'pointerup', { clientX: MARKER_X + 40, clientY: 400 })
    const releasePct = ((MARKER_X + 40 - TRACK.left) / TRACK.width) * 100
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith({ name: 'Alpha', key: 'A1', date: isoAt(releasePct) })
    expect(onClickOpen).not.toHaveBeenCalled()
  })

  it('calls onClickOpen with the marker, and commits nothing, for a press that moves 2px', () => {
    const { marker, onCommit, onClickOpen } = setup()
    firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 120 })
    firePointer(document, 'pointermove', { clientX: MARKER_X + 2, clientY: 120 })
    firePointer(document, 'pointerup', { clientX: MARKER_X + 2, clientY: 120 })
    expect(onClickOpen).toHaveBeenCalledTimes(1)
    expect(onClickOpen).toHaveBeenCalledWith({ name: 'Alpha', key: 'A1', short: 'A1' })
    expect(onCommit).not.toHaveBeenCalled()
    expect(marker.style.left).toBe(`${MARKER_LEFT_PCT}%`)
  })

  it('keeps the marker under the pointer where it was grabbed instead of jumping to the pointer', () => {
    const { marker, onCommit } = setup()
    // Grabbed 10px right of the marker's anchor: moving 0px more than the threshold keeps the same anchor offset.
    firePointer(marker, 'pointerdown', { clientX: MARKER_X + 10, clientY: 120 })
    firePointer(document, 'pointermove', { clientX: MARKER_X + 10 + 40, clientY: 120 })
    firePointer(document, 'pointerup', { clientX: MARKER_X + 10 + 40, clientY: 120 })
    const anchorPct = ((MARKER_X + 40 - TRACK.left) / TRACK.width) * 100
    expect(onCommit).toHaveBeenCalledWith({ name: 'Alpha', key: 'A1', date: isoAt(anchorPct) })
  })

  it('moves the grabbed marker to the snapped day while dragging, and leaves the other marker alone', () => {
    const { marker, getByTestId } = setup()
    firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 120 })
    firePointer(document, 'pointermove', { clientX: MARKER_X + 80, clientY: 120 })
    expect(marker.style.left).not.toBe(`${MARKER_LEFT_PCT}%`)
    expect(getByTestId('other').style.left).toBe('70%')
    firePointer(document, 'pointerup', { clientX: MARKER_X + 80, clientY: 120 })
  })

  it('returns the marker to its place when onCommit says nothing was started', () => {
    const onCommit = vi.fn((_change: MilestoneChange) => false)
    const { getByTestId } = render(createElement(Harness, { onCommit, onClickOpen: vi.fn() }))
    const marker = getByTestId('marker')
    firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 120 })
    firePointer(document, 'pointermove', { clientX: MARKER_X + 60, clientY: 120 })
    firePointer(document, 'pointerup', { clientX: MARKER_X + 60, clientY: 120 })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(marker.style.left).toBe(`${MARKER_LEFT_PCT}%`)
  })

  it('ignores a press with a secondary button', () => {
    const { marker, onCommit, onClickOpen } = setup()
    firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 120, button: 2 })
    firePointer(document, 'pointermove', { clientX: MARKER_X + 60, clientY: 120 })
    firePointer(document, 'pointerup', { clientX: MARKER_X + 60, clientY: 120 })
    expect(onCommit).not.toHaveBeenCalled()
    expect(onClickOpen).not.toHaveBeenCalled()
  })
})

const tooltip = () => document.body.querySelector('.drag-tooltip') as HTMLElement | null
const visibleTooltip = () => {
  const el = tooltip()
  return el && !el.hidden ? el : null
}

describe('useMilestoneDrag tooltip (D-06, D-07)', () => {
  it('shows {short} · {date} in a portal on document.body, outside .lite-area and hidden from assistive tech', () => {
    const { marker } = setup()
    firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 300 })
    expect(visibleTooltip()).toBeNull()
    firePointer(document, 'pointermove', { clientX: MARKER_X + 40, clientY: 300 })
    const el = visibleTooltip()
    expect(el).not.toBeNull()
    expect(el!.parentElement).toBe(document.body)
    expect(el!.closest('.lite-area')).toBeNull()
    expect(el!.getAttribute('aria-hidden')).toBe('true')
    const releasePct = ((MARKER_X + 40 - TRACK.left) / TRACK.width) * 100
    const [, month, day] = isoAt(releasePct)!.split('-')
    const monthName = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(month) - 1]
    expect(el!.textContent).toBe(`A1 · ${Number(day)} ${monthName}`)
    firePointer(document, 'pointerup', { clientX: MARKER_X + 40, clientY: 300 })
    expect(visibleTooltip()).toBeNull()
  })

  it('sits 8px above the pointer, flips below near the top edge, and follows the pointer horizontally', () => {
    const { marker } = setup()
    firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 300 })
    firePointer(document, 'pointermove', { clientX: MARKER_X + 30, clientY: 300 })
    expect(visibleTooltip()!.style.top).toBe('292px')
    expect(visibleTooltip()!.style.left).toBe(`${MARKER_X + 30}px`)
    firePointer(document, 'pointermove', { clientX: MARKER_X + 50, clientY: 3 })
    expect(parseFloat(visibleTooltip()!.style.top)).toBeGreaterThan(3)
    firePointer(document, 'pointerup', { clientX: MARKER_X + 50, clientY: 3 })
  })

  it('keeps a long short key on one line, at most 240px wide, with an ellipsis', () => {
    const { getByTestId } = setup()
    firePointer(getByTestId('other'), 'pointerdown', { clientX: TRACK.left + 0.7 * TRACK.width, clientY: 300 })
    firePointer(document, 'pointermove', { clientX: TRACK.left + 0.7 * TRACK.width + 30, clientY: 300 })
    const line = visibleTooltip()!.firstElementChild as HTMLElement
    expect(line.textContent?.startsWith('LONGSHORT123 · ')).toBe(true)
    expect(line.style.whiteSpace).toBe('nowrap')
    expect(line.style.textOverflow).toBe('ellipsis')
    expect(visibleTooltip()!.style.maxWidth).toBe('240px')
    firePointer(document, 'pointerup', { clientX: TRACK.left + 0.7 * TRACK.width + 30, clientY: 300 })
  })

  it('adds "Earlier than {previous}. This is allowed." when the date is earlier than the previous milestone, and still commits', () => {
    const previousFor = vi.fn((_target: MarkerTarget, _iso: string) => 'GO')
    const { marker, onCommit } = setup({ previousFor })
    firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 300 })
    firePointer(document, 'pointermove', { clientX: MARKER_X - 60, clientY: 300 })
    expect(visibleTooltip()!.textContent).toContain('Earlier than GO. This is allowed.')
    expect(previousFor).toHaveBeenCalledWith({ name: 'Alpha', key: 'A1', short: 'A1' }, expect.stringMatching(/^2026-\d\d-\d\d$/))
    firePointer(document, 'pointerup', { clientX: MARKER_X - 60, clientY: 300 })
    expect(onCommit).toHaveBeenCalledTimes(1)
  })

  it('shows no second line when the date is not earlier than the previous milestone', () => {
    const { marker } = setup({ previousFor: () => null })
    firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 300 })
    firePointer(document, 'pointermove', { clientX: MARKER_X + 60, clientY: 300 })
    expect(visibleTooltip()!.textContent).not.toContain('Earlier than')
    firePointer(document, 'pointerup', { clientX: MARKER_X + 60, clientY: 300 })
  })
})

describe('useMilestoneDrag cancel, clamp and isolation (D-06, D-07)', () => {
  it('restores the marker, hides the tooltip and commits nothing when Escape is pressed during a drag', () => {
    const { marker, onCommit, onClickOpen } = setup()
    firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 300 })
    firePointer(document, 'pointermove', { clientX: MARKER_X + 80, clientY: 300 })
    expect(marker.style.left).not.toBe(`${MARKER_LEFT_PCT}%`)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(marker.style.left).toBe(`${MARKER_LEFT_PCT}%`)
    expect(visibleTooltip()).toBeNull()
    expect(marker.classList.contains('is-dragging')).toBe(false)
    firePointer(document, 'pointermove', { clientX: MARKER_X + 120, clientY: 300 })
    firePointer(document, 'pointerup', { clientX: MARKER_X + 120, clientY: 300 })
    expect(marker.style.left).toBe(`${MARKER_LEFT_PCT}%`)
    expect(onCommit).not.toHaveBeenCalled()
    expect(onClickOpen).not.toHaveBeenCalled()
  })

  it('marks only the dragged marker with is-dragging and turns text selection off for the body, until release', () => {
    const { marker, getByTestId } = setup()
    firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 300 })
    expect(marker.classList.contains('is-dragging')).toBe(false)
    firePointer(document, 'pointermove', { clientX: MARKER_X + 40, clientY: 300 })
    expect(marker.classList.contains('is-dragging')).toBe(true)
    expect(getByTestId('other').classList.contains('is-dragging')).toBe(false)
    expect(document.body.style.userSelect).toBe('none')
    firePointer(document, 'pointerup', { clientX: MARKER_X + 40, clientY: 300 })
    expect(marker.classList.contains('is-dragging')).toBe(false)
    expect(document.body.style.userSelect).toBe('')
  })

  it('clamps a pointer beyond the track to the first or last visible day, never to a neighboring marker', () => {
    const onCommit = vi.fn((_change: MilestoneChange) => false)
    const { marker } = setup({ onCommit })
    // The other marker sits at 70%; dragging past it must not stop there.
    firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 300 })
    firePointer(document, 'pointermove', { clientX: TRACK.left + TRACK.width + 400, clientY: 300 })
    firePointer(document, 'pointerup', { clientX: TRACK.left + TRACK.width + 400, clientY: 300 })
    expect(onCommit).toHaveBeenLastCalledWith({ name: 'Alpha', key: 'A1', date: '2026-12-31' })
    firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 300 })
    firePointer(document, 'pointermove', { clientX: TRACK.left - 400, clientY: 300 })
    firePointer(document, 'pointerup', { clientX: TRACK.left - 400, clientY: 300 })
    expect(onCommit).toHaveBeenLastCalledWith({ name: 'Alpha', key: 'A1', date: '2026-01-01' })
  })

  it('ignores vertical movement: the same x on any row height gives the same day', () => {
    const onCommit = vi.fn((_change: MilestoneChange) => false)
    const { marker } = setup({ onCommit })
    const dates: string[] = []
    for (const y of [20, 300, 900]) {
      firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 300 })
      firePointer(document, 'pointermove', { clientX: MARKER_X + 50, clientY: y })
      firePointer(document, 'pointerup', { clientX: MARKER_X + 50, clientY: y })
      dates.push(onCommit.mock.calls[onCommit.mock.calls.length - 1][0].date)
    }
    expect(new Set(dates).size).toBe(1)
  })

  it('moves only the grabbed marker element', () => {
    const { marker, getByTestId } = setup()
    const other = getByTestId('other')
    const before = other.getAttribute('style')
    firePointer(marker, 'pointerdown', { clientX: MARKER_X, clientY: 300 })
    firePointer(document, 'pointermove', { clientX: MARKER_X + 90, clientY: 300 })
    expect(other.getAttribute('style')).toBe(before)
    firePointer(document, 'pointerup', { clientX: MARKER_X + 90, clientY: 300 })
    expect(other.getAttribute('style')).toBe(before)
  })
})
