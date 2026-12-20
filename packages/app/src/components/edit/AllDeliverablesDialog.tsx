// The All deliverables dialog (UI-SPEC partial state): a centered native <dialog> opened from the header by editors. It
// lists every deliverable of the workspace, whatever the Lite filters or show_in_timeline say, so a row the timeline does
// not draw can still be reached. A name search narrows the list (case-insensitive substring); Edit closes the dialog and
// asks the page to open the side panel on that deliverable. Read only: it sends nothing. Tenant strings (names) only
// ever render as React values.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { MouseEvent, MutableRefObject } from 'react'
import type { ApiWorkspaceWithProjects } from '../../api/client'
import { dialogShell, fieldInput, textButton } from '../layout/chromeClasses'

export interface AllDeliverablesDialogProps {
  open: boolean
  /** The loaded workspace payload: every deliverable and the groups they belong to. */
  payload: ApiWorkspaceWithProjects
  /** Opens the side panel on this deliverable. The dialog has already asked to close. */
  onEdit: (id: string) => void
  onClose: () => void
}

interface ListProps {
  payload: ApiWorkspaceWithProjects
  titleId: string
  onEdit: (id: string) => void
  onClose: () => void
  focusRef: MutableRefObject<(() => void) | null>
}

export default function AllDeliverablesDialog({ open, payload, onEdit, onClose }: AllDeliverablesDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const focusRef = useRef<(() => void) | null>(null)
  const titleId = useId()

  // Open and close the native dialog from the prop. The list mounts in the same commit, so its focus callback is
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
      {open && <DeliverableList payload={payload} titleId={titleId} onEdit={onEdit} onClose={onClose} focusRef={focusRef} />}
    </dialog>
  )
}

// The list mounts per open, so every open starts with an empty search.
function DeliverableList({ payload, titleId, onEdit, onClose, focusRef }: ListProps) {
  const ids = useId()
  const searchRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')

  useEffect(() => {
    const focusSearch = () => searchRef.current?.focus()
    focusRef.current = focusSearch
    focusSearch()
    return () => {
      focusRef.current = null
    }
  }, [focusRef])

  const groupNames = useMemo(() => new Map(payload.groups.map((group) => [group.id, group.name])), [payload.groups])
  const needle = query.trim().toLowerCase()
  const matches = useMemo(
    () => (needle === '' ? payload.projects : payload.projects.filter((p) => p.name.toLowerCase().includes(needle))),
    [payload.projects, needle],
  )

  function edit(id: string) {
    onClose()
    onEdit(id)
  }

  return (
    <div className="flex max-h-[80vh] min-w-0 flex-col">
      <div className="flex items-center justify-between border-b border-border px-6 py-4">
        <h2 id={titleId} className="text-18 font-600 leading-tight text-text-dark">
          {`All deliverables (${payload.projects.length})`}
        </h2>
        <button
          type="button"
          aria-label="Close all deliverables dialog"
          onClick={onClose}
          className="flex h-8 w-8 items-center justify-center rounded-sm text-text-light hover:text-text-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
            <path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6z" />
          </svg>
        </button>
      </div>
      <div className="flex flex-col gap-1 border-b border-border px-6 py-4">
        <label htmlFor={`${ids}-search`} className="text-12 font-600 text-text-dark">
          Search deliverables
        </label>
        <input
          ref={searchRef}
          id={`${ids}-search`}
          type="text"
          value={query}
          placeholder="Type a name"
          autoComplete="off"
          onChange={(event) => setQuery(event.target.value)}
          className={fieldInput}
        />
      </div>
      {payload.projects.length === 0 ? (
        <p className="px-6 py-4 text-14 font-400 text-text-light">This workspace has no deliverables yet.</p>
      ) : matches.length === 0 ? (
        <p className="break-words px-6 py-4 text-14 font-400 text-text-light">{`No deliverables match "${query.trim()}".`}</p>
      ) : (
        <ul className="flex min-h-0 flex-col gap-2 overflow-y-auto px-6 py-4">
          {matches.map((project) => (
            <li key={project.id} className="flex min-w-0 items-center gap-2 rounded-sm border border-border p-2">
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="truncate text-14 font-400 text-text-dark" title={project.name}>
                  {project.name}
                </p>
                <div className="flex min-w-0 flex-wrap gap-x-2 text-12 font-400 text-text-light">
                  <span className="truncate">{(project.group_id && groupNames.get(project.group_id)) || 'No group'}</span>
                  {!project.show_in_timeline && <span>Hidden from timeline</span>}
                </div>
              </div>
              <button type="button" aria-label={`Edit ${project.name}`} onClick={() => edit(project.id)} className={textButton}>
                Edit
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
