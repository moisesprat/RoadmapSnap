// The Lite import dialog (D-17..D-21, IMP-01): a large native <dialog> opened from the header's Import Lite config button.
// Three steps in one dialog: choose a config.js, reading (the server parses it), review (name, report, Lite-identical
// preview, Create workspace). The file is read with File.text() only and sent as a JSON string; it is never run, parsed
// or placed in a script element in the browser (T-03-30). The preview is the server's parsed payload rendered through
// core apiToRoadmap in a read-only LiteRoadmapView with its own view state, and every string in it renders as React text.
// Confirming only ever creates a new workspace, so nothing existing changes and there is no undo toast. The dialog body
// mounts only while open, so closing it drops the parse.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, MouseEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiToRoadmap } from '@roadmapsnap/core'
import type { ThemeName } from '@roadmapsnap/core'
import { ApiError } from '../../api/client'
import type { LiteImportEntry, LiteImportPreview, LiteImportReport, WorkspaceSummary } from '../../api/client'
import { useApi } from '../../hooks/useApi'
import { dialogShell, fieldInput, fieldLabel, iconButton, primaryButton, secondaryButton } from '../layout/chromeClasses'
import { LiteRoadmapView } from '../lite/LiteRoadmapView'

export interface ImportDialogProps {
  open: boolean
  /** Today as DD/MM/YYYY, for the preview's timeline. */
  today: string
  /** The page's theme; the preview uses it and its theme select changes it like the page's own select does. */
  theme: ThemeName
  onThemeChange: (theme: ThemeName) => void
  onClose: () => void
  /** The new workspace was created and the workspace list has refetched: the page selects it and says so. */
  onImported: (workspace: WorkspaceSummary) => void
}

// The upload limit the API enforces (512 KiB); the dialog checks the size before it reads the file.
const MAX_FILE_BYTES = 512 * 1024
const READ_FAILED = 'Could not read the file. Try again.'
const CREATE_FAILED = 'Could not create the workspace. Try again.'
// The reading skeleton: LoadingSkeleton's three blocks at reduced height.
const READING_BLOCK_HEIGHTS = [24, 96, 128]

type Step =
  | { kind: 'choose'; error: string | null }
  | { kind: 'reading'; fileName: string }
  | { kind: 'review'; fileName: string; source: string; result: LiteImportPreview }

interface ImportFlowProps extends Omit<ImportDialogProps, 'open'> {
  titleId: string
  /** Set while a create is running, so the dialog's Escape and backdrop do not close it. */
  lockedRef: { current: boolean }
}

export default function ImportDialog({ open, today, theme, onThemeChange, onClose, onImported }: ImportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const lockedRef = useRef(false)
  const titleId = useId()

  useEffect(() => {
    const el = dialogRef.current
    if (!el) return
    if (open) {
      if (!el.open) el.showModal()
    } else if (el.open) {
      el.close()
    }
  }, [open])

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current && !lockedRef.current) onClose()
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClick={handleBackdropClick}
      // Escape closes it like the close button, except while the workspace is being created.
      onCancel={(event) => {
        if (lockedRef.current) event.preventDefault()
      }}
      onClose={onClose}
      className={`m-auto w-full max-w-6xl overflow-hidden rounded-lg border ${dialogShell}`}
    >
      {open && (
        <ImportFlow
          today={today}
          theme={theme}
          onThemeChange={onThemeChange}
          onClose={onClose}
          onImported={onImported}
          titleId={titleId}
          lockedRef={lockedRef}
        />
      )}
    </dialog>
  )
}

/** The text for a refused preview: the API's own words for a file it refuses (413, 422), else the read failure. */
function previewFailure(error: unknown): string {
  return error instanceof ApiError && (error.status === 413 || error.status === 422) && error.message ? error.message : READ_FAILED
}

/** The text for a failed create: a 422 IMPORT_INVALID carries the reason (the 500-change cap says so), else the generic line. */
function createFailure(error: unknown): string {
  return error instanceof ApiError && error.code === 'IMPORT_INVALID' && error.message ? error.message : CREATE_FAILED
}

function ImportFlow({ today, theme, onThemeChange, onClose, onImported, titleId, lockedRef }: ImportFlowProps) {
  const api = useApi()
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>({ kind: 'choose', error: null })
  const [dragging, setDragging] = useState(false)
  // False once the dialog closes: a read or request that finishes after that must not start anything.
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const preview = useMutation({ mutationFn: (body: { filename: string; source: string }) => api.previewLiteImport(body) })
  // The create and the workspace-list refetch are one mutation, so the button stays busy until the new workspace can be selected.
  const create = useMutation({
    mutationFn: async (body: { name: string; filename: string; source: string }) => {
      const answer = await api.confirmLiteImport(body)
      await queryClient.invalidateQueries({ queryKey: ['workspaces'] })
      return answer
    },
  })
  lockedRef.current = create.isPending

  async function handleFile(file: File) {
    if (!/\.js$/i.test(file.name)) {
      setStep({ kind: 'choose', error: 'Choose a .js file.' })
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      setStep({ kind: 'choose', error: 'This file is larger than 512 KB. Choose a smaller file.' })
      return
    }
    setStep({ kind: 'reading', fileName: file.name })
    let source: string
    try {
      source = await file.text()
    } catch {
      if (alive.current) setStep({ kind: 'choose', error: READ_FAILED })
      return
    }
    if (!alive.current) return
    preview.mutate(
      { filename: file.name, source },
      {
        onSuccess: (result) => setStep({ kind: 'review', fileName: file.name, source, result }),
        onError: (error) => setStep({ kind: 'choose', error: previewFailure(error) }),
      },
    )
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer?.files?.[0]
    if (file) void handleFile(file)
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // Cleared so choosing the same file again fires another change.
    event.target.value = ''
    if (file) void handleFile(file)
  }

  return (
    <div className="flex max-h-[90vh] flex-col">
      <div className="flex items-start justify-between gap-4 p-6 pb-4">
        <h2 id={titleId} className="text-18 font-600 leading-tight text-text-dark">
          Import Lite config
        </h2>
        <button type="button" aria-label="Close import dialog" className={iconButton} disabled={create.isPending} onClick={onClose}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d="M3 3l10 10M13 3L3 13" />
          </svg>
        </button>
      </div>
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pb-6">
        {step.kind === 'choose' && (
          <>
            <p className="text-14 font-400 text-text-dark">
              Choose the config.js you use with RoadmapSnap Lite. The file is read as data and never run. Importing creates a new
              workspace and does not change this one.
            </p>
            <div
              onDragOver={(event) => {
                event.preventDefault()
                setDragging(true)
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              // The drag highlight is text-dark, never the accent (UI-SPEC).
              className={`flex flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center ${dragging ? 'border-text-dark' : 'border-border'}`}
            >
              <p className="text-14 font-400 text-text-dark">Drop config.js here or</p>
              <input ref={fileInputRef} type="file" accept=".js" className="sr-only" tabIndex={-1} onChange={handleChange} />
              <button type="button" className={secondaryButton} onClick={() => fileInputRef.current?.click()}>
                Choose file
              </button>
              <p className="text-12 font-400 text-text-light">Accepts .js up to 512 KB.</p>
            </div>
            {step.error && (
              <p role="alert" className="text-14 font-400 text-danger-text">
                {step.error}
              </p>
            )}
          </>
        )}
        {step.kind === 'reading' && (
          <div aria-busy="true" className="flex flex-col gap-4">
            <p className="text-14 font-400 text-text-dark">Reading {step.fileName}…</p>
            {READING_BLOCK_HEIGHTS.map((height) => (
              <div
                key={height}
                className="saas-skeleton-block rounded-md bg-bg-secondary motion-safe:animate-[pulse_1.5s_ease-in-out_infinite]"
                style={{ height }}
              />
            ))}
          </div>
        )}
        {step.kind === 'review' && (
          <ReviewStep
            key={step.source}
            fileName={step.fileName}
            source={step.source}
            result={step.result}
            today={today}
            theme={theme}
            onThemeChange={onThemeChange}
            pending={create.isPending}
            error={create.isError ? createFailure(create.error) : null}
            onChooseAnother={() => {
              create.reset()
              setStep({ kind: 'choose', error: null })
            }}
            onCreate={(name) =>
              create.mutate({ name, filename: step.fileName, source: step.source }, { onSuccess: ({ workspace }) => onImported(workspace) })
            }
          />
        )}
      </div>
    </div>
  )
}

interface ReviewStepProps {
  fileName: string
  source: string
  result: LiteImportPreview
  today: string
  theme: ThemeName
  onThemeChange: (theme: ThemeName) => void
  pending: boolean
  /** The create failure to show above the footer; the review step and its parse stay. */
  error: string | null
  onChooseAnother: () => void
  onCreate: (name: string) => void
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/** The counts line: "1 deliverable, 1 group, 1 dependency" (zero reads as plural). */
function countsText({ deliverables, groups, dependencies }: LiteImportReport['counts']): string {
  return [plural(deliverables, 'deliverable', 'deliverables'), plural(groups, 'group', 'groups'), plural(dependencies, 'dependency', 'dependencies')].join(', ')
}

/** Where an entry is: its line in the file, else its config path, else nowhere. */
function locationOf(entry: LiteImportEntry): string | null {
  if (entry.line !== null && entry.line !== undefined) return `Line ${entry.line}`
  return entry.path || null
}

function ReportIcon({ kind }: { kind: 'error' | 'warning' }) {
  return kind === 'error' ? (
    <svg data-icon="error" className="shrink-0 text-danger-text" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 4.5v4M8 11v.01" />
    </svg>
  ) : (
    <svg data-icon="warning" className="shrink-0 text-text-dark" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 2.5l6 10.5H2L8 2.5z" />
      <path d="M8 6.5v3M8 11.25v.01" />
    </svg>
  )
}

// Errors first, then warnings (D-19). Every string is a React text child; the file's text never becomes markup.
function ReportList({ kind, entries }: { kind: 'error' | 'warning'; entries: LiteImportEntry[] }) {
  if (entries.length === 0) return null
  const label = kind === 'error' ? 'Error' : 'Warning'
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-14 font-600 text-text-dark">{kind === 'error' ? `Errors (${entries.length})` : `Warnings (${entries.length})`}</h3>
      <ul className="flex flex-col gap-1">
        {entries.map((entry, index) => {
          const location = locationOf(entry)
          return (
            <li key={index} className="flex flex-col gap-1 rounded-sm bg-bg-secondary p-2">
              <span className="flex items-center gap-1 text-12 font-600 text-text-dark">
                <ReportIcon kind={kind} />
                {label}
              </span>
              <span className="break-words text-14 font-400 text-text-dark">{entry.message}</span>
              {location && <span className="break-words text-12 font-600 text-text-light">{location}</span>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function ReviewStep({ result, today, theme, onThemeChange, pending, error, onChooseAnother, onCreate }: ReviewStepProps) {
  const nameId = useId()
  const nameErrorId = useId()
  const [name, setName] = useState(result.suggestedName)
  const config = useMemo(() => (result.preview ? apiToRoadmap(result.preview, { today }) : null), [result.preview, today])
  const trimmed = name.trim()
  const { errors, warnings, counts } = result.report
  const blocked = errors.length > 0

  return (
    <>
      <div className="flex flex-col gap-1">
        <label htmlFor={nameId} className={fieldLabel}>
          Workspace name
        </label>
        <input
          id={nameId}
          type="text"
          maxLength={200}
          value={name}
          aria-invalid={trimmed === '' ? true : undefined}
          aria-describedby={trimmed === '' ? nameErrorId : undefined}
          onChange={(e) => setName(e.target.value)}
          className={fieldInput}
        />
        {trimmed === '' && (
          <p id={nameErrorId} className="text-12 font-600 text-danger-text">
            Enter a workspace name.
          </p>
        )}
      </div>
      {!blocked && <p className="text-14 font-400 text-text-dark">{countsText(counts)}</p>}
      <div role="region" aria-label="Import report" className="flex max-h-60 flex-col gap-4 overflow-y-auto rounded-md border border-border p-2">
        {errors.length === 0 && warnings.length === 0 && <p className="text-14 font-400 text-text-dark">No errors or warnings.</p>}
        <ReportList kind="error" entries={errors} />
        <ReportList kind="warning" entries={warnings} />
      </div>
      {blocked ? (
        <p className="text-14 font-600 text-danger-text">
          Fix {errors.length === 1 ? '1 error' : `${errors.length} errors`} in your file, then choose it again.
        </p>
      ) : (
        config && (
          <div className="flex flex-col gap-2">
            <h3 className="text-14 font-600 text-text-dark">Preview</h3>
            <p className="text-12 font-400 text-text-light">This is how the roadmap will look. Nothing is saved until you create the workspace.</p>
            <div className="max-h-[60vh] overflow-auto rounded-md border border-border">
              <LiteRoadmapView variant="preview" config={config} today={today} theme={theme} onThemeChange={onThemeChange} />
            </div>
          </div>
        )
      )}
      {error && (
        <p role="alert" className="text-14 font-400 text-danger-text">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className={secondaryButton} disabled={pending} onClick={onChooseAnother}>
          Choose another file
        </button>
        <button type="button" className={primaryButton} disabled={pending || blocked || trimmed === ''} onClick={() => onCreate(trimmed)}>
          {pending ? 'Creating…' : 'Create workspace'}
        </button>
      </div>
    </>
  )
}
