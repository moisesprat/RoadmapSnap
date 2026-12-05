// The "Depends on" section of the deliverable panel (EDIT-04, D-08, D-09): the blockers as rows, and a combobox that
// searches the workspace's other deliverables by name. It edits the panel's draft only; the panel turns the rows into
// dependency.add / dependency.remove ops in the same change set as every other edit. Tenant strings (names) only ever
// render as React values.
import { useId, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { getFirstMilestoneKey, getLastMilestoneKey, getMilestones } from '@roadmapsnap/core'
import { fieldInput, fieldLabel, secondaryButton, textDangerButton } from '../layout/chromeClasses'
import type { DraftDependency } from './deliverableDraft'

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
  /** Draft row index to the message that row shows (a loop or a duplicate), from the dry run or the server. */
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
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const milestones = getMilestones(workflow)
  const firstKey = getFirstMilestoneKey(workflow)
  const lastKey = getLastMilestoneKey(workflow)
  const nameOf = (id: string) => candidates.find((candidate) => candidate.id === id)?.name ?? ''
  const needle = query.trim().toLowerCase()
  const options = candidates.filter((candidate) => candidate.name.toLowerCase().includes(needle))

  function pick(candidate: DependencyCandidate) {
    onChange([...draftDependencies, { dependsOn: candidate.id, fromMilestone: null, toMilestone: null }])
    setQuery('')
    inputRef.current?.focus()
  }

  function update(index: number, patch: Partial<DraftDependency>) {
    onChange(draftDependencies.map((row, at) => (at === index ? { ...row, ...patch } : row)))
  }

  return (
    <section aria-labelledby={`${ids}-heading`} className="flex flex-col gap-4">
      <h3 id={`${ids}-heading`} className={fieldLabel}>
        Depends on
      </h3>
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
                    onClick={() => onChange(draftDependencies.filter((_, at) => at !== index))}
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
            aria-expanded="true"
            aria-controls={`${ids}-listbox`}
            autoComplete="off"
            autoFocus
            placeholder="Type a name"
            value={query}
            onChange={(event: ChangeEvent<HTMLInputElement>) => setQuery(event.target.value)}
            className={fieldInput}
          />
          <ul id={`${ids}-listbox`} role="listbox" aria-label="Deliverables" className="flex flex-col">
            {options.map((candidate) => (
              <li
                key={candidate.id}
                id={`${ids}-option-${candidate.id}`}
                role="option"
                aria-selected="false"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(candidate)}
                className="cursor-pointer truncate px-2 py-1 text-14 font-400 text-text-dark"
                title={candidate.name}
              >
                {candidate.name}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div>
          <button type="button" onClick={() => setAdding(true)} className={secondaryButton}>
            Add dependency
          </button>
        </div>
      )}
    </section>
  )
}
