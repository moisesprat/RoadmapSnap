// The groups manager (D-02, D-05, D-14): a centered native <dialog> opened from the header's Add group button. The header
// and the add row stay fixed while the list scrolls. Every action (add, rename, move, delete) saves at once as its own
// change set carrying the loaded group version (D-10) and raises an undo toast with the inverse the API returned; the
// dialog stays open and the roadmap behind it refetches. The dialog never writes workspace settings: renames and
// deletes go through the group ops, which keep the non-filterable list in step (T-03-28). The name checks here (empty,
// duplicate ignoring case) are a courtesy; the API stays authoritative. Tenant strings (group names) only ever render
// as React values.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent, MouseEvent, MutableRefObject } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../../api/client'
import type { ApiGroup, ApiWorkspaceWithProjects, ChangeSetBody } from '../../api/client'
import { useChangeSet } from '../../hooks/useChangeSet'
import { useUndoToast } from '../../hooks/useUndoToast'
import {
  dialogShell,
  fieldInput,
  fieldLabel,
  iconButton,
  primaryButton,
  secondaryButton,
  textButton,
  textDangerButton,
} from '../layout/chromeClasses'
import ConfirmDialog from './ConfirmDialog'

export interface GroupsDialogProps {
  open: boolean
  /** The loaded workspace payload: the groups and the deliverables that belong to them. Follows the refetches. */
  payload: ApiWorkspaceWithProjects
  workspaceId: string
  onClose: () => void
}

/** What the form does when the dialog asks to close: `viaEscape` is the platform's cancel (Escape). */
type CloseRequest = (viaEscape: boolean) => void

interface GroupsFormProps {
  payload: ApiWorkspaceWithProjects
  workspaceId: string
  titleId: string
  onClose: () => void
  focusRef: MutableRefObject<(() => void) | null>
  closeRequestRef: MutableRefObject<CloseRequest | null>
}

/** The group row's member count line. */
export function memberCountText(count: number): string {
  if (count === 0) return 'No deliverables'
  return count === 1 ? '1 deliverable' : `${count} deliverables`
}

/** The D-14 confirm body for deleting a group with `count` deliverables. */
function deleteBody(name: string, count: number): string {
  if (count === 0) return `Delete ${name}? It has no deliverables.`
  const noun = count === 1 ? '1 deliverable will' : `${count} deliverables will`
  return `Delete ${name}? ${noun} become ungrouped. You can undo this for 10 seconds.`
}

/**
 * The name to send, or the message to show: empty, or equal to another group's name ignoring case. The group being
 * renamed is left out of the comparison, so changing only the case of its own name is allowed.
 */
function checkName(raw: string, groups: ApiGroup[], selfId: string | null): { name: string; error: string | null } {
  const name = raw.trim()
  if (name === '') return { name, error: 'Enter a group name.' }
  const lower = name.toLowerCase()
  const taken = groups.some((group) => group.id !== selfId && group.name.toLowerCase() === lower)
  return { name, error: taken ? `A group named "${name}" already exists.` : null }
}

export default function GroupsDialog({ open, payload, workspaceId, onClose }: GroupsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const focusRef = useRef<(() => void) | null>(null)
  const closeRequestRef = useRef<CloseRequest | null>(null)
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

  function requestClose(viaEscape: boolean) {
    if (closeRequestRef.current) closeRequestRef.current(viaEscape)
    else onClose()
  }

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) requestClose(false)
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClick={handleBackdropClick}
      // Escape: the form decides (it keeps an inline rename first, and waits while a change is saving), so the
      // platform's own close is always cancelled.
      onCancel={(event) => {
        event.preventDefault()
        requestClose(true)
      }}
      onClose={onClose}
      className={`m-auto w-full max-w-lg overflow-hidden rounded-lg border ${dialogShell}`}
    >
      {open && (
        <GroupsForm
          payload={payload}
          workspaceId={workspaceId}
          titleId={titleId}
          onClose={onClose}
          focusRef={focusRef}
          closeRequestRef={closeRequestRef}
        />
      )}
    </dialog>
  )
}

function GroupsForm({ payload, workspaceId, titleId, onClose, focusRef, closeRequestRef }: GroupsFormProps) {
  const ids = useId()
  const addRef = useRef<HTMLInputElement>(null)
  const renameRef = useRef<HTMLInputElement>(null)
  const renameButtons = useRef<Record<string, HTMLButtonElement | null>>({})
  const queryClient = useQueryClient()
  const changeSet = useChangeSet(workspaceId)
  // The delete is its own mutation, so a failed delete reads in the confirm and never as a failed rename or move.
  const deletion = useChangeSet(workspaceId)
  const undoToast = useUndoToast()
  const [newName, setNewName] = useState('')
  const [addError, setAddError] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [renameError, setRenameError] = useState<string | null>(null)
  // The group being asked about, as it was when the confirm opened: the version and count the answer is about.
  const [confirming, setConfirming] = useState<{ id: string; name: string; version: number; count: number } | null>(null)
  // The last action's failure, shown as a banner above the list until the next action or a Refresh.
  const [failure, setFailure] = useState<Error | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  // Which change is saving, for the button that says so (Adding…, Saving…).
  const [saving, setSaving] = useState<'add' | 'rename' | 'move' | null>(null)
  // Set when a rename ends: its Rename button takes focus once the row has swapped back.
  const focusRenameButtonRef = useRef<string | null>(null)

  const busy = changeSet.isPending || deletion.isPending
  const groups = useMemo(() => [...payload.groups].sort((a, b) => a.position - b.position), [payload.groups])
  const counts = useMemo(() => {
    const byGroup = new Map<string, number>()
    for (const project of payload.projects) {
      if (project.group_id) byGroup.set(project.group_id, (byGroup.get(project.group_id) ?? 0) + 1)
    }
    return byGroup
  }, [payload.projects])

  // The add field has focus when the dialog opens, and again after an add or a delete.
  useEffect(() => {
    const focusAdd = () => addRef.current?.focus()
    focusRef.current = focusAdd
    focusAdd()
    return () => {
      focusRef.current = null
    }
  }, [focusRef])

  // The rename field takes focus with its text selected; when a rename ends its row's Rename button takes focus back.
  useEffect(() => {
    if (renamingId !== null) {
      renameRef.current?.focus()
      renameRef.current?.select()
    } else if (focusRenameButtonRef.current !== null) {
      renameButtons.current[focusRenameButtonRef.current]?.focus()
      focusRenameButtonRef.current = null
    }
  }, [renamingId])

  function endRename(focusId: string | null) {
    focusRenameButtonRef.current = focusId
    setRenamingId(null)
    setRenameError(null)
  }

  // Escape keeps an inline rename first; the close icon, the backdrop and a second Escape close. Nothing closes while
  // a change is saving, because the toast and its Undo belong to this form's mutation callbacks.
  useEffect(() => {
    closeRequestRef.current = (viaEscape) => {
      if (busy) return
      if (viaEscape && renamingId !== null) endRename(renamingId)
      else onClose()
    }
    return () => {
      closeRequestRef.current = null
    }
  })

  function fail(error: Error) {
    setFailure(error)
    // A write refused for role loses the editor UI: refetch who the user is so the page falls back to viewer.
    if (error instanceof ApiError && error.status === 403) queryClient.invalidateQueries({ queryKey: ['me'] })
  }

  /** One group change set: saves at once, then toasts with the inverse the API returned. */
  function run(kind: 'add' | 'rename' | 'move', body: ChangeSetBody, message: string, name: string, onDone?: () => void) {
    setFailure(null)
    setSaving(kind)
    changeSet.mutate(body, {
      onSettled: () => setSaving(null),
      onSuccess: (result) => {
        undoToast.show({ message, name, workspaceId, inverse: result.inverse })
        onDone?.()
      },
      onError: fail,
    })
  }

  function handleAdd(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const { name, error } = checkName(newName, groups, null)
    if (error) {
      setAddError(error)
      return
    }
    run('add', { ops: [{ op: 'group.create', ref: 'g', name }], expected: {} }, `Added group ${name}.`, name, () => {
      setNewName('')
      addRef.current?.focus()
    })
  }

  function startRename(group: ApiGroup) {
    setRenamingId(group.id)
    setRenameValue(group.name)
    setRenameError(null)
  }

  function saveRename(group: ApiGroup) {
    if (busy) return
    const { name, error } = checkName(renameValue, groups, group.id)
    if (error) {
      setRenameError(error)
      return
    }
    // The same name: nothing to save, so no change set (and no undo entry).
    if (name === group.name) {
      endRename(group.id)
      return
    }
    run(
      'rename',
      { ops: [{ op: 'group.rename', id: group.id, name }], expected: { [group.id]: group.version } },
      `Renamed group to ${name}.`,
      name,
      () => endRename(group.id),
    )
  }

  function handleRenameKey(event: KeyboardEvent<HTMLInputElement>, group: ApiGroup) {
    if (event.key === 'Enter') {
      event.preventDefault()
      saveRename(group)
    } else if (event.key === 'Escape') {
      // Keeps the name; stopping the event keeps the platform from also closing the dialog.
      event.preventDefault()
      event.stopPropagation()
      endRename(group.id)
    }
  }

  function move(group: ApiGroup, index: number, delta: -1 | 1) {
    if (busy) return
    run(
      'move',
      { ops: [{ op: 'group.move', id: group.id, toIndex: index + delta }], expected: { [group.id]: group.version } },
      `Moved group ${group.name}.`,
      group.name,
    )
  }

  function askDelete(group: ApiGroup) {
    deletion.reset()
    setFailure(null)
    setConfirming({ id: group.id, name: group.name, version: group.version, count: counts.get(group.id) ?? 0 })
  }

  function keepGroup() {
    deletion.reset()
    setConfirming(null)
  }

  // D-14: one group.delete with the loaded version. The API answers with the change set that recreates the group and
  // puts its deliverables back in it; the toast offers it as Undo.
  function confirmDelete() {
    const target = confirming
    if (!target || deletion.isPending) return
    deletion.mutate(
      { ops: [{ op: 'group.delete', id: target.id }], expected: { [target.id]: target.version } },
      {
        onSuccess: (result) => {
          undoToast.show({
            message: `Deleted group ${target.name}.`,
            name: target.name,
            workspaceId,
            inverse: result.inverse,
          })
          setConfirming(null)
          // The row that opened the confirm is gone: focus goes to the add field.
          addRef.current?.focus()
        },
        onError: (error) => {
          if (error instanceof ApiError && error.status === 403) queryClient.invalidateQueries({ queryKey: ['me'] })
          // A conflict is about the roadmap, not the confirm: close it and show the banner with Refresh.
          if (error instanceof ApiError && error.status === 409 && error.code === 'CONFLICT') {
            setConfirming(null)
            setFailure(error)
          }
        },
      },
    )
  }

  async function refresh() {
    setRefreshing(true)
    try {
      await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'projects'] })
    } finally {
      setRefreshing(false)
      setFailure(null)
    }
  }

  const isConflict = failure instanceof ApiError && failure.status === 409 && failure.code === 'CONFLICT'
  const addErrorId = `${ids}-add-error`
  const renameErrorId = `${ids}-rename-error`
  const deleteFailed = deletion.isError && !(deletion.error instanceof ApiError && deletion.error.status === 409 && deletion.error.code === 'CONFLICT')

  return (
    <div className="flex max-h-[80vh] min-w-0 flex-col">
      <div className="flex items-center justify-between border-b border-border px-6 py-4">
        <h2 id={titleId} className="text-18 font-600 leading-tight text-text-dark">
          {`Groups (${groups.length})`}
        </h2>
        <button
          type="button"
          aria-label="Close groups dialog"
          disabled={busy}
          onClick={() => closeRequestRef.current?.(false)}
          className="flex h-8 w-8 items-center justify-center rounded-sm text-text-light hover:text-text-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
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
          <button type="submit" disabled={busy} className={`shrink-0 ${primaryButton}`}>
            {saving === 'add' ? 'Adding…' : 'Add group'}
          </button>
        </div>
        {addError && (
          <p id={addErrorId} className="text-12 font-400 text-danger-text">
            {addError}
          </p>
        )}
      </form>
      {failure && (
        <div role="alert" className="flex flex-col gap-2 border-b-2 border-danger-text bg-bg-secondary px-6 py-4">
          <div className="flex items-start gap-2">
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
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-14 font-400 text-danger-text">
                {isConflict
                  ? 'Someone else changed this group. Refresh to see their version.'
                  : 'Could not update groups. Try again.'}
              </p>
              {!isConflict && failure.message && (
                <p className="break-words text-12 font-400 text-text-light">{failure.message}</p>
              )}
            </div>
          </div>
          {isConflict && (
            <div>
              <button type="button" disabled={refreshing} onClick={refresh} className={secondaryButton}>
                {refreshing ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
          )}
        </div>
      )}
      {groups.length === 0 ? (
        <p className="px-6 py-4 text-14 font-400 text-text-light">
          No groups yet. Add one above, then choose it when you edit a deliverable.
        </p>
      ) : (
        <ul className="flex min-h-0 flex-col gap-2 overflow-y-auto px-6 py-4">
          {groups.map((group, index) => {
            const renaming = renamingId === group.id
            return (
              <li key={group.id} className="flex min-w-0 items-center gap-2 rounded-sm border border-border p-2">
                {renaming ? (
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={renameRef}
                        type="text"
                        aria-label="Group name"
                        value={renameValue}
                        autoComplete="off"
                        aria-invalid={renameError ? true : undefined}
                        aria-describedby={renameError ? renameErrorId : undefined}
                        onChange={(event) => {
                          setRenameValue(event.target.value)
                          setRenameError(null)
                        }}
                        onKeyDown={(event) => handleRenameKey(event, group)}
                        className={`min-w-0 flex-1 ${fieldInput}`}
                      />
                      <button type="button" disabled={busy} onClick={() => saveRename(group)} className={primaryButton}>
                        {saving === 'rename' ? 'Saving…' : 'Save name'}
                      </button>
                      <button type="button" disabled={busy} onClick={() => endRename(group.id)} className={secondaryButton}>
                        Keep name
                      </button>
                    </div>
                    {renameError && (
                      <p id={renameErrorId} className="text-12 font-400 text-danger-text">
                        {renameError}
                      </p>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <p className="truncate text-14 font-400 text-text-dark" title={group.name}>
                        {group.name}
                      </p>
                      <p className="text-12 font-400 text-text-light">{memberCountText(counts.get(group.id) ?? 0)}</p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Move ${group.name} up`}
                      title="Move up"
                      disabled={busy || index === 0}
                      onClick={() => move(group, index, -1)}
                      className={iconButton}
                    >
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
                        <path d="M7.4 15.4 12 10.8l4.6 4.6L18 14l-6-6-6 6z" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${group.name} down`}
                      title="Move down"
                      disabled={busy || index === groups.length - 1}
                      onClick={() => move(group, index, 1)}
                      className={iconButton}
                    >
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
                        <path d="M7.4 8.6 12 13.2l4.6-4.6L18 10l-6 6-6-6z" />
                      </svg>
                    </button>
                    <button
                      ref={(el) => {
                        renameButtons.current[group.id] = el
                      }}
                      type="button"
                      aria-label={`Rename ${group.name}`}
                      disabled={busy}
                      onClick={() => startRename(group)}
                      className={textButton}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete group ${group.name}`}
                      disabled={busy}
                      onClick={() => askDelete(group)}
                      className={textDangerButton}
                    >
                      Delete
                    </button>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {/* A native modal dialog is top-layer wherever it sits in the DOM; its buttons are type=button, so it never submits. */}
      {confirming && (
        <ConfirmDialog
          title="Delete group"
          body={deleteBody(confirming.name, confirming.count)}
          safeLabel="Keep group"
          confirmLabel="Delete group"
          pendingLabel="Deleting…"
          pending={deletion.isPending}
          error={deleteFailed ? 'Could not delete the group. Try again.' : undefined}
          onConfirm={confirmDelete}
          onCancel={keepGroup}
        />
      )}
    </div>
  )
}
