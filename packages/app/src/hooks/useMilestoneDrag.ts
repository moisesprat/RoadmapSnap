// Milestone drag (D-06): an editor presses a .milestone-marker and moves it along its row's .timeline-track. The date
// is the one the timeline draws at the pointer (core positionToDate, snapped to whole days and clamped to the visible
// range), and release hands exactly one { name, key, date } to the caller, who sends one milestone.set change set.
// A press that moves less than DRAG_THRESHOLD_PX is a click instead and asks the caller to open the panel on that
// milestone.
//
// The gesture is a state machine on document listeners and the marker element itself: the marker is moved by setting
// its style.left, so a pointer move never re-renders the Lite area (T-03-29). React sees one change, on release.
import { useCallback, useEffect, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { calculatePosition, formatDateDisplay, getMilestones, isIsoDate, liteToIso, positionToDate } from '@roadmapsnap/core'
import type { Month, WorkflowItem } from '@roadmapsnap/core'
import type { DragTooltipHandle } from '../components/edit/DragTooltip'

/** Movement under this many pixels is a click, not a drag. */
export const DRAG_THRESHOLD_PX = 3

export interface MarkerTarget {
  /** The deliverable's name (unique within a workspace, D-16). */
  name: string
  /** The workflow milestone key the marker stands for. */
  key: string
  /** The marker's short label, for the drag tooltip. */
  short?: string
}

export interface MilestoneChange {
  name: string
  key: string
  /** ISO YYYY-MM-DD. */
  date: string
}

export interface MilestoneDragOptions {
  /** The visible timeline months (the model's), which define what a horizontal position means. */
  months: Month[]
  /**
   * Called once on release after a drag. Return false when nothing was started (no change, a save already running):
   * the marker then returns to where it was. `revert` puts it back later, for a save that fails; a save that works needs
   * no call, because the refreshed roadmap re-renders the marker where the new date is.
   */
  onCommit: (change: MilestoneChange, handle: { revert: () => void }) => boolean | void
  /** Called on a press that did not become a drag. */
  onClickOpen: (target: MarkerTarget) => void
  /** The tooltip shown while dragging (a DragTooltip's handle). Without one the drag has no tooltip. */
  tooltipRef?: RefObject<DragTooltipHandle | null>
  /**
   * The short of the previous dated milestone when `iso` is earlier than its date (D-07), else null. Only advises the
   * tooltip: it never stops a drop.
   */
  previousFor?: (target: MarkerTarget, iso: string) => string | null
}

/**
 * D-07, the rule core applyOps warns with: the date is earlier than the nearest earlier workflow milestone that has a
 * date. Returns that milestone's short, or null when the date is not earlier or no earlier milestone is dated.
 * `milestones` maps workflow keys to ISO dates.
 */
export function earlierThanPrevious({
  workflow,
  milestones,
  key,
  iso,
}: {
  workflow: WorkflowItem[]
  milestones: Record<string, string | null | undefined>
  key: string
  iso: string
}): string | null {
  const defs = getMilestones(workflow)
  for (let i = defs.findIndex((m) => m.key === key) - 1; i >= 0; i--) {
    const previous = milestones[defs[i].key]
    if (typeof previous !== 'string' || !isIsoDate(previous)) continue
    return iso < previous ? defs[i].short : null
  }
  return null
}

interface TrackRect {
  left: number
  width: number
}

/** The DD/MM/YYYY day the timeline draws at a horizontal pointer position over the track, or null without a track. */
function liteAtPointer(clientX: number, trackRect: TrackRect, months: Month[]): string | null {
  if (!(trackRect.width > 0)) return null
  const pct = ((clientX - trackRect.left) / trackRect.width) * 100
  return positionToDate(pct, months)
}

/**
 * The ISO date at a pointer position: the position as a percent of the track's rectangle, through core positionToDate
 * (whole days, clamped to the visible range), as ISO. Null for a zero-width track or an empty timeline.
 */
export function dateAtPointer({
  clientX,
  trackRect,
  months,
}: {
  clientX: number
  trackRect: TrackRect
  months: Month[]
}): string | null {
  return liteToIso(liteAtPointer(clientX, trackRect, months))
}

/** Returns onPointerDown for a marker: `onPointerDown(event, { name, key })`. */
export function useMilestoneDrag(options: MilestoneDragOptions) {
  const latest = useRef(options)
  latest.current = options
  // Tears down the gesture in progress, if any (listeners, pointer capture). Also run on unmount.
  const abortRef = useRef<(() => void) | null>(null)
  useEffect(() => () => abortRef.current?.(), [])

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>, target: MarkerTarget) => {
    if (event.button !== 0) return
    const marker = event.currentTarget
    const track = marker.closest('.timeline-track')
    if (!track) return
    abortRef.current?.()

    const startX = event.clientX
    const startY = event.clientY
    const originalLeft = marker.style.left
    // Where the marker was grabbed: the date follows the marker's anchor, not the raw pointer, so pressing a marker off
    // its center does not make it jump.
    const startRect = track.getBoundingClientRect()
    const anchorX = startRect.left + (parseFloat(originalLeft) / 100) * startRect.width
    const grabOffset = Number.isFinite(anchorX) ? startX - anchorX : 0
    const pointerId = typeof event.pointerId === 'number' ? event.pointerId : null
    if (pointerId !== null && typeof marker.setPointerCapture === 'function') {
      try {
        marker.setPointerCapture(pointerId)
      } catch {
        // The pointer is already gone; the document listeners still end the gesture.
      }
    }

    const tooltip = latest.current.tooltipRef?.current ?? null
    const previousBodySelect = document.body.style.userSelect
    let dragging = false
    let current: { lite: string; iso: string } | null = null

    function place(lite: string) {
      const position = calculatePosition(lite, latest.current.months)
      if (position !== null) marker.style.left = `${position}%`
    }

    function onMove(move: MouseEvent) {
      if (!dragging) {
        if (Math.hypot(move.clientX - startX, move.clientY - startY) < DRAG_THRESHOLD_PX) return
        dragging = true
        marker.classList.add('is-dragging')
        document.body.style.userSelect = 'none'
      }
      const lite = liteAtPointer(move.clientX - grabOffset, track!.getBoundingClientRect(), latest.current.months)
      const iso = liteToIso(lite)
      if (lite === null || iso === null) return
      if (!current || current.lite !== lite) {
        current = { lite, iso }
        place(lite)
        if (tooltip) {
          const previous = latest.current.previousFor?.(target, iso) ?? null
          tooltip.show({
            primary: `${target.short ?? target.key} · ${formatDateDisplay(lite)}`,
            note: previous ? `Earlier than ${previous}. This is allowed.` : undefined,
          })
        }
      }
      tooltip?.move(move.clientX, move.clientY)
    }

    function onKey(key: KeyboardEvent) {
      if (key.key !== 'Escape') return
      key.preventDefault()
      onCancel()
    }

    function end() {
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
      document.removeEventListener('pointercancel', onCancel)
      document.removeEventListener('keydown', onKey)
      marker.classList.remove('is-dragging')
      document.body.style.userSelect = previousBodySelect
      tooltip?.hide()
      if (pointerId !== null && typeof marker.releasePointerCapture === 'function') {
        try {
          marker.releasePointerCapture(pointerId)
        } catch {
          // Capture was already released with the pointer.
        }
      }
      abortRef.current = null
    }

    function onUp() {
      end()
      if (!dragging) {
        latest.current.onClickOpen(target)
        return
      }
      if (!current) {
        marker.style.left = originalLeft
        return
      }
      place(current.lite)
      const accepted = latest.current.onCommit(
        { name: target.name, key: target.key, date: current.iso },
        { revert: () => (marker.style.left = originalLeft) },
      )
      if (accepted === false) marker.style.left = originalLeft
    }

    function onCancel() {
      end()
      marker.style.left = originalLeft
    }

    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerup', onUp)
    document.addEventListener('pointercancel', onCancel)
    document.addEventListener('keydown', onKey)
    abortRef.current = () => {
      end()
      marker.style.left = originalLeft
    }
  }, [])

  return { onPointerDown }
}
