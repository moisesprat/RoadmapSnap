// The deliverable side panel (D-01, D-03): a rename saves as one change set with the loaded version, Discard changes
// sends nothing, and add mode posts task.create. The API is a stubbed fetch, so the request body is what is asserted.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import DeliverablePanel from './DeliverablePanel'
import { Auth0TestProvider } from '../../test/auth0Stub'
import type { ApiProject, ApiWorkspaceWithProjects } from '../../api/client'

const WORKSPACE_ID = '00000000-0000-4000-8000-000000000001'
const PROJECT_ID = '00000000-0000-4000-8000-000000000101'

const project: ApiProject = {
  id: PROJECT_ID,
  name: 'Customer Portal',
  group_id: null,
  group_name: null,
  version: 7,
  at_risk: false,
  descoped: false,
  show_in_timeline: true,
  tags: [],
  external_link: null,
  display_order: 0,
  milestones: { A1: '2026-03-10' },
  dependencies: [],
}

// Three milestones around a state, so rows list the milestones only and in workflow order.
const payload: ApiWorkspaceWithProjects = {
  workspace: {
    id: WORKSPACE_ID,
    name: 'Acme',
    slug: 'acme',
    workflow_definition: [
      { type: 'state', key: 'S1', short: 'Build', title: 'Build' },
      { type: 'milestone', key: 'A1', short: 'A1', title: 'Dev Complete' },
      { type: 'milestone', key: 'A2', short: 'A2', title: 'UAT Complete' },
      { type: 'milestone', key: 'A3', short: 'A3', title: 'Go Live' },
    ],
    entity_labels: {},
    dashboard_text: {},
    settings: {},
  },
  groups: [],
  projects: [project],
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

// The page owns `open`; this mirrors it so a successful save closes the dialog as it does in the app.
function Harness({ mode, focusKey }: { mode: 'edit' | 'add'; focusKey?: string }) {
  const [open, setOpen] = useState(true)
  return (
    <DeliverablePanel
      open={open}
      mode={mode}
      project={mode === 'edit' ? project : undefined}
      payload={payload}
      focusKey={focusKey}
      workspaceId={WORKSPACE_ID}
      onClose={() => setOpen(false)}
    />
  )
}

function renderPanel(mode: 'edit' | 'add', focusKey?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <Auth0TestProvider>
      <QueryClientProvider client={client}>
        <Harness mode={mode} focusKey={focusKey} />
      </QueryClientProvider>
    </Auth0TestProvider>,
  )
}

const postsTo = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls.filter(([url, init]) => String(url).endsWith('/changesets') && init?.method === 'POST')

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('DeliverablePanel edit mode', () => {
  it('shows the edit title, the loaded name and the submit label', () => {
    stubFetch()
    renderPanel('edit')
    expect(screen.getByRole('heading', { name: 'Edit deliverable' })).toBeInTheDocument()
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Customer Portal')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close deliverable panel' })).toBeInTheDocument()
  })

  it('saves a rename as one task.update change set with the loaded version, then closes', async () => {
    const fetchMock = stubFetch()
    const { container } = renderPanel('edit')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  Customer Portal v2 ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(postsTo(fetchMock)).toHaveLength(1))
    const [url, init] = postsTo(fetchMock)[0]
    expect(String(url)).toBe(`/api/v1/workspaces/${WORKSPACE_ID}/changesets`)
    expect(JSON.parse(String(init?.body))).toEqual({
      ops: [{ op: 'task.update', id: PROJECT_ID, patch: { name: 'Customer Portal v2' } }],
      expected: { [PROJECT_ID]: 7 },
    })
    await waitFor(() => expect(container.querySelector('dialog')?.hasAttribute('open')).toBe(false))
  })

  it('Discard changes sends nothing and closes', async () => {
    const fetchMock = stubFetch()
    const { container } = renderPanel('edit')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Something else' } })
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    await waitFor(() => expect(container.querySelector('dialog')?.hasAttribute('open')).toBe(false))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends no change set when the name did not change', async () => {
    const fetchMock = stubFetch()
    const { container } = renderPanel('edit')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(container.querySelector('dialog')?.hasAttribute('open')).toBe(false))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('disables Save while the name is empty', () => {
    stubFetch()
    renderPanel('edit')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '   ' } })
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  })

  it('stays open and shows the API message when the save fails', async () => {
    const fetchMock = stubFetch(409, { message: 'Changed by someone else', code: 'CONFLICT' })
    const { container } = renderPanel('edit')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Renamed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Changed by someone else')
    expect(postsTo(fetchMock)).toHaveLength(1)
    expect(container.querySelector('dialog')?.hasAttribute('open')).toBe(true)
  })
})

describe('DeliverablePanel add mode', () => {
  it('reads Add deliverable and posts task.create with ref "new", no group and an empty expected map', async () => {
    const fetchMock = stubFetch()
    const { container } = renderPanel('add')
    expect(screen.getByRole('heading', { name: 'Add deliverable' })).toBeInTheDocument()
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('')
    expect(screen.getByRole('button', { name: 'Add deliverable' })).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Billing ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add deliverable' }))

    await waitFor(() => expect(postsTo(fetchMock)).toHaveLength(1))
    expect(JSON.parse(String(postsTo(fetchMock)[0][1]?.body))).toEqual({
      ops: [{ op: 'task.create', ref: 'new', name: 'Billing', group: null }],
      expected: {},
    })
    await waitFor(() => expect(container.querySelector('dialog')?.hasAttribute('open')).toBe(false))
  })
})

describe('DeliverablePanel milestones (EDIT-03, D-07)', () => {
  const dateInput = (label: string) => screen.getByLabelText(label) as HTMLInputElement
  const bodyOf = (fetchMock: ReturnType<typeof stubFetch>) => JSON.parse(String(postsTo(fetchMock)[0][1]?.body))

  it('lists one row per workflow milestone in order, labelled with title and key, with the hint', () => {
    stubFetch()
    renderPanel('edit')
    expect(screen.getByRole('heading', { name: 'Milestones' })).toBeInTheDocument()
    expect(screen.getByText('Leave a date empty if none is planned.')).toBeInTheDocument()
    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="date"]'))
    expect(inputs.map((el) => el.value)).toEqual(['2026-03-10', '', ''])
    expect(inputs.every((el) => el.min === '2000-01-01' && el.max === '2100-12-31')).toBe(true)
    expect(dateInput('Dev Complete (A1)')).toBe(inputs[0])
    expect(dateInput('UAT Complete (A2)')).toBe(inputs[1])
    expect(dateInput('Go Live (A3)')).toBe(inputs[2])
  })

  it('shows Clear date only on a row that has a date', () => {
    stubFetch()
    renderPanel('edit')
    expect(screen.getByRole('button', { name: 'Clear Dev Complete date' })).toHaveTextContent('Clear date')
    expect(screen.queryByRole('button', { name: 'Clear UAT Complete date' })).toBeNull()
  })

  it('warns, without blocking Save, when a date is earlier than the previous milestone, and posts only milestone.set', async () => {
    const fetchMock = stubFetch()
    renderPanel('edit')
    fireEvent.change(dateInput('UAT Complete (A2)'), { target: { value: '2026-02-01' } })

    expect(screen.getByRole('status')).toHaveTextContent('Earlier than Dev Complete (A1). This is allowed.')
    const save = screen.getByRole('button', { name: 'Save changes' })
    expect(save).toBeEnabled()
    fireEvent.click(save)

    await waitFor(() => expect(postsTo(fetchMock)).toHaveLength(1))
    expect(bodyOf(fetchMock)).toEqual({
      ops: [{ op: 'milestone.set', task: PROJECT_ID, key: 'A2', date: '2026-02-01' }],
      expected: { [PROJECT_ID]: 7 },
    })
  })

  it('compares only against the previous milestone that has a date', () => {
    stubFetch()
    renderPanel('edit')
    // A2 is empty, so Go Live is compared with Dev Complete.
    fireEvent.change(dateInput('Go Live (A3)'), { target: { value: '2026-01-01' } })
    expect(screen.getByRole('status')).toHaveTextContent('Earlier than Dev Complete (A1). This is allowed.')
    // A later date is in order and warns about nothing.
    fireEvent.change(dateInput('Go Live (A3)'), { target: { value: '2026-09-01' } })
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('blocks Save on a year outside 2000..2100 and points the button at the error text', () => {
    stubFetch()
    renderPanel('edit')
    fireEvent.change(dateInput('Go Live (A3)'), { target: { value: '2205-01-01' } })
    const message = screen.getByText('Enter a date between 2000 and 2100.')
    expect(dateInput('Go Live (A3)')).toHaveAttribute('aria-invalid', 'true')
    expect(dateInput('Go Live (A3)').getAttribute('aria-describedby')).toBe(message.id)
    const save = screen.getByRole('button', { name: 'Save changes' })
    expect(save).toBeDisabled()
    expect(save.getAttribute('aria-describedby')).toBe(message.id)
  })

  it('Clear date posts the milestone with a null date and the loaded version', async () => {
    const fetchMock = stubFetch()
    renderPanel('edit')
    fireEvent.click(screen.getByRole('button', { name: 'Clear Dev Complete date' }))
    expect(dateInput('Dev Complete (A1)').value).toBe('')
    expect(screen.queryByRole('button', { name: 'Clear Dev Complete date' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(postsTo(fetchMock)).toHaveLength(1))
    expect(bodyOf(fetchMock)).toEqual({
      ops: [{ op: 'milestone.set', task: PROJECT_ID, key: 'A1', date: null }],
      expected: { [PROJECT_ID]: 7 },
    })
  })

  it('focuses the milestone date input named by focusKey instead of Name', () => {
    stubFetch()
    renderPanel('edit', 'A2')
    expect(document.activeElement).toBe(dateInput('UAT Complete (A2)'))
  })

  it('focuses Name when opened without a focusKey', () => {
    stubFetch()
    renderPanel('edit')
    expect(document.activeElement).toBe(screen.getByLabelText('Name'))
  })
})
