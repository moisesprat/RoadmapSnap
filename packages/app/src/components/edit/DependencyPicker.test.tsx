// The "Depends on" section of the deliverable panel (EDIT-04, D-08, D-09). The API is a stubbed fetch, so the request
// body is what is asserted: the picker only edits the panel's draft, and Save sends it as one change set.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import DeliverablePanel from './DeliverablePanel'
import { Auth0TestProvider } from '../../test/auth0Stub'
import type { ApiProject, ApiWorkspaceWithProjects } from '../../api/client'

const WORKSPACE_ID = '00000000-0000-4000-8000-000000000001'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const THIS_ID = id(101)
const LAKE_ID = id(102)
const BILLING_ID = id(103)

function makeProject(over: Partial<ApiProject> & { id: string; name: string }): ApiProject {
  return {
    group_id: null,
    group_name: null,
    version: 4,
    at_risk: false,
    descoped: false,
    show_in_timeline: true,
    tags: [],
    external_link: null,
    display_order: 0,
    milestones: {},
    dependencies: [],
    ...over,
  }
}

function makePayload(projects: ApiProject[]): ApiWorkspaceWithProjects {
  return {
    workspace: {
      id: WORKSPACE_ID,
      name: 'Acme',
      slug: 'acme',
      workflow_definition: [
        { type: 'state', key: 'S1', short: 'Build', title: 'Build' },
        { type: 'milestone', key: 'M1', short: 'M1', title: 'Design Done' },
        { type: 'milestone', key: 'M2', short: 'M2', title: 'Build Done' },
        { type: 'milestone', key: 'M3', short: 'M3', title: 'Go Live' },
      ],
      entity_labels: {},
      dashboard_text: {},
      settings: {},
    },
    groups: [],
    projects,
  }
}

const RESULT = { changeSetId: 'c1', created: {}, versions: {}, inverse: [], warnings: [] }

function stubFetch(status = 200, body: unknown = RESULT) {
  const fetchMock = vi.fn(async (_url: unknown, _init?: RequestInit) => ({
    ok: status < 400,
    status,
    statusText: String(status),
    json: async () => body,
  }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function Harness({ mode, project, payload }: { mode: 'edit' | 'add'; project?: ApiProject; payload: ApiWorkspaceWithProjects }) {
  const [open, setOpen] = useState(true)
  return (
    <DeliverablePanel
      open={open}
      mode={mode}
      project={project}
      payload={payload}
      workspaceId={WORKSPACE_ID}
      onClose={() => setOpen(false)}
    />
  )
}

function renderPanel(mode: 'edit' | 'add', project: ApiProject | undefined, projects: ApiProject[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <Auth0TestProvider>
      <QueryClientProvider client={client}>
        <Harness mode={mode} project={project} payload={makePayload(projects)} />
      </QueryClientProvider>
    </Auth0TestProvider>,
  )
}

const postedBodies = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls
    .filter(([url, init]) => String(url).endsWith('/changesets') && init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init?.body)) as { ops: Record<string, unknown>[]; expected: Record<string, number> })

/** Opens the combobox from the Add dependency button and picks an option by its name. */
function addBlocker(name: string) {
  const open = screen.queryByRole('combobox', { name: 'Search deliverables' })
  if (!open) fireEvent.click(screen.getByRole('button', { name: 'Add dependency' }))
  const combobox = screen.getByRole('combobox', { name: 'Search deliverables' })
  fireEvent.change(combobox, { target: { value: name } })
  fireEvent.click(screen.getByRole('option', { name }))
}

const thisProject = makeProject({ id: THIS_ID, name: 'Customer Portal', milestones: { M1: '2026-03-10' } })
const lake = makeProject({ id: LAKE_ID, name: 'Data Lake' })
const billing = makeProject({ id: BILLING_ID, name: 'Billing' })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('DependencyPicker tracer (EDIT-04): pick a blocker by name and Save stores it', () => {
  it('posts dependency.add for the picked blocker, with null from and to, and the deliverable version', async () => {
    const fetchMock = stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake, billing])
    addBlocker('Data Lake')
    expect(screen.getByRole('button', { name: 'Remove dependency on Data Lake' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(postedBodies(fetchMock)).toHaveLength(1))
    expect(postedBodies(fetchMock)[0]).toEqual({
      ops: [{ op: 'dependency.add', task: THIS_ID, dependsOn: LAKE_ID, fromMilestone: null, toMilestone: null }],
      expected: { [THIS_ID]: 4 },
    })
  })

  it('posts dependency.remove with the exact keys of an existing edge, in the same change set as other edits', async () => {
    const fetchMock = stubFetch()
    const withEdge = makeProject({
      ...thisProject,
      dependencies: [{ task: 'Data Lake', task_id: LAKE_ID, from: 'M2', to: 'M3' }],
    })
    renderPanel('edit', withEdge, [withEdge, lake, billing])
    fireEvent.click(screen.getByRole('button', { name: 'Remove dependency on Data Lake' }))
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Customer Portal 2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(postedBodies(fetchMock)).toHaveLength(1))
    expect(postedBodies(fetchMock)[0]).toEqual({
      ops: [
        { op: 'task.update', id: THIS_ID, patch: { name: 'Customer Portal 2' } },
        { op: 'dependency.remove', task: THIS_ID, dependsOn: LAKE_ID, fromMilestone: 'M2', toMilestone: 'M3' },
      ],
      expected: { [THIS_ID]: 4 },
    })
  })

  it('sends nothing for an edge that was neither added nor removed', async () => {
    const fetchMock = stubFetch()
    const withEdge = makeProject({ ...thisProject, dependencies: [{ task: 'Data Lake', task_id: LAKE_ID }] })
    renderPanel('edit', withEdge, [withEdge, lake])
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull())
    expect(postedBodies(fetchMock)).toHaveLength(0)
  })

  it('in add mode creates the deliverable and its dependency in one change set, addressed by the ref', async () => {
    const fetchMock = stubFetch()
    renderPanel('add', undefined, [lake, billing])
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Mobile App' } })
    addBlocker('Billing')
    fireEvent.click(screen.getByRole('button', { name: 'Add deliverable' }))
    await waitFor(() => expect(postedBodies(fetchMock)).toHaveLength(1))
    expect(postedBodies(fetchMock)[0]).toEqual({
      ops: [
        { op: 'task.create', ref: 'new', name: 'Mobile App', group: null },
        { op: 'dependency.add', task: 'new', dependsOn: BILLING_ID, fromMilestone: null, toMilestone: null },
      ],
      expected: {},
    })
  })

  it('never offers the deliverable itself', () => {
    stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake, billing])
    fireEvent.click(screen.getByRole('button', { name: 'Add dependency' }))
    const listbox = screen.getByRole('listbox')
    const names = within(listbox).getAllByRole('option').map((option) => option.textContent)
    expect(names).toEqual(['Data Lake', 'Billing'])
    expect(within(listbox).queryByText('Customer Portal')).toBeNull()
  })
})

// ---- From and To milestones, duplicates and inline loop detection (D-08, D-09) -----------------------------------------

const rowOf = (blocker: string) =>
  screen.getByRole('button', { name: `Remove dependency on ${blocker}` }).closest('li') as HTMLElement

const A_ID = id(201)
const B_ID = id(202)
// A already depends on B (B's M1 gates A's M1), so a default dependency of B on A would close the loop A -> B -> A.
const projectA = makeProject({
  id: A_ID,
  name: 'A',
  dependencies: [{ task: 'B', task_id: B_ID, from: 'M1' }],
})
const projectB = makeProject({ id: B_ID, name: 'B' })
const LOOP_MESSAGE = 'Would create a loop: A (M3) → B (M1) → A'

describe('DependencyPicker milestones (D-08)', () => {
  it('offers Last and First milestone naming the real keys, then every milestone, and never a state', () => {
    stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake])
    addBlocker('Data Lake')
    const row = rowOf('Data Lake')
    const labels = (name: string) =>
      within(within(row).getByLabelText(name)).getAllByRole('option').map((option) => option.textContent)
    expect(labels('From milestone')).toEqual([
      'Last milestone (M3)',
      'Design Done (M1)',
      'Build Done (M2)',
      'Go Live (M3)',
    ])
    expect(labels('To milestone')).toEqual([
      'First milestone (M1)',
      'Design Done (M1)',
      'Build Done (M2)',
      'Go Live (M3)',
    ])
    expect(within(row).queryByText(/Build \(S1\)/)).toBeNull()
  })

  it('shows the summary for the defaults and updates it, and the ops, when a milestone is chosen', async () => {
    const fetchMock = stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake])
    addBlocker('Data Lake')
    const row = rowOf('Data Lake')
    expect(within(row).getByText('Data Lake (M3) → Customer Portal (M1)')).toBeInTheDocument()
    fireEvent.change(within(row).getByLabelText('From milestone'), { target: { value: 'M2' } })
    fireEvent.change(within(row).getByLabelText('To milestone'), { target: { value: 'M3' } })
    expect(within(row).getByText('Data Lake (M2) → Customer Portal (M3)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(postedBodies(fetchMock)).toHaveLength(1))
    expect(postedBodies(fetchMock)[0].ops).toEqual([
      { op: 'dependency.add', task: THIS_ID, dependsOn: LAKE_ID, fromMilestone: 'M2', toMilestone: 'M3' },
    ])
  })

  it('stores a choice of the default option as null again', async () => {
    const fetchMock = stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake])
    addBlocker('Data Lake')
    const row = rowOf('Data Lake')
    fireEvent.change(within(row).getByLabelText('From milestone'), { target: { value: 'M2' } })
    fireEvent.change(within(row).getByLabelText('From milestone'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(postedBodies(fetchMock)).toHaveLength(1))
    expect(postedBodies(fetchMock)[0].ops[0]).toMatchObject({ fromMilestone: null, toMilestone: null })
  })
})

describe('DependencyPicker loops (D-09)', () => {
  it('marks the row that closes a loop: danger border, the exact message as an alert, aria-invalid, Save disabled', () => {
    stubFetch()
    renderPanel('edit', projectB, [projectA, projectB])
    addBlocker('A')
    const row = rowOf('A')
    const alert = within(row).getByRole('alert')
    expect(alert).toHaveTextContent(LOOP_MESSAGE)
    expect(row.className).toContain('border-danger')
    expect(row.className).not.toContain('border-border')
    const from = within(row).getByLabelText('From milestone')
    expect(from).toHaveAttribute('aria-invalid', 'true')
    expect(from).toHaveAttribute('aria-describedby', alert.id)
    const save = screen.getByRole('button', { name: 'Save changes' })
    expect(save).toBeDisabled()
    expect(save).toHaveAttribute('aria-describedby', alert.id)
  })

  it('shows no loop message while the row is clean, and Save is enabled', () => {
    stubFetch()
    renderPanel('edit', projectB, [projectA, projectB])
    addBlocker('A')
    fireEvent.change(within(rowOf('A')).getByLabelText('To milestone'), { target: { value: 'M2' } })
    expect(within(rowOf('A')).queryByRole('alert')).toBeNull()
    expect(rowOf('A').className).not.toContain('border-danger')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  })

  it('re-enables Save when the row is changed so the loop disappears, or when the row is removed', () => {
    stubFetch()
    renderPanel('edit', projectB, [projectA, projectB])
    addBlocker('A')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    fireEvent.change(within(rowOf('A')).getByLabelText('To milestone'), { target: { value: 'M2' } })
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
    fireEvent.change(within(rowOf('A')).getByLabelText('To milestone'), { target: { value: '' } })
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Remove dependency on A' }))
    expect(screen.queryByText(LOOP_MESSAGE)).toBeNull()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  })
})

describe('DependencyPicker duplicates', () => {
  const withEdge = makeProject({ ...thisProject, dependencies: [{ task: 'Data Lake', task_id: LAKE_ID }] })

  it('refuses the same blocker with the same From and To twice, and blocks Save', () => {
    stubFetch()
    renderPanel('edit', withEdge, [withEdge, lake])
    addBlocker('Data Lake')
    const rows = screen.getAllByRole('button', { name: 'Remove dependency on Data Lake' })
    expect(rows).toHaveLength(2)
    const second = rows[1].closest('li') as HTMLElement
    const alert = within(second).getByRole('alert')
    expect(alert).toHaveTextContent('Data Lake is already a dependency with these milestones.')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save changes' })).toHaveAttribute('aria-describedby', alert.id)
  })

  it('allows the same blocker with different milestones', async () => {
    const fetchMock = stubFetch()
    renderPanel('edit', withEdge, [withEdge, lake])
    addBlocker('Data Lake')
    const second = screen.getAllByRole('button', { name: 'Remove dependency on Data Lake' })[1].closest('li') as HTMLElement
    fireEvent.change(within(second).getByLabelText('From milestone'), { target: { value: 'M1' } })
    expect(within(second).queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(postedBodies(fetchMock)).toHaveLength(1))
    expect(postedBodies(fetchMock)[0].ops).toEqual([
      { op: 'dependency.add', task: THIS_ID, dependsOn: LAKE_ID, fromMilestone: 'M1', toMilestone: null },
    ])
  })
})

describe('DependencyPicker server loop answer (D-09)', () => {
  const cycleBody = (opIndex: number) => ({
    error: 'Unprocessable Entity',
    message: 'Would create a loop: Data Lake (M3) → Customer Portal (M1) → Data Lake',
    code: 'CYCLE',
    errors: [
      { code: 'CYCLE', opIndex, message: 'Would create a loop: Data Lake (M3) → Customer Portal (M1) → Data Lake' },
    ],
  })

  it('shows a 422 CYCLE message under the row it names, not as the generic failure, and blocks a resend', async () => {
    stubFetch(422, cycleBody(0))
    renderPanel('edit', thisProject, [thisProject, lake])
    addBlocker('Data Lake')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    const message = await screen.findByText('Would create a loop: Data Lake (M3) → Customer Portal (M1) → Data Lake')
    expect(rowOf('Data Lake')).toContainElement(message)
    expect(message.closest('[role="alert"]')).not.toBeNull()
    expect(rowOf('Data Lake').className).toContain('border-danger')
    expect(screen.queryByText('Could not save the deliverable. Try again.')).toBeNull()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    // Changing the row clears the server's answer: it described the change set that was sent.
    fireEvent.change(within(rowOf('Data Lake')).getByLabelText('To milestone'), { target: { value: 'M2' } })
    expect(screen.queryByText(/Would create a loop/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  })

  it('shows it under the section when no row matches', async () => {
    stubFetch(422, cycleBody(9))
    renderPanel('edit', thisProject, [thisProject, lake])
    addBlocker('Data Lake')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    const message = await screen.findByText(/Would create a loop/)
    expect(rowOf('Data Lake')).not.toContainElement(message)
    expect(message.closest('section')).toHaveTextContent('Depends on')
    expect(message.closest('[role="alert"]')).not.toBeNull()
  })
})

// ---- Combobox keyboard and ARIA, empty states, Blocks list and overflow (UI-SPEC Dependency picker) --------------------

const comboboxEl = () => screen.getByRole('combobox', { name: 'Search deliverables' })
const optionNames = () =>
  within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)
const openCombobox = () => fireEvent.click(screen.getByRole('button', { name: 'Add dependency' }))

describe('DependencyPicker combobox', () => {
  const lakeside = makeProject({ id: id(104), name: 'Lakeside Pilot' })

  it('filters by case-insensitive substring and never offers the deliverable itself', () => {
    stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake, lakeside, billing])
    openCombobox()
    fireEvent.change(comboboxEl(), { target: { value: 'LAKE' } })
    expect(optionNames()).toEqual(['Data Lake', 'Lakeside Pilot'])
    fireEvent.change(comboboxEl(), { target: { value: 'portal' } })
    expect(screen.queryByRole('option', { name: 'Customer Portal' })).toBeNull()
  })

  it('shows at most 8 options and lets the listbox scroll', () => {
    stubFetch()
    const many = Array.from({ length: 12 }, (_, n) => makeProject({ id: id(300 + n), name: `Deliverable ${n + 1}` }))
    renderPanel('edit', thisProject, [thisProject, ...many])
    openCombobox()
    expect(optionNames()).toHaveLength(8)
    const listbox = screen.getByRole('listbox')
    expect(listbox.className).toContain('max-h-48')
    expect(listbox.className).toContain('overflow-y-auto')
  })

  it('exposes the combobox pattern: role, aria-expanded, aria-controls and aria-activedescendant on the first option', () => {
    stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake, billing])
    openCombobox()
    const combobox = comboboxEl()
    const listbox = screen.getByRole('listbox')
    expect(combobox).toHaveAttribute('aria-expanded', 'true')
    expect(combobox).toHaveAttribute('aria-controls', listbox.id)
    const first = within(listbox).getAllByRole('option')[0]
    expect(combobox).toHaveAttribute('aria-activedescendant', first.id)
    expect(first).toHaveAttribute('aria-selected', 'true')
    expect(first.className).toContain('bg-accent')
  })

  it('moves the highlight with ArrowDown and ArrowUp', () => {
    stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake, billing, lakeside])
    openCombobox()
    const options = () => within(screen.getByRole('listbox')).getAllByRole('option')
    fireEvent.keyDown(comboboxEl(), { key: 'ArrowDown' })
    expect(comboboxEl()).toHaveAttribute('aria-activedescendant', options()[1].id)
    fireEvent.keyDown(comboboxEl(), { key: 'ArrowDown' })
    expect(comboboxEl()).toHaveAttribute('aria-activedescendant', options()[2].id)
    fireEvent.keyDown(comboboxEl(), { key: 'ArrowUp' })
    expect(comboboxEl()).toHaveAttribute('aria-activedescendant', options()[1].id)
  })

  it('picks the highlighted option with Enter without submitting the panel, and keeps focus in the combobox', () => {
    const fetchMock = stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake, billing])
    openCombobox()
    fireEvent.keyDown(comboboxEl(), { key: 'ArrowDown' })
    const notSubmitted = fireEvent.keyDown(comboboxEl(), { key: 'Enter' })
    expect(notSubmitted).toBe(false) // default prevented: Enter must not submit the form
    expect(screen.getByRole('button', { name: 'Remove dependency on Billing' })).toBeInTheDocument()
    expect(document.activeElement).toBe(comboboxEl())
    expect(postedBodies(fetchMock)).toHaveLength(0)
  })

  it('closes the list on the first Escape and the combobox on the second, returning focus to Add dependency', () => {
    stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake])
    openCombobox()
    expect(fireEvent.keyDown(comboboxEl(), { key: 'Escape' })).toBe(false) // the panel must not see this Escape
    expect(comboboxEl()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(fireEvent.keyDown(comboboxEl(), { key: 'Escape' })).toBe(false)
    expect(screen.queryByRole('combobox', { name: 'Search deliverables' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add dependency' }))
  })

  it('reopens the list with ArrowDown after it was closed', () => {
    stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake])
    openCombobox()
    fireEvent.keyDown(comboboxEl(), { key: 'Escape' })
    expect(comboboxEl()).toHaveAttribute('aria-expanded', 'false')
    fireEvent.keyDown(comboboxEl(), { key: 'ArrowDown' })
    expect(comboboxEl()).toHaveAttribute('aria-expanded', 'true')
    expect(optionNames()).toEqual(['Data Lake'])
  })

  it('closes the combobox when focus leaves it', () => {
    stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake])
    openCombobox()
    fireEvent.blur(comboboxEl())
    expect(screen.queryByRole('combobox', { name: 'Search deliverables' })).toBeNull()
  })
})

describe('DependencyPicker empty states', () => {
  it('says so when nothing matches the query', () => {
    stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake])
    openCombobox()
    fireEvent.change(comboboxEl(), { target: { value: 'zzz' } })
    expect(within(screen.getByRole('listbox')).getByText('No deliverables match "zzz".')).toBeInTheDocument()
    expect(within(screen.getByRole('listbox')).queryAllByRole('option')).toHaveLength(0)
  })

  it('says so when the workspace has no other deliverable', () => {
    stubFetch()
    renderPanel('edit', thisProject, [thisProject])
    openCombobox()
    expect(
      within(screen.getByRole('listbox')).getByText('There are no other deliverables to depend on.'),
    ).toBeInTheDocument()
  })

  it('shows the empty copy while there are no rows, and removes it with the first row', () => {
    stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake])
    const copy = 'No dependencies. Use Add dependency to choose what blocks this deliverable.'
    expect(screen.getByText(copy)).toBeInTheDocument()
    addBlocker('Data Lake')
    expect(screen.queryByText(copy)).toBeNull()
  })
})

describe('Blocks (read only, edit mode)', () => {
  const helper = 'To change these, edit the deliverable that depends on this one.'

  it('lists the deliverables that depend on this one with the {this} ({from}) → {name} ({to}) summary', () => {
    stubFetch()
    const dependent = makeProject({
      id: id(401),
      name: 'Mobile App',
      dependencies: [{ task: 'Customer Portal', task_id: THIS_ID, from: 'M2' }],
    })
    const later = makeProject({
      id: id(402),
      name: 'Reporting',
      dependencies: [{ task: 'Customer Portal', task_id: THIS_ID, to: 'M3' }],
    })
    renderPanel('edit', thisProject, [thisProject, dependent, later, lake])
    const section = screen.getByRole('heading', { name: 'Blocks' }).closest('section') as HTMLElement
    expect(within(section).getByText('Customer Portal (M2) → Mobile App (M1)')).toBeInTheDocument()
    expect(within(section).getByText('Customer Portal (M3) → Reporting (M3)')).toBeInTheDocument()
    expect(within(section).queryByText('Nothing depends on this deliverable.')).toBeNull()
    expect(within(section).getByText(helper)).toBeInTheDocument()
    expect(within(section).queryByRole('button')).toBeNull()
    expect(within(section).queryByRole('combobox')).toBeNull()
  })

  it('says nothing depends on it, and still explains how to change that', () => {
    stubFetch()
    renderPanel('edit', thisProject, [thisProject, lake])
    const section = screen.getByRole('heading', { name: 'Blocks' }).closest('section') as HTMLElement
    expect(within(section).getByText('Nothing depends on this deliverable.')).toBeInTheDocument()
    expect(within(section).getByText(helper)).toBeInTheDocument()
  })

  it('is absent in add mode', () => {
    stubFetch()
    renderPanel('add', undefined, [lake])
    expect(screen.queryByRole('heading', { name: 'Blocks' })).toBeNull()
  })
})

describe('DependencyPicker long text and overflow', () => {
  it('truncates a 300-character blocker name to one line with the full name in title', () => {
    stubFetch()
    const longName = 'L'.repeat(300)
    const long = makeProject({ id: id(501), name: longName })
    renderPanel('edit', thisProject, [thisProject, long])
    addBlocker(longName)
    const name = within(rowOf(longName)).getByTitle(longName)
    expect(name.className).toContain('truncate')
    expect(name.textContent).toBe(longName)
  })

  it('scrolls the panel body with 30 rows while header and footer stay outside the scroll area', () => {
    stubFetch()
    const blockers = Array.from({ length: 30 }, (_, n) => makeProject({ id: id(600 + n), name: `Blocker ${n + 1}` }))
    const withMany = makeProject({
      ...thisProject,
      dependencies: blockers.map((b) => ({ task: b.name, task_id: b.id })),
    })
    renderPanel('edit', withMany, [withMany, ...blockers])
    expect(screen.getAllByRole('button', { name: /^Remove dependency on / })).toHaveLength(30)
    const body = screen.getByRole('heading', { name: 'Depends on' }).closest('.overflow-y-auto') as HTMLElement
    expect(body).not.toBeNull()
    expect(body).toContainElement(screen.getByRole('heading', { name: 'Blocks' }))
    expect(body).not.toContainElement(screen.getByRole('button', { name: 'Save changes' }))
    expect(body).not.toContainElement(screen.getByRole('button', { name: 'Close deliverable panel' }))
  })
})
