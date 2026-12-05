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
