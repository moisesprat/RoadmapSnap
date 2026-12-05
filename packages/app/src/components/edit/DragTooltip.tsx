// The drag tooltip (D-06, D-07): `{short} · {date}` while an editor drags a milestone marker, plus a neutral second line
// when the date is earlier than the previous dated milestone. It is a portal on document.body (never inside .lite-area),
// aria-hidden because the toast after release announces the change, and driven imperatively by useMilestoneDrag through
// the handle: text and position change on every pointer move without a React render (T-03-29). It never takes the
// pointer, so it cannot block the drop.
import { forwardRef, useImperativeHandle, useRef } from 'react'
import { createPortal } from 'react-dom'

export interface DragTooltipContent {
  /** `{short} · {date}`. */
  primary: string
  /** The out-of-order line, when the date is earlier than the previous dated milestone. */
  note?: string
}

export interface DragTooltipHandle {
  show: (content: DragTooltipContent) => void
  /** Follows the pointer (viewport coordinates). */
  move: (x: number, y: number) => void
  hide: () => void
}

/** The tooltip sits this far above the pointer. */
const GAP_ABOVE = 8
/** Below the pointer it also clears the marker's own height. */
const GAP_BELOW = 24
const VIEWPORT_MARGIN = 4

const DragTooltip = forwardRef<DragTooltipHandle>(function DragTooltip(_props, ref) {
  const rootRef = useRef<HTMLDivElement>(null)
  const primaryRef = useRef<HTMLDivElement>(null)
  const noteRef = useRef<HTMLDivElement>(null)
  const noteTextRef = useRef<HTMLSpanElement>(null)

  useImperativeHandle(
    ref,
    () => ({
      show({ primary, note }) {
        const root = rootRef.current
        if (!root) return
        if (primaryRef.current) primaryRef.current.textContent = primary
        if (noteTextRef.current) noteTextRef.current.textContent = note ?? ''
        if (noteRef.current) noteRef.current.hidden = !note
        root.hidden = false
      },
      move(x, y) {
        const root = rootRef.current
        if (!root || root.hidden) return
        const width = root.offsetWidth
        const height = root.offsetHeight
        // Centered on the pointer, kept inside the viewport.
        const left = Math.max(VIEWPORT_MARGIN, Math.min(x - width / 2, window.innerWidth - width - VIEWPORT_MARGIN))
        // Above the pointer; below it when above would leave the viewport.
        const above = y - GAP_ABOVE - height
        root.style.left = `${left}px`
        root.style.top = `${above < VIEWPORT_MARGIN ? y + GAP_BELOW : above}px`
      },
      hide() {
        if (rootRef.current) rootRef.current.hidden = true
      },
    }),
    [],
  )

  return createPortal(
    <div
      ref={rootRef}
      hidden
      aria-hidden="true"
      className="drag-tooltip pointer-events-none fixed z-[300] rounded-sm border border-border bg-bg-white px-2 py-1 text-12 font-600 text-text-dark shadow-xl"
      style={{ left: 0, top: 0, maxWidth: 240 }}
    >
      <div ref={primaryRef} style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} />
      <div ref={noteRef} hidden>
        <div className="mt-1 flex items-start gap-1 font-400 text-text-light">
          <svg
            className="mt-px shrink-0"
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <span ref={noteTextRef} />
        </div>
      </div>
    </div>,
    document.body,
  )
})

export default DragTooltip
