// The shared destructive confirm shell (UI-SPEC "Confirm dialog"): a centered native <dialog> with a title, a one-paragraph
// body and two right-aligned buttons. The safe button has initial focus, and Escape and a backdrop click choose it, so
// nothing destructive happens by accident. The destructive button is the filled danger button. While the action is
// pending both buttons are disabled and Escape and the backdrop do nothing. Mount it to open it, unmount it to close it.
import { useEffect, useId, useRef } from 'react'
import type { MouseEvent } from 'react'
import { dangerButton, dialogShell, secondaryButton } from '../layout/chromeClasses'

export interface ConfirmDialogProps {
  title: string
  body: string
  /** The safe button: initial focus, and what Escape and a backdrop click choose. */
  safeLabel: string
  confirmLabel: string
  pendingLabel: string
  pending: boolean
  /** The failure text, shown as an alert while the dialog stays open. */
  error?: string
  onConfirm: () => void
  onCancel: () => void
}

export default function ConfirmDialog({
  title,
  body,
  safeLabel,
  confirmLabel,
  pendingLabel,
  pending,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const safeRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()

  useEffect(() => {
    const el = dialogRef.current
    if (el && !el.open) el.showModal()
    safeRef.current?.focus()
  }, [])

  function cancel() {
    if (!pending) onCancel()
  }

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) cancel()
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClick={handleBackdropClick}
      // Escape: the platform's own close is always cancelled; the safe action is chosen instead. React bubbles the
      // event through the component tree, so without stopPropagation Escape would also reach the side panel this
      // dialog is rendered inside and start its own close.
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }}
      onClose={(event) => event.stopPropagation()}
      className={`w-full max-w-sm rounded-lg border ${dialogShell}`}
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id={titleId} className="text-18 font-600 leading-tight text-text-dark">
          {title}
        </h2>
        <p className="break-words text-14 font-400 text-text-dark">{body}</p>
        {error && (
          <p role="alert" className="text-14 font-400 text-danger-text">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button ref={safeRef} type="button" disabled={pending} onClick={cancel} className={secondaryButton}>
            {safeLabel}
          </button>
          <button type="button" disabled={pending} onClick={onConfirm} className={dangerButton}>
            {pending ? pendingLabel : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  )
}
