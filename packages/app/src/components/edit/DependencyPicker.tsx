// The "Depends on" section of the deliverable panel (EDIT-04, D-08, D-09): the blockers as rows, and a combobox that
// searches the workspace's other deliverables by name. It edits the panel's draft only; the panel turns the rows into
// dependency.add / dependency.remove ops in the same change set as every other edit. Tenant strings (names) only ever
// render as React values.
import { useId, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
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
}

export default function DependencyPicker({ draftDependencies, onChange, candidates }: DependencyPickerProps) {
  const ids = useId()
  const [adding, setAdding] = useState(false)
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const nameOf = (id: string) => candidates.find((candidate) => candidate.id === id)?.name ?? ''
  const needle = query.trim().toLowerCase()
  const options = candidates.filter((candidate) => candidate.name.toLowerCase().includes(needle))

  function pick(candidate: DependencyCandidate) {
    onChange([...draftDependencies, { dependsOn: candidate.id, fromMilestone: null, toMilestone: null }])
    setQuery('')
    inputRef.current?.focus()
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
            return (
              <li key={`${row.dependsOn}:${index}`} className="flex items-center gap-2 rounded-sm border border-border p-2">
                <span className="min-w-0 flex-1 truncate text-14 font-400 text-text-dark" title={name}>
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
              </li>
            )
          })}
        </ul>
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
