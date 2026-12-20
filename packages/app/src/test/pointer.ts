// Pointer events for jsdom, which has no PointerEvent: a MouseEvent carrying the pointer event's name reaches React's
// onPointerDown and any native pointer listener with clientX, clientY and button intact. Each dispatch runs inside act so
// React flushes what the handler set.
import { act } from '@testing-library/react'

export type PointerEventName = 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel'

export function firePointer(
  target: Element | Document,
  type: PointerEventName,
  init: { clientX?: number; clientY?: number; button?: number } = {},
): void {
  act(() => {
    target.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: init.clientX ?? 0,
        clientY: init.clientY ?? 0,
        button: init.button ?? 0,
      }),
    )
  })
}
