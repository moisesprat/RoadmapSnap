// The undo toast (D-12): one toast at a time, in a popover="manual" host appended to document.body, so it sits in the
// top layer above the native dialogs and never inside .lite-area. Surfaces reach it through useUndoToast(); a new toast
// replaces the previous one, so only the last change can be undone. The toast never takes focus.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FocusEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { UndoToastContext, hasInverse, useToastUndo } from '../../hooks/useUndoToast'
import type { ErrorToastInput, ErrorToastState, ToastState, UndoToastApi, UndoToastInput, UndoToastState } from '../../hooks/useUndoToast'
import { secondaryButton } from '../layout/chromeClasses'

/** How long a confirmation stays, and how long Change undone. stays. */
const TOAST_MS = 10_000
const UNDONE_MS = 4_000

const FOCUS_RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

// Bottom-left, 24px from the edges; below 640px full width with 16px margins. The popover UA styles (inset, margin,
// border, padding, fit-content size) are reset here, and the fixed position with z-index 200 is the fallback for a
// browser without the Popover API.
const HOST_CLASS =
  'saas-toast-host fixed left-4 right-4 top-auto bottom-4 z-[200] m-0 h-auto w-auto overflow-visible border-0 bg-transparent p-0 sm:bottom-6 sm:left-6 sm:right-auto'

// The popover attribute is not in React 18's types; spread so it renders as a plain attribute.
const POPOVER_ATTRS = { popover: 'manual' }

function showHost(host: HTMLElement | null) {
  if (!host || typeof host.showPopover !== 'function') return
  try {
    host.showPopover()
  } catch {
    // Already showing, or not connected yet: nothing to do.
  }
}

function hideHost(host: HTMLElement | null) {
  if (!host || typeof host.hidePopover !== 'function') return
  try {
    host.hidePopover()
  } catch {
    // Not showing: nothing to do.
  }
}

export function UndoToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null)
  const nextId = useRef(0)

  const show = useCallback((input: UndoToastInput) => {
    setToast({
      kind: 'undo',
      id: ++nextId.current,
      message: input.message,
      name: input.name,
      workspaceId: input.workspaceId,
      inverse: hasInverse(input.inverse) ? input.inverse : null,
    })
  }, [])
  const showError = useCallback((input: ErrorToastInput) => {
    setToast({ kind: 'error', id: ++nextId.current, message: input.message, onRefresh: input.onRefresh })
  }, [])
  const dismiss = useCallback((id: number) => {
    setToast((current) => (current && current.id === id ? null : current))
  }, [])

  const api = useMemo<UndoToastApi>(() => ({ show, showError }), [show, showError])

  return (
    <UndoToastContext.Provider value={api}>
      {children}
      {createPortal(<ToastHost toast={toast} dismiss={dismiss} />, document.body)}
    </UndoToastContext.Provider>
  )
}

function ToastHost({ toast, dismiss }: { toast: ToastState | null; dismiss: (id: number) => void }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const toastId = toast?.id ?? null

  // A new toast is shown in the top layer; no toast hides the host again.
  useEffect(() => {
    if (toastId === null) hideHost(hostRef.current)
    else showHost(hostRef.current)
  }, [toastId])

  // A native dialog opened after the toast sits above it in the top layer. Showing the host again moves it back on top,
  // so the toast (and its Undo) stays visible over the panel, the groups dialog and the confirm dialog.
  useEffect(() => {
    if (toastId === null) return
    const observer = new MutationObserver((records) => {
      const opened = records.some(
        (record) => record.target instanceof HTMLDialogElement && record.target.hasAttribute('open'),
      )
      if (!opened) return
      hideHost(hostRef.current)
      showHost(hostRef.current)
    })
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] })
    return () => observer.disconnect()
  }, [toastId])

  return (
    <div ref={hostRef} {...POPOVER_ATTRS} className={HOST_CLASS}>
      {toast?.kind === 'undo' && <UndoToastView key={toast.id} toast={toast} dismiss={dismiss} />}
      {toast?.kind === 'error' && <ErrorToastView key={toast.id} toast={toast} dismiss={dismiss} />}
    </div>
  )
}

interface ToastShellProps {
  role: 'status' | 'alert'
  text: string
  /** The danger icon of an error toast. */
  danger?: boolean
  action?: ReactNode
  onDismiss: () => void
  /** Pointer and focus tracking that pauses the lifetime timer. */
  pauseHandlers?: PauseHandlers
}

function ToastShell({ role, text, danger, action, onDismiss, pauseHandlers }: ToastShellProps) {
  return (
    <div
      role={role}
      aria-live={role === 'status' ? 'polite' : undefined}
      {...pauseHandlers}
      className="saas-toast flex max-w-[420px] items-start gap-4 rounded-lg border border-border bg-bg-white p-4 text-text-dark shadow-xl"
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        {danger && (
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="mt-1 shrink-0 text-danger-text"
          >
            <path d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0zm-9 3.75h.008v.008H12v-.008z" />
          </svg>
        )}
        <p title={text} className="line-clamp-3 min-w-0 text-14 font-400 text-text-dark">
          {text}
        </p>
      </div>
      {action}
      <button
        type="button"
        aria-label="Dismiss message"
        onClick={onDismiss}
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-sm text-text-light hover:text-text-dark ${FOCUS_RING}`}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
          <path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6z" />
        </svg>
      </button>
    </div>
  )
}

interface PauseHandlers {
  onPointerEnter: () => void
  onPointerLeave: () => void
  onFocus: () => void
  onBlur: (event: FocusEvent<HTMLElement>) => void
}

/** Whether the pointer is over the toast or focus is inside it. */
function usePause() {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const handlers = useMemo<PauseHandlers>(
    () => ({
      onPointerEnter: () => setHovered(true),
      onPointerLeave: () => setHovered(false),
      onFocus: () => setFocused(true),
      // Focus moving between the toast's own buttons is still focus inside.
      onBlur: (event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false)
      },
    }),
    [],
  )
  return { paused: hovered || focused, handlers }
}

/** Whether keyboard focus is in an element the user types into. */
function inTextField(element: Element | null): boolean {
  return element !== null && element.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== null
}

function UndoToastView({ toast, dismiss }: { toast: UndoToastState; dismiss: (id: number) => void }) {
  const { phase, canUndo, undo } = useToastUndo(toast)
  const { paused, handlers } = usePause()
  const { id } = toast

  // 10 seconds from the toast (4 for Change undone.), stopped while the pointer or focus is on it or an undo is in
  // flight. Leaving starts the full time again because the effect restarts with a new timer.
  useEffect(() => {
    if (paused || phase === 'undoing') return
    const timer = setTimeout(() => dismiss(id), phase === 'undone' ? UNDONE_MS : TOAST_MS)
    return () => clearTimeout(timer)
  }, [paused, phase, dismiss, id])

  // Ctrl+Z / Cmd+Z presses Undo unless the user is typing: the keyboard path to a control that sits after the Lite area.
  useEffect(() => {
    if (!canUndo) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return
      if (event.key.toLowerCase() !== 'z') return
      if (inTextField(document.activeElement)) return
      event.preventDefault()
      undo()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [canUndo, undo])

  const text = phase === 'undone' ? 'Change undone.' : toast.message
  const action =
    phase === 'undone' || toast.inverse === null ? undefined : (
      <button type="button" disabled={!canUndo} onClick={undo} className={`${secondaryButton} shrink-0`}>
        {phase === 'undoing' ? 'Undoing…' : 'Undo'}
      </button>
    )
  return <ToastShell role="status" text={text} action={action} onDismiss={() => dismiss(id)} pauseHandlers={handlers} />
}

/** An error toast has no timer: it stays until it is dismissed. */
function ErrorToastView({ toast, dismiss }: { toast: ErrorToastState; dismiss: (id: number) => void }) {
  const { onRefresh } = toast
  const action = onRefresh ? (
    <button type="button" onClick={onRefresh} className={`${secondaryButton} shrink-0`}>
      Refresh
    </button>
  ) : undefined
  return <ToastShell role="alert" danger text={toast.message} action={action} onDismiss={() => dismiss(toast.id)} />
}
