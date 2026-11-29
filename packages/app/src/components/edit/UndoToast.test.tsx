// The undo toast (D-12, D-13, EDIT-06): after a panel save the toast offers Undo, and Undo posts exactly the inverse the
// API returned through the same change-set endpoint. The API is a stubbed fetch, so the request bodies are what is
// asserted.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import DeliverablePanel from './DeliverablePanel'
import { UndoToastProvider } from './UndoToast'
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

const payload: ApiWorkspaceWithProjects = {
  workspace: {
    id: WORKSPACE_ID,
    name: 'Acme',
    slug: 'acme',
    workflow_definition: [
      { type: 'state', key: 'S1', short: 'Build', title: 'Build' },
      { type: 'milestone', key: 'A1', short: 'A1', title: 'Dev Complete' },
    ],
    entity_labels: {},
    dashboard_text: {},
    settings: {},
  },
  groups: [],
  projects: [project],
}

// What the API answers to the rename: the change set that restores the old name, against the version the rename made.
const INVERSE = {
  ops: [{ op: 'task.update', id: PROJECT_ID, patch: { name: 'Customer Portal' } }],
  expected: { [PROJECT_ID]: 8 },
}
const SAVED = { changeSetId: 'c1', created: {}, versions: { [PROJECT_ID]: 8 }, inverse: INVERSE, warnings: [] }
const UNDONE = { changeSetId: 'c2', created: {}, versions: { [PROJECT_ID]: 9 }, inverse: { ops: [], expected: {} }, warnings: [] }

function answer(status: number, body: unknown) {
  return { ok: status < 400, status, statusText: String(status), json: async () => body }
}

// The change-set POST answers from `post(n)` (n counts from 1); the snapshot GET answers with the payload.
function stubApi(post: (n: number) => { status: number; body: unknown }) {
  let posts = 0
  const fetchMock = vi.fn(async (url: unknown, init?: RequestInit) => {
    if (String(url).endsWith('/changesets') && init?.method === 'POST') {
      const { status, body } = post(++posts)
      return answer(status, body)
    }
    if (String(url).endsWith('/projects')) return answer(200, payload)
    return answer(404, { message: 'Not found' })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const postBodies = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls
    .filter(([url, init]) => String(url).endsWith('/changesets') && init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init?.body)))

function Harness() {
  const [open, setOpen] = useState(true)
  return (
    <DeliverablePanel
      open={open}
      mode="edit"
      project={project}
      payload={payload}
      workspaceId={WORKSPACE_ID}
      onClose={() => setOpen(false)}
    />
  )
}

function renderPanelWithToast() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const view = render(
    <Auth0TestProvider>
      <QueryClientProvider client={client}>
        <UndoToastProvider>
          <Harness />
        </UndoToastProvider>
      </QueryClientProvider>
    </Auth0TestProvider>,
  )
  return { ...view, client }
}

function saveRename() {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Customer Portal v2' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('UndoToast after a panel save (tracer)', () => {
  it('shows Saved {name}. with an Undo button outside the Lite area, shown through the Popover API', async () => {
    stubApi(() => ({ status: 200, body: SAVED }))
    renderPanelWithToast()
    saveRename()

    const toast = await screen.findByRole('status')
    expect(toast).toHaveTextContent('Saved Customer Portal v2.')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dismiss message' })).toBeInTheDocument()
    const host = toast.closest('[popover]') as HTMLElement
    expect(host).toHaveAttribute('popover', 'manual')
    expect(host.parentElement).toBe(document.body)
    expect(host).toHaveAttribute('data-popover-open', 'true')
  })

  it('Undo posts exactly the inverse the API returned, then reads Change undone. with no Undo button', async () => {
    const fetchMock = stubApi((n) => ({ status: 200, body: n === 1 ? SAVED : UNDONE }))
    renderPanelWithToast()
    saveRename()

    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Change undone.'))
    const bodies = postBodies(fetchMock)
    expect(bodies).toHaveLength(2)
    expect(bodies[1]).toEqual(INVERSE)
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
  })

  it('confirms an add with Added {name}.', async () => {
    stubApi(() => ({ status: 200, body: SAVED }))
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <Auth0TestProvider>
        <QueryClientProvider client={client}>
          <UndoToastProvider>
            <DeliverablePanel open mode="add" payload={payload} workspaceId={WORKSPACE_ID} onClose={() => {}} />
          </UndoToastProvider>
        </QueryClientProvider>
      </Auth0TestProvider>,
    )
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Billing' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add deliverable' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Added Billing.')
  })
})
