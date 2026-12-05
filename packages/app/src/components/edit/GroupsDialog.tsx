// The groups manager (D-02, D-05, D-14): a centered native <dialog> opened from the header's Add group button. The header
// and the add row stay fixed while the list scrolls. Every action saves at once as its own change set carrying the loaded
// group version (D-10) and raises an undo toast with the inverse the API returned; the dialog stays open and the
// roadmap behind it refetches. The dialog never writes workspace settings: renames and deletes go through the group
// ops, which keep the non-filterable list in step (T-03-28). Tenant strings (group names) only ever render as React values.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent, MouseEvent, MutableRefObject } from 'react'
import type { ApiWorkspaceWithProjects } from '../../api/client'
import { useChangeSet } from '../../hooks/useChangeSet'
import { useUndoToast } from '../../hooks/useUndoToast'
import { dialogShell, fieldInput, fieldLabel, primaryButton } from '../layout/chromeClasses'

export interface GroupsDialogProps {
  open: boolean
  /** The loaded workspace payload: the groups and the deliverables that belong to them. Follows the refetches. */
  payload: ApiWorkspaceWithProjects
  workspaceId: string
  onClose: () => void
}

interface GroupsFormProps {
  payload: ApiWorkspaceWithProjects
  workspaceId: string
  titleId: string
  onClose: () => void
  focusRef: MutableRefObject<(() => void) | null>
}

/** The group row's member count line. */
export function memberCountText(count: number): string {
  if (count === 0) return 'No deliverables'
  return count === 1 ? '1 deliverable' : `${count} deliverables`
}

export default function GroupsDialog({ open, payload, workspaceId, onClose }: GroupsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const focusRef = useRef<(() => void) | null>(null)
  const titleId = useId()

  // Open and close the native dialog from the prop. The form mounts in the same commit, so its focus callback is
  // registered by the time this runs; focus moves only once the dialog is showing.
  useEffect(() => {
    const el = dialogRef.current
    if (!el) return
    if (open) {
      if (!el.open) el.showModal()
      focusRef.current?.()
    } else if (el.open) {
      el.close()
    }
  }, [open])

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) onClose()
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClick={handleBackdropClick}
      // Escape closes through the page's state, so the platform's own close is always cancelled.
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClose={onClose}
      className={`m-auto w-full max-w-lg overflow-hidden rounded-lg border ${dialogShell}`}
    >
      {open && (
        <GroupsForm payload={payload} workspaceId={workspaceId} titleId={titleId} onClose={onClose} focusRef={focusRef} />
      )}
    </dialog>
  )
}

function GroupsForm({ payload, workspaceId, titleId, onClose, focusRef }: GroupsFormProps) {
  const ids = useId()
  const addRef = useRef<HTMLInputElement>(null)
  const changeSet = useChangeSet(workspaceId)
  const undoToast = useUndoToast()
  const [newName, setNewName] = useState('')
  const [addError, setAddError] = useState<string | null>(null)

  const groups = useMemo(() => [...payload.groups].sort((a, b) => a.position - b.position), [payload.groups])
  const counts = useMemo(() => {
    const byGroup = new Map<string, number>()
    for (const project of payload.projects) {
      if (project.group_id) byGroup.set(project.group_id, (byGroup.get(project.group_id) ?? 0) + 1)
    }
    return byGroup
  }, [payload.projects])

  // The add field has focus when the dialog opens, and again after an add.
  useEffect(() => {
    const focusAdd = () => addRef.current?.focus()
    focusRef.current = focusAdd
    focusAdd()
    return () => {
      focusRef.current = null
    }
  }, [focusRef])

  function handleAdd(event: FormEvent) {
    event.preventDefault()
    if (changeSet.isPending) return
    const name = newName.trim()
    if (name === '') {
      setAddError('Enter a group name.')
      return
    }
    changeSet.mutate(
      { ops: [{ op: 'group.create', ref: 'g', name }], expected: {} },
      {
        onSuccess: (result) => {
          undoToast.show({ message: `Added group ${name}.`, name, workspaceId, inverse: result.inverse })
          setNewName('')
          addRef.current?.focus()
        },
      },
    )
  }

  const addErrorId = `${ids}-add-error`

  return (
    <div className="flex max-h-[80vh] min-w-0 flex-col">
      <div className="flex items-center justify-between border-b border-border px-6 py-4">
        <h2 id={titleId} className="text-18 font-600 leading-tight text-text-dark">
          {`Groups (${groups.length})`}
        </h2>
        <button
          type="button"
          aria-label="Close groups dialog"
          onClick={onClose}
          className="flex h-8 w-8 items-center justify-center rounded-sm text-text-light hover:text-text-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
            <path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6z" />
          </svg>
        </button>
      </div>
      <form onSubmit={handleAdd} noValidate className="flex flex-col gap-1 border-b border-border px-6 py-4">
        <label htmlFor={`${ids}-new`} className={fieldLabel}>
          New group name
        </label>
        <div className="flex items-center gap-2">
          <input
            ref={addRef}
            id={`${ids}-new`}
            type="text"
            value={newName}
            placeholder="e.g. Platform"
            autoComplete="off"
            aria-invalid={addError ? true : undefined}
            aria-describedby={addError ? addErrorId : undefined}
            onChange={(event) => {
              setNewName(event.target.value)
              setAddError(null)
            }}
            className={fieldInput}
          />
          <button type="submit" disabled={changeSet.isPending} className={`shrink-0 ${primaryButton}`}>
            {changeSet.isPending ? 'Adding…' : 'Add group'}
          </button>
        </div>
        {addError && (
          <p id={addErrorId} className="text-12 font-400 text-danger-text">
            {addError}
          </p>
        )}
      </form>
      {groups.length === 0 ? (
        <p className="px-6 py-4 text-14 font-400 text-text-light">
          No groups yet. Add one above, then choose it when you edit a deliverable.
        </p>
      ) : (
        <ul className="flex min-h-0 flex-col gap-2 overflow-y-auto px-6 py-4">
          {groups.map((group) => (
            <li key={group.id} className="flex min-w-0 items-center gap-2 rounded-sm border border-border p-2">
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="truncate text-14 font-400 text-text-dark" title={group.name}>
                  {group.name}
                </p>
                <p className="text-12 font-400 text-text-light">{memberCountText(counts.get(group.id) ?? 0)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
