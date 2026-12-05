// Milestone drag (D-06): the date a dragged marker saves is the date the timeline draws at the pointer, one commit per
// release, and a press under 3px opens the panel instead. jsdom has no layout, so the track is the rectMock's
// (x 260, 740px wide) and pointer events are MouseEvents carrying the pointer event names.
import { createElement } from 'react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { generateMonths, liteToIso, positionToDate } from '@roadmapsnap/core'
import { dateAtPointer, useMilestoneDrag } from './useMilestoneDrag'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { MarkerTarget, MilestoneChange } from './useMilestoneDrag'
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
}

// A row with two markers, built without JSX so the file keeps the .ts name.
function Harness({ onCommit, onClickOpen }: HarnessProps) {
  const drag = useMilestoneDrag({ months: MONTHS, onCommit, onClickOpen })
  const marker = (testId: string, left: string, key: string) =>
    createElement('div', {
      className: 'milestone-marker',
      'data-testid': testId,
      style: { left },
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => drag.onPointerDown(event, { name: 'Alpha', key, short: key }),
    })
  return createElement(
    'div',
    { className: 'data-source-row' },
    createElement('div', { className: 'timeline-track' }, marker('marker', `${MARKER_LEFT_PCT}%`, 'A1'), marker('other', '70%', 'B1')),
  )
}

function setup() {
  const onCommit = vi.fn()
  const onClickOpen = vi.fn()
  const utils = render(createElement(Harness, { onCommit, onClickOpen }))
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
    const onCommit = vi.fn(() => false)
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
