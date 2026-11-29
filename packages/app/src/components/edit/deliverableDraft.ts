// The deliverable panel's draft and the pure logic around it: building the change set a Save sends, and the browser dry
// run that gives the panel the same errors and warnings the API will produce. The rules live in core applyOps (the
// browser run is advisory, the API run is the authority), so nothing here re-implements a validation rule.
import { applyOps, getMilestones, isIsoDate, payloadToModel } from '@roadmapsnap/core'
import type { EditPayload } from '@roadmapsnap/core'
import type { ApiProject, ApiWorkspaceWithProjects } from '../../api/client'

/** What the panel was opened on: the loaded deliverable (edit mode) and the workspace payload it came from. */
export interface Snapshot {
  project: ApiProject | undefined
  payload: ApiWorkspaceWithProjects | undefined
}

/** The editable values, all as the form holds them: text for inputs, '' for an empty date. */
export interface Draft {
  name: string
  /** The group's id, '' for No group (stored as null, D-15). */
  groupId: string
  /** Comma-separated, as typed. */
  tags: string
  link: string
  atRisk: boolean
  descoped: boolean
  showInTimeline: boolean
  /** Milestone key to ISO date, '' when no date is planned. */
  dates: Record<string, string>
}

export type Op = Record<string, unknown>

export interface BuiltChangeSet {
  ops: Op[]
  expected: Record<string, number>
}

export interface DryRunError {
  code: string
  opIndex: number | null
  message: string
  [extra: string]: unknown
}

/** One error per field the panel can mark; `other` holds anything that has no field of its own. */
export interface FieldErrors {
  name?: DryRunError
  tags?: DryRunError
  link?: DryRunError
  /** Milestone key to its INVALID_DATE error. */
  dates: Record<string, DryRunError>
  other: DryRunError[]
}

const NAME_CODES = new Set(['EMPTY_NAME', 'DUPLICATE_NAME', 'NAME_TOO_LONG'])

/**
 * The payload the dry run models. The loaded deliverable replaces its own entry (or is added when the payload lacks it),
 * so the version the panel sends and the version the model holds are the same number by construction.
 */
export function effectivePayload(snapshot: Snapshot): Partial<EditPayload> {
  const { project, payload } = snapshot
  const others = (payload?.projects ?? []).filter((p) => p.id !== project?.id)
  const projects = project ? [...others, project] : others
  return {
    workspace: payload?.workspace as EditPayload['workspace'] | undefined,
    groups: payload?.groups ?? [],
    projects: projects as unknown as EditPayload['projects'],
  }
}

export function loadDraft(snapshot: Snapshot): Draft {
  const model = payloadToModel(effectivePayload(snapshot))
  const keys = getMilestones(model.workspace.workflow).map((m) => m.key)
  const { project } = snapshot
  return {
    name: project?.name ?? '',
    groupId: project?.group_id ?? '',
    tags: (project?.tags ?? []).join(', '),
    link: project?.external_link ?? '',
    atRisk: project?.at_risk ?? false,
    descoped: project?.descoped ?? false,
    showInTimeline: project?.show_in_timeline ?? true,
    dates: Object.fromEntries(keys.map((key) => [key, project?.milestones[key] ?? ''])),
  }
}

export function isDirty(draft: Draft, snapshot: Snapshot): boolean {
  return JSON.stringify(draft) !== JSON.stringify(loadDraft(snapshot))
}

/** Splits the tag text on commas, trims each tag and drops empty entries. */
export function parseTags(text: string): string[] {
  return text
    .split(',')
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '')
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((value, index) => value === b[index])

/**
 * The ops one Save sends. Edit mode lists only what changed: one task.update whose patch holds only the changed
 * details, then a milestone.set per changed date (an empty input meaning null), with the loaded version of the
 * deliverable. Add mode is one task.create (optional fields only when they differ from the defaults) with an empty
 * expected map. An edit with nothing changed returns no ops.
 */
export function buildChangeSet(mode: 'edit' | 'add', draft: Draft, snapshot: Snapshot): BuiltChangeSet {
  const name = draft.name.trim()
  const group = draft.groupId === '' ? null : draft.groupId
  const tags = parseTags(draft.tags)
  const link = draft.link.trim() === '' ? null : draft.link.trim()
  const dates = Object.entries(draft.dates)
  const { project } = snapshot
  if (mode === 'add' || !project) {
    const op: Op = { op: 'task.create', ref: 'new', name, group }
    if (draft.atRisk) op.atRisk = true
    if (draft.descoped) op.descoped = true
    if (!draft.showInTimeline) op.showInTimeline = false
    if (tags.length > 0) op.tags = tags
    if (link !== null) op.link = link
    const milestones = Object.fromEntries(dates.filter(([, date]) => date !== ''))
    if (Object.keys(milestones).length > 0) op.milestones = milestones
    return { ops: [op], expected: {} }
  }
  const patch: Record<string, unknown> = {}
  if (name !== project.name) patch.name = name
  if (group !== project.group_id) patch.group = group
  if (!sameList(tags, project.tags)) patch.tags = tags
  if (link !== project.external_link) patch.link = link
  if (draft.atRisk !== project.at_risk) patch.atRisk = draft.atRisk
  if (draft.descoped !== project.descoped) patch.descoped = draft.descoped
  if (draft.showInTimeline !== project.show_in_timeline) patch.showInTimeline = draft.showInTimeline
  const ops: Op[] = []
  if (Object.keys(patch).length > 0) ops.push({ op: 'task.update', id: project.id, patch })
  for (const [key, date] of dates) {
    const before = project.milestones[key] ?? ''
    if (date !== before) ops.push({ op: 'milestone.set', task: project.id, key, date: date === '' ? null : date })
  }
  return { ops, expected: ops.length > 0 ? { [project.id]: project.version } : {} }
}

/** A UUID-shaped id source for the dry run's created entities (ops require ids in the real form). */
function tmpIdSource(): () => string {
  let n = 0
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
}

/** Runs the change set through core applyOps in the browser and returns its errors. */
export function dryRun(snapshot: Snapshot, built: BuiltChangeSet): DryRunError[] {
  if (built.ops.length === 0) return []
  const model = payloadToModel(effectivePayload(snapshot))
  return applyOps(model, built.ops, { newId: tmpIdSource(), expected: built.expected }).errors as DryRunError[]
}

export function groupErrors(errors: DryRunError[]): FieldErrors {
  const out: FieldErrors = { dates: {}, other: [] }
  for (const error of errors) {
    if (NAME_CODES.has(error.code)) out.name ??= error
    else if (error.code === 'INVALID_TAG') out.tags ??= error
    else if (error.code === 'INVALID_LINK') out.link ??= error
    else if (error.code === 'INVALID_DATE' && typeof error.key === 'string') out.dates[error.key] ??= error
    else out.other.push(error)
  }
  return out
}

const SCRATCH_ID = '00000000-0000-4000-8000-0000000000aa'

/**
 * The out-of-order warnings (D-07): milestone key to the key of the nearest earlier milestone that has a date and is
 * later than it. Core decides, by applying every dated, valid milestone in workflow order to an empty scratch
 * deliverable, so a row is compared with the previous row that has a date whether or not that row changed.
 */
export function orderWarnings(snapshot: Snapshot, draft: Draft): Record<string, string> {
  const base = payloadToModel(effectivePayload(snapshot))
  const keys = getMilestones(base.workspace.workflow).map((m) => m.key)
  const ops: Op[] = keys
    .filter((key) => isIsoDate(draft.dates[key]))
    .map((key) => ({ op: 'milestone.set', task: SCRATCH_ID, key, date: draft.dates[key] }))
  if (ops.length < 2) return {}
  const scratch = {
    ...base,
    projects: new Map([
      [
        SCRATCH_ID,
        {
          id: SCRATCH_ID,
          name: 'scratch',
          groupId: null,
          atRisk: false,
          descoped: false,
          showInTimeline: true,
          tags: [],
          link: null,
          displayOrder: 0,
          version: 1,
          milestones: {},
        },
      ],
    ]),
    dependencies: [],
  }
  const result = applyOps(scratch, ops, { checkVersions: false, widenRange: false })
  const out: Record<string, string> = {}
  for (const warning of result.warnings) {
    if (warning.code === 'MILESTONE_ORDER') out[warning.key as string] = warning.previousKey as string
  }
  return out
}
