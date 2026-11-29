// The shared destructive confirm shell (UI-SPEC "Confirm dialog"): interface only until the tests below pass.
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

export default function ConfirmDialog(_props: ConfirmDialogProps) {
  return null
}
