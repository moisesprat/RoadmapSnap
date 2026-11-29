// The deliverable side panel (D-01, D-03): a right-anchored native <dialog> that edits one deliverable, or adds one
// from the header. It holds a draft; Save sends exactly one change set carrying the deliverable's loaded version
// (D-10), Discard changes sends nothing. Tenant strings (the name) only ever render as React values. The remaining
// fields, the dirty-close bar and the conflict banners arrive with 03-12; this shell proves the write path.
import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, MouseEvent } from 'react'
import type { ApiProject, ApiWorkspaceWithProjects } from '../../api/client'
import { useChangeSet } from '../../hooks/useChangeSet'
import {
  dialogShell,
  fieldInput,
  fieldLabel,
  primaryButton,
  secondaryButton,
} from '../layout/chromeClasses'

export interface DeliverablePanelProps {
  open: boolean
  mode: 'edit' | 'add'
  /** The deliverable being edited (edit mode). */
  project?: ApiProject
  /** The loaded workspace payload; the groups, milestones and dependency sections read it from 03-12 on. */
  payload?: ApiWorkspaceWithProjects
  workspaceId: string
  onClose: () => void
}

export default function DeliverablePanel({ open, mode, project, workspaceId, onClose }: DeliverablePanelProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const nameId = useId()
  const isEdit = mode === 'edit'
  const [name, setName] = useState('')
  const changeSet = useChangeSet(workspaceId)
  const { reset } = changeSet
  const isPending = changeSet.isPending
  const nameEmpty = name.trim() === ''

  // Open and close the native dialog from the prop; focus the Name field once it is showing.
  useEffect(() => {
    const el = dialogRef.current
    if (!el) return
    if (open) {
      if (!el.open) el.showModal()
      nameRef.current?.focus()
    } else if (el.open) {
      el.close()
    }
  }, [open])

  // A new open starts from the loaded values (edit) or empty (add), with no earlier failure showing. Keyed on the id,
  // not the object: a background refetch hands over a new object and must not wipe the draft being typed.
  const projectId = project?.id
  const loadedName = project?.name ?? ''
  useEffect(() => {
    if (!open) return
    setName(isEdit ? loadedName : '')
    reset()
    // loadedName is read when the panel opens or switches deliverable, not on every refetch of the same one.
  }, [open, isEdit, projectId, reset])

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current && !isPending) onClose()
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (nameEmpty || isPending) return
    const trimmed = name.trim()
    if (isEdit) {
      if (!project) return
      // Nothing changed: there is nothing to save, so no change set (and no undo entry) is created.
      if (trimmed === project.name) {
        onClose()
        return
      }
      changeSet.mutate(
        {
          ops: [{ op: 'task.update', id: project.id, patch: { name: trimmed } }],
          expected: { [project.id]: project.version },
        },
        { onSuccess: onClose },
      )
      return
    }
    changeSet.mutate(
      { ops: [{ op: 'task.create', ref: 'new', name: trimmed, group: null }], expected: {} },
      { onSuccess: onClose },
    )
  }

  const title = isEdit ? 'Edit deliverable' : 'Add deliverable'
  const submitLabel = isPending ? (isEdit ? 'Saving…' : 'Adding…') : isEdit ? 'Save changes' : 'Add deliverable'
  const failure = changeSet.error instanceof Error ? changeSet.error.message : ''

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClick={handleBackdropClick}
      onClose={onClose}
      className={`deliverable-panel m-0 ml-auto h-dvh max-h-none w-full max-w-[480px] rounded-none border-l ${dialogShell}`}
    >
      <form onSubmit={handleSubmit} noValidate className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 id={titleId} className="text-18 font-600 leading-tight text-text-dark">
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close deliverable panel"
            disabled={isPending}
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-sm text-text-light hover:text-text-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
              <path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6z" />
            </svg>
          </button>
        </div>
        {failure && (
          <p role="alert" className="border-b border-border px-6 py-2 text-12 font-400 text-danger">
            {failure}
          </p>
        )}
        <div className="flex flex-1 flex-col gap-6 overflow-y-auto p-6">
          <section aria-label="Details" className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <label htmlFor={nameId} className={fieldLabel}>
                Name
              </label>
              <input
                ref={nameRef}
                id={nameId}
                type="text"
                value={name}
                placeholder="e.g. Customer Portal v2"
                onChange={(event) => setName(event.target.value)}
                className={fieldInput}
              />
            </div>
          </section>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-4">
          <button type="button" disabled={isPending} onClick={onClose} className={secondaryButton}>
            Discard changes
          </button>
          <button type="submit" disabled={isPending || nameEmpty} className={primaryButton}>
            {submitLabel}
          </button>
        </div>
      </form>
    </dialog>
  )
}
