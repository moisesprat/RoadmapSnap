// The drag tooltip (D-06, D-07): stub, filled in by the GREEN commit of 03-17 task 2.
import { forwardRef } from 'react'

export interface DragTooltipContent {
  /** `{short} · {date}`. */
  primary: string
  /** The out-of-order line, when the date is earlier than the previous dated milestone. */
  note?: string
}

export interface DragTooltipHandle {
  show: (content: DragTooltipContent) => void
  move: (x: number, y: number) => void
  hide: () => void
}

const DragTooltip = forwardRef<DragTooltipHandle>(function DragTooltip() {
  return null
})

export default DragTooltip
