// The groups manager (D-02, D-05, D-14): an editor adds a group from the header and can pick it in the panel at once;
// rename, reorder and delete follow in the same dialog. The API is a stubbed fetch with a small in-memory "server", so
// the request bodies are what is asserted and the refetch after a change set shows the real result.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import DeliverablePanel from './DeliverablePanel'
import GroupsDialog from './GroupsDialog'
import { UndoToastProvider } from './UndoToast'
import SaasHeader from '../layout/SaasHeader'
import { Auth0TestProvider } from '../../test/auth0Stub'
import { useWorkspaceProjects } from '../../hooks/useWorkspace'
import type { ApiGroup, ApiProject, ApiWorkspaceWithProjects } from '../../api/client'

const WORKSPACE_ID = '00000000-0000-4000-8000-000000000001'
const GROUP_MOBILE = '00000000-0000-4000-8000-000000000202'
const NEW_GROUP_ID = '00000000-0000-4000-8000-000000000299'

const ME = { sub: 's', email: 'e', name: 'n', preferences: { theme: 'light' }, role: 'editor', orgId: 'o', orgs: [] }

function makePayload(groups: ApiGroup[], projects: ApiProject[] = []): ApiWorkspaceWithProjects {
  return {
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
    groups,
    projects,
  }
}

function answer(status: number, body: unknown) {
  return { ok: status < 400, status, statusText: String(status), json: async () => body }
}

interface Server {
  payload: ApiWorkspaceWithProjects
  /** The change sets posted so far, in order. */
  posts: { ops: Record<string, unknown>[]; expected: Record<string, number> }[]
}

/**
 * A stubbed API: /auth/me answers an editor, the snapshot answers `server.payload`, and a change set is recorded and
 * answered by `onPost` (default: a group.create adds the group to the snapshot and answers its inverse).
 */
function stubServer(
  server: Server,
  onPost?: (n: number, body: Server['posts'][number]) => { status: number; body: unknown } | undefined,
) {
  const fetchMock = vi.fn(async (url: unknown, init?: RequestInit) => {
    const path = String(url)
    if (path.endsWith('/auth/me')) return answer(200, ME)
    if (path.endsWith('/changesets') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Server['posts'][number]
      server.posts.push(body)
      const custom = onPost?.(server.posts.length, body)
      if (custom) return answer(custom.status, custom.body)
      const op = body.ops[0]
      if (op?.op === 'group.create') {
        server.payload = {
          ...server.payload,
          groups: [
            ...server.payload.groups,
            { id: NEW_GROUP_ID, name: String(op.name), position: server.payload.groups.length, version: 1 },
          ],
        }
        return answer(200, {
          changeSetId: 'c1',
          created: { g: NEW_GROUP_ID },
          versions: { [NEW_GROUP_ID]: 1 },
          inverse: { ops: [{ op: 'group.delete', id: NEW_GROUP_ID }], expected: { [NEW_GROUP_ID]: 1 } },
          warnings: [],
        })
      }
      return answer(200, { changeSetId: 'c1', created: {}, versions: {}, inverse: { ops: [], expected: {} }, warnings: [] })
    }
    if (/\/projects$/.test(path)) return answer(200, server.payload)
    return answer(404, { message: 'Not found' })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const changeSetPosts = (fetchMock: ReturnType<typeof stubServer>) =>
  fetchMock.mock.calls.filter(([url, init]) => String(url).endsWith('/changesets') && init?.method === 'POST')

// The page's wiring in miniature: the real header, the Groups dialog and the panel, all reading one query.
function Page() {
  const { data } = useWorkspaceProjects(WORKSPACE_ID)
  const [groupsOpen, setGroupsOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  if (!data) return <p>Loading</p>
  return (
    <>
      <SaasHeader
        workspaces={[{ id: WORKSPACE_ID, name: 'Acme', slug: 'acme' }]}
        workspacesLoading={false}
        workspaceId={WORKSPACE_ID}
        onWorkspaceChange={() => {}}
        onAddDeliverable={() => setAdding(true)}
        onAddGroup={() => setGroupsOpen(true)}
      />
      <GroupsDialog open={groupsOpen} payload={data} workspaceId={WORKSPACE_ID} onClose={() => setGroupsOpen(false)} />
      <DeliverablePanel
        open={adding}
        mode="add"
        payload={data}
        workspaceId={WORKSPACE_ID}
        onClose={() => setAdding(false)}
      />
    </>
  )
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <Auth0TestProvider>
      <QueryClientProvider client={client}>
        <UndoToastProvider>
          <Page />
        </UndoToastProvider>
      </QueryClientProvider>
    </Auth0TestProvider>,
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const groupsDialog = () => screen.getByRole('dialog', { name: /^Groups \(/ })

describe('GroupsDialog tracer: add a group from the header', () => {
  it('posts one group.create with expected {}, shows the toast, and the new group is then a Group option in the panel', async () => {
    const server: Server = {
      payload: makePayload([{ id: GROUP_MOBILE, name: 'Mobile', position: 0, version: 1 }]),
      posts: [],
    }
    const fetchMock = stubServer(server)
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Add group' }))
    const dialog = groupsDialog()
    expect(dialog).toHaveAttribute('open')
    const field = within(dialog).getByLabelText('New group name')
    expect(field).toHaveFocus()
    expect(field).toHaveAttribute('placeholder', 'e.g. Platform')
    expect(within(dialog).getByRole('heading', { name: 'Groups (1)' })).toBeInTheDocument()

    fireEvent.change(field, { target: { value: 'Platform' } })
    fireEvent.submit(field.closest('form') as HTMLFormElement)

    await waitFor(() => expect(changeSetPosts(fetchMock)).toHaveLength(1))
    expect(JSON.parse(String(changeSetPosts(fetchMock)[0][1]?.body))).toEqual({
      ops: [{ op: 'group.create', ref: 'g', name: 'Platform' }],
      expected: {},
    })

    // The toast confirms the add; the dialog stays open, empties the field and lists the group after the refetch.
    expect(await screen.findByText('Added group Platform.')).toBeInTheDocument()
    expect(groupsDialog()).toHaveAttribute('open')
    await waitFor(() => expect(within(groupsDialog()).getByRole('heading', { name: 'Groups (2)' })).toBeInTheDocument())
    expect(within(groupsDialog()).getByText('Platform')).toBeInTheDocument()
    expect(within(groupsDialog()).getByLabelText('New group name')).toHaveValue('')

    // Close the dialog, open the panel in add mode: the refetched payload carries the new group as an option.
    fireEvent.click(within(groupsDialog()).getByRole('button', { name: 'Close groups dialog' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add deliverable' }))
    const select = (await screen.findByLabelText('Group')) as HTMLSelectElement
    expect([...select.options].map((o) => o.textContent)).toEqual(['No group', 'Mobile', 'Platform'])
  })

  it('offers Add group in the header to an editor', async () => {
    const server: Server = { payload: makePayload([]), posts: [] }
    stubServer(server)
    renderPage()
    expect(await screen.findByRole('button', { name: 'Add group' })).toBeEnabled()
  })

  it('shows the empty copy with no groups and keeps the add row usable', async () => {
    const server: Server = { payload: makePayload([]), posts: [] }
    stubServer(server)
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Add group' }))
    const dialog = groupsDialog()
    expect(within(dialog).getByRole('heading', { name: 'Groups (0)' })).toBeInTheDocument()
    expect(
      within(dialog).getByText('No groups yet. Add one above, then choose it when you edit a deliverable.'),
    ).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Add group' })).toBeEnabled()
  })
})
