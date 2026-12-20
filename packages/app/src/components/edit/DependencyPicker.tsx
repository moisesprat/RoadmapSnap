// The "Depends on" section of the deliverable panel (EDIT-04, D-08, D-09): the blockers as rows, and a combobox that
// searches the workspace's other deliverables by name. It edits the panel's draft only; the panel turns the rows into
// dependency.add / dependency.remove ops in the same change set as every other edit. Tenant strings (names) only ever
// render as React values.
import { useEffect, useId, useRef, useState } from 'react'
import type { ChangeEvent, KeyboardEvent } from 'react'
import { getFirstMilestoneKey, getLastMilestoneKey, getMilestones } from '@roadmapsnap/core'
import { fieldInput, fieldLabel, secondaryButton, textDangerButton } from '../layout/chromeClasses'
import type { DraftDependency } from './deliverableDraft'

/** The most options the list shows at once; typing narrows the rest. */
const MAX_OPTIONS = 8

/** A deliverable the picker can offer as a blocker. */
export interface DependencyCandidate {
  id: string
  name: string
}

export interface DependencyPickerProps {
  draftDependencies: DraftDependency[]
  onChange: (next: DraftDependency[]) => void
  /** The other deliverables of the workspace (never this one). */
  candidates: DependencyCandidate[]
  /** The workspace workflow: the From and To selects list its milestones (never its states). */
  workflow: Parameters<typeof getMilestones>[0]
  /**
   * Draft row index to the message that row shows: the core CYCLE and DUPLICATE_DEPENDENCY errors of the applyOps dry
   * run (the text is core's formatCycleMessage), or the server's 422 CYCLE answer in the same place.
   */
  errorsByRow: Record<number, string>
  /** The id of a row's message, so the panel can name it on the disabled Save button. */
  errorIdFor: (index: number) => string
  /** A server loop answer that names no row; shown under the section. */
  sectionError?: string
  sectionErrorId?: string
  /** This deliverable's name as typed, for the summary line. */
  thisName: string
}

export default function DependencyPicker({
  draftDependencies,
  onChange,
  candidates,
  workflow,
  errorsByRow,
  errorIdFor,
  sectionError,
  sectionErrorId,
  thisName,
}: DependencyPickerProps) {
  const ids = useId()
  const [adding, setAdding] = useState(false)
  // The list can be closed while the combobox stays (the first Escape); ArrowDown or typing opens it again.
  const [listOpen, setListOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const addButtonRef = useRef<HTMLButtonElement>(null)
  // Set when the combobox closes by Escape or a removal, so focus returns to the Add dependency button once it renders.
  const refocusAddRef = useRef(false)
  const milestones = getMilestones(workflow)
  const firstKey = getFirstMilestoneKey(workflow)
  const lastKey = getLastMilestoneKey(workflow)
  const nameOf = (id: string) => candidates.find((candidate) => candidate.id === id)?.name ?? ''
  const needle = query.trim().toLowerCase()
  const matches = candidates.filter((candidate) => candidate.name.toLowerCase().includes(needle))
  const options = matches.slice(0, MAX_OPTIONS)
  const optionId = (candidate: DependencyCandidate) => `${ids}-option-${candidate.id}`
  const activeOption = listOpen ? options[Math.min(active, options.length - 1)] : undefined
  const listboxId = `${ids}-listbox`

  useEffect(() => {
    if (!adding && refocusAddRef.current) {
      refocusAddRef.current = false
      addButtonRef.current?.focus()
    }
  }, [adding])

  // Keep the highlighted option in view as the arrow keys move through a scrolling list.
  useEffect(() => {
    if (activeOption) document.getElementById(optionId(activeOption))?.scrollIntoView?.({ block: 'nearest' })
  }, [activeOption?.id])

  function openCombobox() {
    setAdding(true)
    setListOpen(true)
    setActive(0)
  }
  function closeCombobox(refocus: boolean) {
    if (refocus) refocusAddRef.current = true
    setAdding(false)
    setListOpen(false)
    setQuery('')
  }

  function pick(candidate: DependencyCandidate) {
    onChange([...draftDependencies, { dependsOn: candidate.id, fromMilestone: null, toMilestone: null }])
    setQuery('')
    setListOpen(false)
    setActive(0)
    inputRef.current?.focus()
  }

  // Arrow keys move, Enter picks (never submitting the panel), Escape closes the list first and the combobox second.
  // Escape and Enter are always handled here so the surrounding dialog and form never see them.
  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!listOpen) {
        setListOpen(true)
        setActive(0)
      } else if (options.length > 0) {
        const step = event.key === 'ArrowDown' ? 1 : -1
        setActive(Math.max(0, Math.min(options.length - 1, Math.min(active, options.length - 1) + step)))
      }
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (activeOption) pick(activeOption)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (listOpen) setListOpen(false)
      else closeCombobox(true)
    }
  }

  function update(index: number, patch: Partial<DraftDependency>) {
    onChange(draftDependencies.map((row, at) => (at === index ? { ...row, ...patch } : row)))
  }

  return (
    <section aria-labelledby={`${ids}-heading`} className="flex flex-col gap-4">
      <h3 id={`${ids}-heading`} className={fieldLabel}>
        Depends on
      </h3>
      {draftDependencies.length === 0 && (
        <p className="text-14 font-400 text-text-light">
          No dependencies. Use Add dependency to choose what blocks this deliverable.
        </p>
      )}
      {draftDependencies.length > 0 && (
        <ul className="flex flex-col gap-2">
          {draftDependencies.map((row, index) => {
            const name = nameOf(row.dependsOn)
            const error = errorsByRow[index]
            const errorId = errorIdFor(index)
            const invalid = error ? { 'aria-invalid': true as const, 'aria-describedby': errorId } : {}
            return (
              <li
                key={`${row.dependsOn}:${index}`}
                className={`flex flex-col gap-2 rounded-sm border p-2 ${error ? 'border-danger' : 'border-border'}`}
              >
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-14 font-600 text-text-dark" title={name}>
                    {name}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove dependency on ${name}`}
                    onClick={() => {
                      // The removed row held focus; hand it to the control that adds the next one.
                      if (adding) inputRef.current?.focus()
                      else addButtonRef.current?.focus()
                      onChange(draftDependencies.filter((_, at) => at !== index))
                    }}
                    className={textDangerButton}
                  >
                    Remove
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor={`${ids}-from-${index}`} className={fieldLabel}>
                      From milestone
                    </label>
                    <select
                      id={`${ids}-from-${index}`}
                      value={row.fromMilestone ?? ''}
                      onChange={(event) => update(index, { fromMilestone: event.target.value || null })}
                      className={fieldInput}
                      {...invalid}
                    >
                      <option value="">{`Last milestone (${lastKey})`}</option>
                      {milestones.map((milestone) => (
                        <option key={milestone.key} value={milestone.key}>
                          {`${milestone.title} (${milestone.key})`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor={`${ids}-to-${index}`} className={fieldLabel}>
                      To milestone
                    </label>
                    <select
                      id={`${ids}-to-${index}`}
                      value={row.toMilestone ?? ''}
                      onChange={(event) => update(index, { toMilestone: event.target.value || null })}
                      className={fieldInput}
                      {...invalid}
                    >
                      <option value="">{`First milestone (${firstKey})`}</option>
                      {milestones.map((milestone) => (
                        <option key={milestone.key} value={milestone.key}>
                          {`${milestone.title} (${milestone.key})`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <p className="text-12 font-400 text-text-light">
                  {`${name} (${row.fromMilestone ?? lastKey}) → ${thisName || 'This deliverable'} (${row.toMilestone ?? firstKey})`}
                </p>
                {error && (
                  <p id={errorId} role="alert" className="text-12 font-400 text-danger-text">
                    {error}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {sectionError && (
        <p id={sectionErrorId} role="alert" className="text-12 font-400 text-danger-text">
          {sectionError}
        </p>
      )}
      {adding ? (
        <div className="flex flex-col gap-1">
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="Search deliverables"
            aria-autocomplete="list"
            aria-expanded={listOpen}
            aria-controls={listboxId}
            aria-activedescendant={activeOption ? optionId(activeOption) : undefined}
            autoComplete="off"
            autoFocus
            placeholder="Type a name"
            value={query}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setQuery(event.target.value)
              setListOpen(true)
              setActive(0)
            }}
            onKeyDown={handleKeyDown}
            onBlur={() => closeCombobox(false)}
            className={fieldInput}
          />
          {listOpen && (
            <ul
              id={listboxId}
              role="listbox"
              aria-label="Deliverables"
              // A press inside the list must not move focus out of the combobox, or the pick would close it first.
              onMouseDown={(event) => event.preventDefault()}
              className="flex max-h-48 flex-col overflow-y-auto rounded-sm border border-border bg-bg-white"
            >
              {options.map((candidate) => {
                const highlighted = candidate === activeOption
                return (
                  <li
                    key={candidate.id}
                    id={optionId(candidate)}
                    role="option"
                    aria-selected={highlighted}
                    onMouseEnter={() => setActive(options.indexOf(candidate))}
                    onClick={() => pick(candidate)}
                    className={`cursor-pointer truncate px-2 py-1 text-14 font-400 ${
                      highlighted ? 'bg-accent text-on-accent' : 'text-text-dark'
                    }`}
                    title={candidate.name}
                  >
                    {candidate.name}
                  </li>
                )
              })}
              {options.length === 0 && (
                <li role="presentation" className="px-2 py-1 text-14 font-400 text-text-light">
                  {candidates.length === 0
                    ? 'There are no other deliverables to depend on.'
                    : `No deliverables match "${query.trim()}".`}
                </li>
              )}
            </ul>
          )}
        </div>
      ) : (
        <div>
          <button ref={addButtonRef} type="button" onClick={openCombobox} className={secondaryButton}>
            Add dependency
          </button>
        </div>
      )}
    </section>
  )
}
