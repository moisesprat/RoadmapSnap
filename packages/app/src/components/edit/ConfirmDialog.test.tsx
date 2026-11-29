// The shared destructive confirm dialog (UI-SPEC "Confirm dialog"): the safe button has initial focus, Escape and the
// backdrop choose it, the destructive button is a filled danger button, and pending disables both.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import ConfirmDialog from './ConfirmDialog'
import type { ConfirmDialogProps } from './ConfirmDialog'
import { dangerButton, secondaryButton } from '../layout/chromeClasses'
// The source as text, for the banned-utility check below (Vite's ?raw import; the app has no node types).
import dialogSource from './ConfirmDialog.tsx?raw'

afterEach(cleanup)

function renderDialog(overrides: Partial<ConfirmDialogProps> = {}) {
  const props: ConfirmDialogProps = {
    title: 'Delete deliverable',
    body: 'Delete Customer Portal? Its milestones are removed too. You can undo this for 10 seconds.',
    safeLabel: 'Keep deliverable',
    confirmLabel: 'Delete deliverable',
    pendingLabel: 'Deleting…',
    pending: false,
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  }
  const view = render(<ConfirmDialog {...props} />)
  const dialog = view.container.querySelector('dialog') as HTMLDialogElement
  return { ...view, props, dialog }
}

describe('ConfirmDialog', () => {
  it('opens as a modal dialog named by its title, with the body in one paragraph', () => {
    const { dialog, props } = renderDialog()
    expect(dialog).toHaveAttribute('open')
    expect(screen.getByRole('dialog', { name: 'Delete deliverable' })).toBe(dialog)
    expect(screen.getByRole('heading', { name: 'Delete deliverable' })).toBeInTheDocument()
    expect(screen.getByText(props.body).tagName).toBe('P')
  })

  it('gives the safe button initial focus', () => {
    renderDialog()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Keep deliverable' }))
  })

  it('renders the safe button as a secondary button and the destructive button as a filled danger button, right-aligned', () => {
    renderDialog()
    const safe = screen.getByRole('button', { name: 'Keep deliverable' })
    const danger = screen.getByRole('button', { name: 'Delete deliverable' })
    for (const cls of secondaryButton.split(' ')) expect(safe.classList.contains(cls)).toBe(true)
    for (const cls of dangerButton.split(' ')) expect(danger.classList.contains(cls)).toBe(true)
    expect(danger.className).toContain('bg-danger')
    expect(safe.parentElement?.className).toContain('justify-end')
    // The safe button comes first, the destructive one last.
    expect(safe.compareDocumentPosition(danger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('Escape chooses the safe action and cancels the platform close', () => {
    const { dialog, props } = renderDialog()
    const cancel = new Event('cancel', { cancelable: true })
    fireEvent(dialog, cancel)
    expect(cancel.defaultPrevented).toBe(true)
    expect(props.onCancel).toHaveBeenCalledTimes(1)
    expect(props.onConfirm).not.toHaveBeenCalled()
  })

  it('a backdrop click chooses the safe action, a click inside does not', () => {
    const { dialog, props } = renderDialog()
    fireEvent.click(screen.getByText(props.body))
    expect(props.onCancel).not.toHaveBeenCalled()
    fireEvent.click(dialog)
    expect(props.onCancel).toHaveBeenCalledTimes(1)
  })

  it('the safe button cancels and the destructive button confirms', () => {
    const { props } = renderDialog()
    fireEvent.click(screen.getByRole('button', { name: 'Keep deliverable' }))
    expect(props.onCancel).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Delete deliverable' }))
    expect(props.onConfirm).toHaveBeenCalledTimes(1)
  })

  it('reads the pending label and disables both buttons while pending, and Escape and the backdrop do nothing', () => {
    const { dialog, props } = renderDialog({ pending: true })
    expect(screen.getByRole('button', { name: 'Deleting…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Keep deliverable' })).toBeDisabled()
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    fireEvent.click(dialog)
    expect(props.onCancel).not.toHaveBeenCalled()
  })

  it('shows the failure as an alert in the danger-text color and stays open', () => {
    const { dialog } = renderDialog({ error: 'Could not delete the deliverable. Try again.' })
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Could not delete the deliverable. Try again.')
    expect(alert.className).toContain('text-danger-text')
    expect(dialog).toHaveAttribute('open')
  })

  it('shows no alert without an error', () => {
    renderDialog()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('is a max-w-sm centered surface that uses only the UI-SPEC type and spacing scale', () => {
    const { dialog } = renderDialog()
    expect(dialog.className).toContain('max-w-sm')
    expect(dialog.className).toContain('bg-bg-white')
    const banned = /\btext-(xs|sm|base|lg)\b|\bfont-(medium|bold|normal|semibold)\b|\bpx-(3|5)\b|\bpy-(1\.5|3)\b|\bgap-(5|sm|lg)\b/
    expect(dialogSource.match(banned)).toBeNull()
  })
})
