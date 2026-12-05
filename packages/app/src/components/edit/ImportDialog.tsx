// The Lite import dialog (D-17..D-21, IMP-01): a large native <dialog> opened from the header's Import Lite config button.
// Three steps in one dialog: choose a config.js, reading (the server parses it), review (name, report, Lite-identical
// preview, Create workspace). The file is read with File.text() only and sent as a JSON string; it is never run, parsed
// or placed in a script element in the browser (T-03-30). The preview is the server's parsed payload rendered through
// core apiToRoadmap in a read-only LiteRoadmapView with its own view state, and every string in it renders as React text.
// Confirming only ever creates a new workspace, so nothing existing changes and there is no undo toast. The dialog body
// mounts only while open, so closing it drops the parse.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, MouseEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiToRoadmap } from '@roadmapsnap/core'
import type { ThemeName } from '@roadmapsnap/core'
import type { LiteImportPreview, WorkspaceSummary } from '../../api/client'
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

type Step =
  | { kind: 'choose' }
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

function ImportFlow({ today, theme, onThemeChange, onClose, onImported, titleId, lockedRef }: ImportFlowProps) {
  const api = useApi()
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>({ kind: 'choose' })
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
    setStep({ kind: 'reading', fileName: file.name })
    const source = await file.text()
    preview.mutate(
      { filename: file.name, source },
      { onSuccess: (result) => setStep({ kind: 'review', fileName: file.name, source, result }) },
    )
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
            <div>
              <input ref={fileInputRef} type="file" accept=".js" className="sr-only" tabIndex={-1} onChange={handleChange} />
              <button type="button" className={secondaryButton} onClick={() => fileInputRef.current?.click()}>
                Choose file
              </button>
            </div>
          </>
        )}
        {step.kind === 'reading' && (
          <div aria-busy="true">
            <p className="text-14 font-400 text-text-dark">Reading {step.fileName}…</p>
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
            onChooseAnother={() => setStep({ kind: 'choose' })}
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
  onChooseAnother: () => void
  onCreate: (name: string) => void
}

function ReviewStep({ result, today, theme, onThemeChange, pending, onChooseAnother, onCreate }: ReviewStepProps) {
  const nameId = useId()
  const [name, setName] = useState(result.suggestedName)
  const config = useMemo(() => (result.preview ? apiToRoadmap(result.preview, { today }) : null), [result.preview, today])
  const trimmed = name.trim()

  return (
    <>
      <div className="flex flex-col gap-1">
        <label htmlFor={nameId} className={fieldLabel}>
          Workspace name
        </label>
        <input id={nameId} type="text" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} className={fieldInput} />
      </div>
      {config && (
        <div className="max-h-[60vh] overflow-auto rounded-md border border-border">
          <LiteRoadmapView variant="preview" config={config} today={today} theme={theme} onThemeChange={onThemeChange} />
        </div>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className={secondaryButton} disabled={pending} onClick={onChooseAnother}>
          Choose another file
        </button>
        <button type="button" className={primaryButton} disabled={pending || trimmed === ''} onClick={() => onCreate(trimmed)}>
          {pending ? 'Creating…' : 'Create workspace'}
        </button>
      </div>
    </>
  )
}
