// The deliverable side panel (D-01, D-03): a right-anchored native <dialog> that edits one deliverable, or adds one
// from the header. It holds a draft; Save sends exactly one change set carrying the deliverable's loaded version
// (D-10), Discard changes sends nothing. Every validation message comes from the core applyOps dry run, the same code
// the API runs. Tenant strings (names) only ever render as React values.
//
// The dialog element stays mounted so it can animate; its content (PanelForm) mounts per open, so each open starts from
// the values loaded at that moment and a background refetch can never change the version a Save sends.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent, MouseEvent, MutableRefObject } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  entityNouns,
  getFirstMilestoneKey,
  getLastMilestoneKey,
  getMilestones,
  payloadToModel,
} from '@roadmapsnap/core'
import { ApiError } from '../../api/client'
import type { ApiProject, ApiWorkspaceWithProjects } from '../../api/client'
import { useApi } from '../../hooks/useApi'
import { useChangeSet } from '../../hooks/useChangeSet'
import { useUndoToast } from '../../hooks/useUndoToast'
import {
  ADD_DELIVERABLE_ID,
  dialogShell,
  fieldInput,
  fieldLabel,
  fieldTextarea,
  primaryButton,
  secondaryButton,
  textButton,
  textDangerButton,
} from '../layout/chromeClasses'
import ConfirmDialog from './ConfirmDialog'
import DependencyPicker from './DependencyPicker'
import {
  buildChangeSet,
  dryRun,
  effectivePayload,
  groupErrors,
  isDirty,
  loadDraft,
  orderWarnings,
} from './deliverableDraft'
import type { Draft, Snapshot } from './deliverableDraft'

/** Whether a 404's error list is about this deliverable (or says nothing, as a bare "not found" does). */
function namesDeliverable(details: unknown, id: string | undefined): boolean {
  if (!Array.isArray(details) || details.length === 0) return true
  return details.some((item) => typeof item === 'object' && item !== null && (item as { id?: unknown }).id === id)
}

export interface DeliverablePanelProps {
  open: boolean
  mode: 'edit' | 'add'
  /** The deliverable being edited (edit mode). */
  project?: ApiProject
  /** The loaded workspace payload: groups, workflow milestones and the other deliverables' names. */
  payload?: ApiWorkspaceWithProjects
  workspaceId: string
  /** A milestone key to focus instead of Name (opened from a marker press). */
  focusKey?: string
  onClose: () => void
}

interface PanelFormProps {
  mode: 'edit' | 'add'
  project: ApiProject | undefined
  payload: ApiWorkspaceWithProjects | undefined
  workspaceId: string
  focusKey: string | undefined
  titleId: string
  onClose: () => void
  closeRequestRef: MutableRefObject<(() => void) | null>
  focusRef: MutableRefObject<(() => void) | null>
  focusAddAfterCloseRef: MutableRefObject<boolean>
}

export default function DeliverablePanel({
  open,
  mode,
  project,
  payload,
  workspaceId,
  focusKey,
  onClose,
}: DeliverablePanelProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeRequestRef = useRef<(() => void) | null>(null)
  const focusRef = useRef<(() => void) | null>(null)
  // Set by a delete: the row that opened the panel is gone, so once the dialog has closed (and the platform has given
  // focus back to nothing) focus goes to the header's Add deliverable button.
  const focusAddAfterCloseRef = useRef(false)
  const titleId = useId()

  // Open and close the native dialog from the prop. The form mounts in the same commit, so its focus callback is
  // registered by the time this runs; focus moves only once the dialog is showing.
  useEffect(() => {
    const el = dialogRef.current
    if (!el) return
    if (open) {
      if (!el.open) el.showModal()
      focusRef.current?.()
    } else {
      if (el.open) el.close()
      if (focusAddAfterCloseRef.current) {
        focusAddAfterCloseRef.current = false
        document.getElementById(ADD_DELIVERABLE_ID)?.focus()
      }
    }
  }, [open])

  function requestClose() {
    if (closeRequestRef.current) closeRequestRef.current()
    else onClose()
  }

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) requestClose()
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClick={handleBackdropClick}
      // Escape: the panel decides (a dirty draft asks first), so the platform's own close is always cancelled.
      onCancel={(event) => {
        event.preventDefault()
        requestClose()
      }}
      onClose={onClose}
      className={`deliverable-panel m-0 ml-auto h-dvh max-h-none w-full max-w-[480px] rounded-none border-l ${dialogShell}`}
    >
      {open && (
        <PanelForm
          key={`${mode}:${project?.id ?? ''}`}
          mode={mode}
          project={project}
          payload={payload}
          workspaceId={workspaceId}
          focusKey={focusKey}
          titleId={titleId}
          onClose={onClose}
          closeRequestRef={closeRequestRef}
          focusRef={focusRef}
          focusAddAfterCloseRef={focusAddAfterCloseRef}
        />
      )}
    </dialog>
  )
}

function PanelForm({
  mode,
  project,
  payload,
  workspaceId,
  focusKey,
  titleId,
  onClose,
  closeRequestRef,
  focusRef,
  focusAddAfterCloseRef,
}: PanelFormProps) {
  const isEdit = mode === 'edit'
  const ids = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const tagsRef = useRef<HTMLTextAreaElement>(null)
  const linkRef = useRef<HTMLInputElement>(null)
  const keepEditingRef = useRef<HTMLButtonElement>(null)
  const dateRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const api = useApi()
  const queryClient = useQueryClient()
  const changeSet = useChangeSet(workspaceId)
  const undoToast = useUndoToast()
  // The delete is its own mutation, so a failed delete never reads as a failed save (and the other way round).
  const deletion = useChangeSet(workspaceId)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const isPending = changeSet.isPending
  const [refreshing, setRefreshing] = useState(false)
  const [refreshFailed, setRefreshFailed] = useState(false)
  // Set when a refresh finds the deliverable gone from the server.
  const [gone, setGone] = useState(false)

  // What the panel was opened on. It changes only when the panel is opened again, so the version a Save sends is the
  // one that was loaded (D-10) however many background refetches happen in between.
  const [snapshot, setSnapshot] = useState<Snapshot>({ project, payload })
  const model = useMemo(() => payloadToModel(effectivePayload(snapshot)), [snapshot])
  const milestones = useMemo(() => getMilestones(model.workspace.workflow), [model])
  const [draft, setDraft] = useState<Draft>(() => loadDraft(snapshot))
  const nouns = entityNouns(snapshot.payload?.workspace)
  // The deliverables that depend on this one (read only): each edge's blocker end is this deliverable's milestone, its
  // blocked end the other deliverable's. Core names the default ends, so the keys shown are the ones the arrows use.
  const blocks = useMemo(() => {
    const self = snapshot.project?.id
    if (!self) return []
    const first = getFirstMilestoneKey(model.workspace.workflow)
    const last = getLastMilestoneKey(model.workspace.workflow)
    return model.dependencies
      .filter((edge) => edge.dependsOnId === self && model.projects.has(edge.taskId))
      .map((edge) => ({
        key: `${edge.taskId}:${edge.fromMilestone ?? ''}:${edge.toMilestone ?? ''}`,
        from: edge.fromMilestone ?? last,
        to: edge.toMilestone ?? first,
        name: model.projects.get(edge.taskId)?.name ?? '',
      }))
  }, [model, snapshot.project?.id])
  const groups = useMemo(() => [...model.groups.values()].sort((a, b) => a.position - b.position), [model])
  // The deliverables a blocker can be chosen from: every other one of the workspace as it was loaded.
  const candidates = useMemo(
    () =>
      (snapshot.payload?.projects ?? [])
        .filter((p) => p.id !== snapshot.project?.id)
        .map((p) => ({ id: p.id, name: p.name })),
    [snapshot],
  )
  // The name's message waits for the first blur or a submit (D-16); every other message shows as soon as it exists.
  const [nameTouched, setNameTouched] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [confirmingClose, setConfirmingClose] = useState(false)

  const built = useMemo(() => buildChangeSet(mode, draft, snapshot), [mode, draft, snapshot])
  const errors = useMemo(() => dryRun(snapshot, built), [snapshot, built])
  const fieldErrors = useMemo(() => groupErrors(errors, built), [errors, built])
  const warnings = useMemo(() => orderWarnings(snapshot, draft), [snapshot, draft])
  const hasErrors = errors.length > 0
  const dirty = isDirty(draft, snapshot)

  // The save failure, read only by its status and machine code (never its message text). Exactly one banner shows:
  // deleted, then conflict, then forbidden, then the generic failure.
  const saveError = changeSet.error instanceof ApiError ? changeSet.error : null
  const isDeleted =
    isEdit && (gone || (saveError?.code === 'NOT_FOUND' && namesDeliverable(saveError.details, snapshot.project?.id)))
  const isConflict = !isDeleted && saveError?.status === 409 && saveError.code === 'CONFLICT'
  const isForbidden = !isDeleted && !isConflict && saveError?.status === 403
  // D-09: a loop the server found (the client's check is advisory) shows where the browser's own loop message shows,
  // on the row that produced it, or under the section when none matches. It is not a generic failure.
  const serverCycle = useMemo(() => {
    if (saveError?.status !== 422 || saveError.code !== 'CYCLE' || !Array.isArray(saveError.details)) return null
    const item = (saveError.details as { code?: unknown; opIndex?: unknown; message?: unknown }[]).find(
      (detail) => detail.code === 'CYCLE',
    )
    if (!item) return null
    const row = typeof item.opIndex === 'number' ? built.dependencyRows[item.opIndex] : undefined
    return { row, message: typeof item.message === 'string' ? item.message : saveError.message }
  }, [saveError, built])
  const isFailure = !isDeleted && !isConflict && !isForbidden && !serverCycle && changeSet.isError
  const blocked = isDeleted || isConflict

  // Focus Name, or the milestone's date input when opened from a marker press. Registered for the dialog's open effect
  // and run on mount too, for a panel that switches deliverable while already showing.
  useEffect(() => {
    const focusFirst = () => {
      const target = focusKey ? dateRefs.current[focusKey] : null
      ;(target ?? nameRef.current)?.focus()
    }
    focusRef.current = focusFirst
    focusFirst()
    return () => {
      focusRef.current = null
    }
  }, [focusKey, focusRef])

  // Escape, the backdrop and the close icon: a pristine panel closes at once, a dirty one asks first, and asking again
  // (a second Escape) means keep editing.
  function requestClose() {
    if (isPending) return
    if (confirmingClose) {
      keepEditing()
    } else if (dirty) {
      setConfirmingClose(true)
    } else {
      onClose()
    }
  }
  function keepEditing() {
    setConfirmingClose(false)
    nameRef.current?.focus()
  }
  useEffect(() => {
    if (confirmingClose) keepEditingRef.current?.focus()
  }, [confirmingClose])
  useEffect(() => {
    closeRequestRef.current = requestClose
    return () => {
      closeRequestRef.current = null
    }
  })

  function setDate(key: string, value: string) {
    setDraft((current) => ({ ...current, dates: { ...current.dates, [key]: value } }))
  }
  function set<K extends keyof Draft>(field: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [field]: value }))
  }
  // Any change to the rows retires the server's loop answer: it described the change set that was sent.
  function setDependencies(next: Draft['dependencies']) {
    if (serverCycle) changeSet.reset()
    set('dependencies', next)
  }

  // Save with an error shows every message and focuses the first invalid control, in the panel's order.
  function focusFirstInvalid() {
    const first =
      (fieldErrors.name && nameRef.current) ||
      (fieldErrors.tags && tagsRef.current) ||
      (fieldErrors.link && linkRef.current) ||
      dateRefs.current[milestones.find((m) => fieldErrors.dates[m.key])?.key ?? '']
    first?.focus()
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (isPending || blocked || refreshing) return
    if (hasErrors) {
      setSubmitted(true)
      focusFirstInvalid()
      return
    }
    // Nothing changed: there is nothing to save, so no change set (and no undo entry) is created.
    if (built.ops.length === 0) {
      onClose()
      return
    }
    const savedName = draft.name.trim()
    changeSet.mutate(
      { ops: built.ops, expected: built.expected },
      {
        // D-12: the toast offers Undo with the inverse the API returned; then the panel closes.
        onSuccess: (result) => {
          undoToast.show({
            message: `${isEdit ? 'Saved' : 'Added'} ${savedName}.`,
            name: savedName,
            workspaceId,
            inverse: result.inverse,
          })
          onClose()
        },
        // A write refused for role loses the editor UI: refetch who the user is so the page falls back to viewer.
        onError: (error) => {
          if (error instanceof ApiError && error.status === 403) queryClient.invalidateQueries({ queryKey: ['me'] })
        },
      },
    )
  }

  // D-11: refetch the roadmap and replace the draft with the server's version, discarding the local edits.
  async function refresh() {
    setRefreshing(true)
    setRefreshFailed(false)
    try {
      const fresh = await queryClient.fetchQuery({
        queryKey: ['workspace', workspaceId, 'projects'],
        queryFn: () => api.getWorkspaceProjects(workspaceId),
        staleTime: 0,
      })
      const next = snapshot.project ? fresh.projects.find((p) => p.id === snapshot.project?.id) : undefined
      if (snapshot.project && !next) {
        setGone(true)
        return
      }
      const nextSnapshot: Snapshot = { project: next, payload: fresh }
      setSnapshot(nextSnapshot)
      setDraft(loadDraft(nextSnapshot))
      setNameTouched(false)
      setSubmitted(false)
      changeSet.reset()
    } catch {
      setRefreshFailed(true)
    } finally {
      setRefreshing(false)
    }
  }

  // Edges the delete takes with it: this deliverable's own (inbound) plus every other deliverable's edge onto it.
  const dependencyCount = snapshot.project
    ? model.dependencies.filter((edge) => edge.taskId === snapshot.project?.id || edge.dependsOnId === snapshot.project?.id)
        .length
    : 0
  const deleteBody = snapshot.project
    ? `Delete ${snapshot.project.name}? Its milestones${
        dependencyCount === 0 ? '' : ` and ${dependencyCount} ${dependencyCount === 1 ? 'dependency' : 'dependencies'}`
      } are removed too. You can undo this for 10 seconds.`
    : ''

  // D-12, D-13: one task.delete with the loaded version. The API answers with the change set that restores the
  // deliverable, its milestones and its edges; the toast offers it as Undo.
  function confirmDelete() {
    const target = snapshot.project
    if (!target || deletion.isPending) return
    deletion.mutate(
      { ops: [{ op: 'task.delete', id: target.id }], expected: { [target.id]: target.version } },
      {
        onSuccess: (result) => {
          undoToast.show({
            message: `Deleted ${target.name}.`,
            name: target.name,
            workspaceId,
            inverse: result.inverse,
          })
          focusAddAfterCloseRef.current = true
          onClose()
        },
        onError: (error) => {
          if (error instanceof ApiError && error.status === 403) queryClient.invalidateQueries({ queryKey: ['me'] })
          // The loaded version is stale: refetch so the next time the panel opens it carries the current one.
          if (error instanceof ApiError && error.status === 409) {
            queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'projects'] })
          }
        },
      },
    )
  }
  function keepDeliverable() {
    deletion.reset()
    setConfirmingDelete(false)
  }

  const title = `${isEdit ? 'Edit' : 'Add'} ${nouns.singularLower}`
  const submitLabel = isPending ? (isEdit ? 'Saving…' : 'Adding…') : isEdit ? 'Save changes' : `Add ${nouns.singularLower}`
  const failureDetail = changeSet.error instanceof Error ? changeSet.error.message : ''
  const dateErrorId = (key: string) => `${ids}-date-${key}-error`
  const nameError = nameTouched || submitted ? fieldErrors.name : undefined
  const nameErrorId = `${ids}-name-error`
  const tagsErrorId = `${ids}-tags-error`
  const linkErrorId = `${ids}-link-error`
  const bannerId = `${ids}-banner`
  const firstDateError = milestones.find((m) => fieldErrors.dates[m.key])
  const dependencyErrorId = (index: number) => `${ids}-dependency-${index}-error`
  const dependencySectionErrorId = `${ids}-dependency-error`
  // The browser dry run's message per row; a server loop answer joins it on its row (or under the section).
  const dependencyErrors: Record<number, string> = {}
  for (const [row, error] of Object.entries(fieldErrors.dependencies)) dependencyErrors[Number(row)] = error.message
  if (serverCycle && serverCycle.row !== undefined) dependencyErrors[serverCycle.row] = serverCycle.message
  const firstDependencyError = Object.keys(dependencyErrors).map(Number).sort((a, b) => a - b)[0]
  // The id of the first message that is both showing and the reason Save is disabled.
  const submitDescribedBy = blocked
    ? bannerId
    : nameError
    ? nameErrorId
    : fieldErrors.tags
      ? tagsErrorId
      : fieldErrors.link
        ? linkErrorId
        : firstDateError
          ? dateErrorId(firstDateError.key)
          : firstDependencyError !== undefined
            ? dependencyErrorId(firstDependencyError)
            : serverCycle
              ? dependencySectionErrorId
              : undefined

  return (
    <form onSubmit={handleSubmit} noValidate className="flex h-full min-w-0 flex-col">
      <div className="flex items-center justify-between border-b border-border px-6 py-4">
        <h2 id={titleId} className="text-18 font-600 leading-tight text-text-dark">
          {title}
        </h2>
        <button
          type="button"
          aria-label="Close deliverable panel"
          disabled={isPending}
          onClick={requestClose}
          className="flex h-8 w-8 items-center justify-center rounded-sm text-text-light hover:text-text-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
            <path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6z" />
          </svg>
        </button>
      </div>
      {(isDeleted || isConflict || isForbidden || isFailure) && (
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
              <p id={bannerId} className="text-14 font-400 text-danger-text">
                {isDeleted
                  ? `This ${nouns.singularLower} was deleted by someone else.`
                  : isConflict
                    ? `Someone else changed this ${nouns.singularLower}. Refresh to see their version.`
                    : isForbidden
                      ? "You don't have permission to change this roadmap."
                      : `Could not save the ${nouns.singularLower}. Try again.`}
              </p>
              {isFailure && failureDetail && <p className="text-12 font-400 text-text-light">{failureDetail}</p>}
              {isConflict && refreshFailed && (
                <p className="text-12 font-400 text-text-light">Could not refresh. Try again.</p>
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
          {isDeleted && (
            <div>
              <button type="button" onClick={onClose} className={secondaryButton}>
                Close panel
              </button>
            </div>
          )}
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-6 overflow-y-auto break-words p-6">
        <section aria-labelledby={`${ids}-details`} className="flex flex-col gap-4">
          <h3 id={`${ids}-details`} className={fieldLabel}>
            Details
          </h3>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${ids}-name`} className={`${fieldLabel} after:ml-1 after:content-['*']`}>
              Name
            </label>
            <input
              ref={nameRef}
              id={`${ids}-name`}
              type="text"
              value={draft.name}
              placeholder="e.g. Customer Portal v2"
              aria-required="true"
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? nameErrorId : undefined}
              onChange={(event) => set('name', event.target.value)}
              onBlur={() => setNameTouched(true)}
              className={fieldInput}
            />
            {nameError && (
              <p id={nameErrorId} className="text-12 font-400 text-danger-text">
                {nameError.message}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${ids}-group`} className={fieldLabel}>
              Group
            </label>
            <select
              id={`${ids}-group`}
              value={draft.groupId}
              onChange={(event) => set('groupId', event.target.value)}
              className={fieldInput}
            >
              <option value="">No group</option>
              {groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-baseline gap-1">
              <label htmlFor={`${ids}-tags`} className={fieldLabel}>
                Tags
              </label>
              <span id={`${ids}-tags-hint`} className="text-12 font-400 text-text-light">
                (comma-separated)
              </span>
            </div>
            <textarea
              ref={tagsRef}
              id={`${ids}-tags`}
              rows={2}
              value={draft.tags}
              aria-invalid={fieldErrors.tags ? true : undefined}
              aria-describedby={fieldErrors.tags ? `${ids}-tags-hint ${tagsErrorId}` : `${ids}-tags-hint`}
              onChange={(event) => set('tags', event.target.value)}
              className={fieldTextarea}
            />
            {fieldErrors.tags && (
              <p id={tagsErrorId} className="text-12 font-400 text-danger-text">
                {fieldErrors.tags.message}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${ids}-link`} className={fieldLabel}>
              External link
            </label>
            <input
              ref={linkRef}
              id={`${ids}-link`}
              type="text"
              inputMode="url"
              autoComplete="off"
              value={draft.link}
              placeholder="https://"
              aria-invalid={fieldErrors.link ? true : undefined}
              aria-describedby={fieldErrors.link ? linkErrorId : undefined}
              onChange={(event) => set('link', event.target.value)}
              className={fieldInput}
            />
            {fieldErrors.link && (
              <p id={linkErrorId} className="text-12 font-400 text-danger-text">
                {fieldErrors.link.message}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            {(
              [
                ['atRisk', 'At risk'],
                ['descoped', 'Descoped'],
                ['showInTimeline', 'Show in timeline'],
              ] as const
            ).map(([field, label]) => (
              <label key={field} className="flex items-center gap-2 text-14 font-400 text-text-dark">
                <input type="checkbox" checked={draft[field]} onChange={(event) => set(field, event.target.checked)} />
                {label}
              </label>
            ))}
          </div>
        </section>
        <section aria-labelledby={`${ids}-milestones`} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <h3 id={`${ids}-milestones`} className={fieldLabel}>
              Milestones
            </h3>
            <p className="text-12 font-400 text-text-light">Leave a date empty if none is planned.</p>
          </div>
          {milestones.map((milestone) => {
            const key = milestone.key
            const value = draft.dates[key] ?? ''
            const error = fieldErrors.dates[key]
            const previousKey = warnings[key]
            const previous = previousKey ? milestones.find((m) => m.key === previousKey) : undefined
            return (
              <div key={key} className="flex flex-col gap-1">
                <label htmlFor={`${ids}-date-${key}`} className={fieldLabel}>
                  {`${milestone.title} (${key})`}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    ref={(el) => {
                      dateRefs.current[key] = el
                    }}
                    id={`${ids}-date-${key}`}
                    type="date"
                    min="2000-01-01"
                    max="2100-12-31"
                    value={value}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? dateErrorId(key) : undefined}
                    onChange={(event) => setDate(key, event.target.value)}
                    className={fieldInput}
                  />
                  {value !== '' && (
                    <button
                      type="button"
                      aria-label={`Clear ${milestone.title} date`}
                      onClick={() => setDate(key, '')}
                      className={textButton}
                    >
                      Clear date
                    </button>
                  )}
                </div>
                {error && (
                  <p id={dateErrorId(key)} className="text-12 font-400 text-danger-text">
                    {error.message}
                  </p>
                )}
                {previous && !error && (
                  <p
                    role="status"
                    className="flex items-center gap-2 rounded-sm bg-bg-secondary px-2 py-1 text-12 font-400 text-text-dark"
                  >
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
                      className="shrink-0"
                    >
                      <path d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                    </svg>
                    {`Earlier than ${previous.title} (${previous.key}). This is allowed.`}
                  </p>
                )}
              </div>
            )
          })}
        </section>
        <DependencyPicker
          draftDependencies={draft.dependencies}
          onChange={setDependencies}
          candidates={candidates}
          workflow={model.workspace.workflow}
          errorsByRow={dependencyErrors}
          errorIdFor={dependencyErrorId}
          sectionError={serverCycle && serverCycle.row === undefined ? serverCycle.message : undefined}
          sectionErrorId={dependencySectionErrorId}
          thisName={draft.name.trim()}
        />
        {isEdit && (
          <section aria-labelledby={`${ids}-blocks`} className="flex flex-col gap-4">
            <h3 id={`${ids}-blocks`} className={fieldLabel}>
              Blocks
            </h3>
            {blocks.length === 0 ? (
              <p className="text-14 font-400 text-text-light">Nothing depends on this deliverable.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {blocks.map((block) => {
                  const summary = `${snapshot.project?.name} (${block.from}) → ${block.name} (${block.to})`
                  return (
                    <li key={block.key} className="rounded-sm border border-border p-2">
                      <p className="truncate text-14 font-400 text-text-dark" title={summary}>
                        {summary}
                      </p>
                    </li>
                  )
                })}
              </ul>
            )}
            <p className="text-12 font-400 text-text-light">
              To change these, edit the deliverable that depends on this one.
            </p>
          </section>
        )}
      </div>
      {confirmingClose ? (
        <div className="flex items-center justify-between gap-4 border-t border-border px-6 py-4">
          <p className="text-14 font-400 text-text-dark">You have unsaved changes.</p>
          <div className="flex items-center gap-2">
            <button ref={keepEditingRef} type="button" onClick={keepEditing} className={secondaryButton}>
              Keep editing
            </button>
            <button type="button" onClick={onClose} className={secondaryButton}>
              Discard changes
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 border-t border-border px-6 py-4">
          {isEdit && (
            <button
              type="button"
              disabled={isPending || refreshing || blocked}
              onClick={() => setConfirmingDelete(true)}
              className={textDangerButton}
            >
              {`Delete ${nouns.singularLower}`}
            </button>
          )}
          <div className="flex-1" />
          <button type="button" disabled={isPending} onClick={onClose} className={secondaryButton}>
            Discard changes
          </button>
          <button
            type="submit"
            disabled={isPending || hasErrors || blocked || refreshing || serverCycle !== null}
            aria-describedby={hasErrors || blocked || serverCycle ? submitDescribedBy : undefined}
            className={primaryButton}
          >
            {submitLabel}
          </button>
        </div>
      )}
      {/* A native modal dialog is top-layer wherever it sits in the DOM; its buttons are type=button, so it never submits. */}
      {confirmingDelete && snapshot.project && (
        <ConfirmDialog
          title={`Delete ${nouns.singularLower}`}
          body={deleteBody}
          safeLabel={`Keep ${nouns.singularLower}`}
          confirmLabel={`Delete ${nouns.singularLower}`}
          pendingLabel="Deleting…"
          pending={deletion.isPending}
          error={deletion.isError ? `Could not delete the ${nouns.singularLower}. Try again.` : undefined}
          onConfirm={confirmDelete}
          onCancel={keepDeliverable}
        />
      )}
    </form>
  )
}
