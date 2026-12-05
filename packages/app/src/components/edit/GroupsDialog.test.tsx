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
// The source as text, for the banned-utility check below (Vite's ?raw import; the app has no node types).
import dialogSource from './GroupsDialog.tsx?raw'
import { Auth0TestProvider } from '../../test/auth0Stub'
import { useWorkspaceProjects } from '../../hooks/useWorkspace'
import type { ApiGroup, ApiProject, ApiWorkspaceWithProjects } from '../../api/client'

const WORKSPACE_ID = '00000000-0000-4000-8000-000000000001'
const GROUP_PLATFORM = '00000000-0000-4000-8000-000000000201'
const GROUP_MOBILE = '00000000-0000-4000-8000-000000000202'
const GROUP_DATA = '00000000-0000-4000-8000-000000000203'
const NEW_GROUP_ID = '00000000-0000-4000-8000-000000000299'

const ME = { sub: 's', email: 'e', name: 'n', preferences: { theme: 'light' }, role: 'editor', orgId: 'o', orgs: [] }

function makeProject(id: string, name: string, groupId: string | null): ApiProject {
  return {
    id,
    name,
    group_id: groupId,
    group_name: null,
    version: 1,
    at_risk: false,
    descoped: false,
    show_in_timeline: true,
    tags: [],
    external_link: null,
    display_order: 0,
    milestones: {},
    dependencies: [],
  }
}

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
        onImport={() => {}}
        onShowAll={() => {}}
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

// ---------------------------------------------------------------------------------------------------------------
// Rename, reorder and delete (EDIT-02, D-14). Three groups in display order, with 3, 1 and 0 deliverables, and the
// versions 3, 2 and 1 so a posted `expected` can only come from the loaded rows.
// ---------------------------------------------------------------------------------------------------------------

const projects = [
  makeProject('00000000-0000-4000-8000-000000000301', 'Billing', GROUP_PLATFORM),
  makeProject('00000000-0000-4000-8000-000000000302', 'Auth', GROUP_PLATFORM),
  makeProject('00000000-0000-4000-8000-000000000303', 'Search', GROUP_PLATFORM),
  makeProject('00000000-0000-4000-8000-000000000304', 'Mobile App', GROUP_MOBILE),
  makeProject('00000000-0000-4000-8000-000000000305', 'Loose', null),
]
const threeGroups: ApiGroup[] = [
  { id: GROUP_PLATFORM, name: 'Platform', position: 0, version: 3 },
  { id: GROUP_MOBILE, name: 'Mobile', position: 1, version: 2 },
  { id: GROUP_DATA, name: 'Data', position: 2, version: 1 },
]

const INVERSE = { ops: [{ op: 'group.rename', id: GROUP_PLATFORM, name: 'Platform' }], expected: { [GROUP_PLATFORM]: 4 } }
const OK_RESULT = { changeSetId: 'c2', created: {}, versions: {}, inverse: INVERSE, warnings: [] }

function DialogPage({ onClose }: { onClose?: () => void }) {
  const { data } = useWorkspaceProjects(WORKSPACE_ID)
  if (!data) return <p>Loading</p>
  return <GroupsDialog open payload={data} workspaceId={WORKSPACE_ID} onClose={onClose ?? (() => {})} />
}

function renderDialog(onPost: Parameters<typeof stubServer>[1], options: { onClose?: () => void } = {}) {
  const server: Server = { payload: makePayload(threeGroups, projects), posts: [] }
  const fetchMock = stubServer(server, onPost)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const view = render(
    <Auth0TestProvider>
      <QueryClientProvider client={client}>
        <UndoToastProvider>
          <DialogPage onClose={options.onClose} />
        </UndoToastProvider>
      </QueryClientProvider>
    </Auth0TestProvider>,
  )
  return { ...view, server, fetchMock }
}

const lastBody = (fetchMock: ReturnType<typeof stubServer>) => {
  const posts = changeSetPosts(fetchMock)
  return JSON.parse(String(posts[posts.length - 1][1]?.body))
}
const ok = () => ({ status: 200, body: OK_RESULT })

describe('GroupsDialog rows', () => {
  it('lists the groups in display order with their member counts', async () => {
    renderDialog(ok)
    const dialog = await screen.findByRole('dialog', { name: 'Groups (3)' })
    const rows = within(dialog).getAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Platform'),
      expect.stringContaining('Mobile'),
      expect.stringContaining('Data'),
    ])
    expect(within(rows[0]).getByText('3 deliverables')).toBeInTheDocument()
    expect(within(rows[1]).getByText('1 deliverable')).toBeInTheDocument()
    expect(within(rows[2]).getByText('No deliverables')).toBeInTheDocument()
  })

  it('truncates a 300-character name to one line and keeps the full text in title', async () => {
    const longName = 'L'.repeat(300)
    const server: Server = {
      payload: makePayload([{ id: GROUP_PLATFORM, name: longName, position: 0, version: 1 }]),
      posts: [],
    }
    stubServer(server)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <Auth0TestProvider>
        <QueryClientProvider client={client}>
          <DialogPage />
        </QueryClientProvider>
      </Auth0TestProvider>,
    )
    const name = await screen.findByText(longName)
    expect(name).toHaveAttribute('title', longName)
    expect(name.className).toMatch(/\btruncate\b/)
  })

  it('scrolls the list inside the dialog while the header and the add row stay fixed', async () => {
    renderDialog(ok)
    const dialog = await screen.findByRole('dialog', { name: 'Groups (3)' })
    const list = within(dialog).getByRole('list')
    expect(list.className).toMatch(/\boverflow-y-auto\b/)
    expect(dialog.firstElementChild?.className).toMatch(/max-h-\[80vh\]/)
  })
})

describe('GroupsDialog rename', () => {
  async function startRename(name = 'Platform') {
    fireEvent.click(await screen.findByRole('button', { name: `Rename ${name}` }))
    return screen.getByRole('textbox', { name: 'Group name' }) as HTMLInputElement
  }

  it('swaps the name for a focused Group name field and posts group.rename with the loaded version on Save name', async () => {
    const { fetchMock } = renderDialog(ok)
    const field = await startRename()
    expect(field).toHaveFocus()
    expect(field).toHaveValue('Platform')
    fireEvent.change(field, { target: { value: 'Core' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    await waitFor(() => expect(changeSetPosts(fetchMock)).toHaveLength(1))
    expect(lastBody(fetchMock)).toEqual({
      ops: [{ op: 'group.rename', id: GROUP_PLATFORM, name: 'Core' }],
      expected: { [GROUP_PLATFORM]: 3 },
    })
    expect(await screen.findByText('Renamed group to Core.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Group name' })).toBeNull())
  })

  it('saves on Enter', async () => {
    const { fetchMock } = renderDialog(ok)
    const field = await startRename('Mobile')
    fireEvent.change(field, { target: { value: 'Apps' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(changeSetPosts(fetchMock)).toHaveLength(1))
    expect(lastBody(fetchMock)).toEqual({
      ops: [{ op: 'group.rename', id: GROUP_MOBILE, name: 'Apps' }],
      expected: { [GROUP_MOBILE]: 2 },
    })
  })

  it('keeps the name on Escape and on Keep name, posts nothing and leaves the dialog open', async () => {
    const onClose = vi.fn()
    const { fetchMock } = renderDialog(ok, { onClose })
    const field = await startRename()
    fireEvent.change(field, { target: { value: 'Core' } })
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(screen.queryByRole('textbox', { name: 'Group name' })).toBeNull()
    expect(screen.getByText('Platform')).toBeInTheDocument()

    const again = await startRename()
    expect(again).toHaveValue('Platform')
    fireEvent.change(again, { target: { value: 'Core' } })
    fireEvent.click(screen.getByRole('button', { name: 'Keep name' }))
    expect(screen.queryByRole('textbox', { name: 'Group name' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Rename Platform' })).toBeInTheDocument()

    expect(changeSetPosts(fetchMock)).toHaveLength(0)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('shows "Enter a group name." for an empty name and posts nothing', async () => {
    const { fetchMock } = renderDialog(ok)
    const field = await startRename()
    fireEvent.change(field, { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(screen.getByText('Enter a group name.')).toBeInTheDocument()
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(changeSetPosts(fetchMock)).toHaveLength(0)
  })

  it('shows the duplicate message for a name another group has, ignoring case, and posts nothing', async () => {
    const { fetchMock } = renderDialog(ok)
    const field = await startRename()
    fireEvent.change(field, { target: { value: 'mobile' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(screen.getByText('A group named "mobile" already exists.')).toBeInTheDocument()
    expect(changeSetPosts(fetchMock)).toHaveLength(0)
  })

  it('lets a group change only the case of its own name', async () => {
    const { fetchMock } = renderDialog(ok)
    const field = await startRename()
    fireEvent.change(field, { target: { value: 'PLATFORM' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    await waitFor(() => expect(changeSetPosts(fetchMock)).toHaveLength(1))
    expect(lastBody(fetchMock).ops).toEqual([{ op: 'group.rename', id: GROUP_PLATFORM, name: 'PLATFORM' }])
  })
})

describe('GroupsDialog reorder', () => {
  it('moves a group up one position as one change set with the loaded version, and says so', async () => {
    const { fetchMock } = renderDialog(ok)
    fireEvent.click(await screen.findByRole('button', { name: 'Move Mobile up' }))
    await waitFor(() => expect(changeSetPosts(fetchMock)).toHaveLength(1))
    expect(lastBody(fetchMock)).toEqual({
      ops: [{ op: 'group.move', id: GROUP_MOBILE, toIndex: 0 }],
      expected: { [GROUP_MOBILE]: 2 },
    })
    expect(await screen.findByText('Moved group Mobile.')).toBeInTheDocument()
  })

  it('moves a group down one position', async () => {
    const { fetchMock } = renderDialog(ok)
    fireEvent.click(await screen.findByRole('button', { name: 'Move Mobile down' }))
    await waitFor(() => expect(changeSetPosts(fetchMock)).toHaveLength(1))
    expect(lastBody(fetchMock).ops).toEqual([{ op: 'group.move', id: GROUP_MOBILE, toIndex: 2 }])
  })

  it('disables Move up on the first row and Move down on the last row', async () => {
    renderDialog(ok)
    expect(await screen.findByRole('button', { name: 'Move Platform up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Platform down' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Move Data down' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Data up' })).toBeEnabled()
  })
})

describe('GroupsDialog delete (D-14)', () => {
  async function askDelete(name: string) {
    fireEvent.click(await screen.findByRole('button', { name: `Delete group ${name}` }))
    return screen.getByRole('dialog', { name: 'Delete group' })
  }

  it('asks with the member count, singular, and empty variants, and "Keep group" has focus', async () => {
    renderDialog(ok)
    let confirm = await askDelete('Platform')
    expect(within(confirm).getByText('Delete Platform? 3 deliverables will become ungrouped. You can undo this for 10 seconds.')).toBeInTheDocument()
    expect(within(confirm).getByRole('button', { name: 'Keep group' })).toHaveFocus()
    fireEvent.click(within(confirm).getByRole('button', { name: 'Keep group' }))
    expect(screen.queryByRole('dialog', { name: 'Delete group' })).toBeNull()

    confirm = await askDelete('Mobile')
    expect(within(confirm).getByText('Delete Mobile? 1 deliverable will become ungrouped. You can undo this for 10 seconds.')).toBeInTheDocument()
    fireEvent.click(within(confirm).getByRole('button', { name: 'Keep group' }))

    confirm = await askDelete('Data')
    expect(within(confirm).getByText('Delete Data? It has no deliverables.')).toBeInTheDocument()
  })

  it('posts group.delete with the loaded version on confirm, says Deleted group, and Undo posts the returned inverse unchanged', async () => {
    const inverse = {
      ops: [
        { op: 'group.create', ref: 'r1', name: 'Platform', position: 0, nonFilterable: false },
        { op: 'task.update', id: projects[0].id, patch: { group: 'r1' } },
      ],
      expected: { [projects[0].id]: 2 },
    }
    const { fetchMock } = renderDialog((n) =>
      n === 1 ? { status: 200, body: { ...OK_RESULT, inverse } } : { status: 200, body: OK_RESULT },
    )
    const confirm = await askDelete('Platform')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete group' }))
    await waitFor(() => expect(changeSetPosts(fetchMock)).toHaveLength(1))
    expect(lastBody(fetchMock)).toEqual({
      ops: [{ op: 'group.delete', id: GROUP_PLATFORM }],
      expected: { [GROUP_PLATFORM]: 3 },
    })
    expect(await screen.findByText('Deleted group Platform.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete group' })).toBeNull())
    // The groups dialog stays open behind the confirm.
    expect(screen.getByRole('dialog', { name: /^Groups \(/ })).toHaveAttribute('open')

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(changeSetPosts(fetchMock)).toHaveLength(2))
    expect(lastBody(fetchMock)).toEqual(inverse)
  })

  it('keeps the confirm open with "Could not delete the group. Try again." when the delete fails', async () => {
    const { fetchMock } = renderDialog(() => ({ status: 500, body: { message: 'Database unavailable' } }))
    const confirm = await askDelete('Data')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete group' }))
    expect(await within(confirm).findByText('Could not delete the group. Try again.')).toBeInTheDocument()
    expect(changeSetPosts(fetchMock)).toHaveLength(1)
    expect(screen.getByRole('dialog', { name: 'Delete group' })).toBeInTheDocument()
  })
})

describe('GroupsDialog failures', () => {
  it('shows the conflict banner with Refresh on a 409 CONFLICT, and Refresh reloads the snapshot', async () => {
    const { fetchMock } = renderDialog(() => ({
      status: 409,
      body: { error: 'Conflict', code: 'CONFLICT', message: 'Someone else changed this roadmap since you loaded it. Reload to see their changes.' },
    }))
    fireEvent.click(await screen.findByRole('button', { name: 'Move Mobile up' }))
    const banner = await screen.findByRole('alert')
    expect(within(banner).getByText('Someone else changed this group. Refresh to see their version.')).toBeInTheDocument()
    const snapshotReads = () => fetchMock.mock.calls.filter(([url]) => /\/projects$/.test(String(url))).length
    const before = snapshotReads()
    fireEvent.click(within(banner).getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(snapshotReads()).toBeGreaterThan(before))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('shows the generic failure and the API message in a role=alert for any other failure', async () => {
    renderDialog(() => ({ status: 500, body: { message: 'Database unavailable' } }))
    fireEvent.click(await screen.findByRole('button', { name: 'Move Mobile up' }))
    const banner = await screen.findByRole('alert')
    expect(within(banner).getByText('Could not update groups. Try again.')).toBeInTheDocument()
    expect(within(banner).getByText('Database unavailable')).toBeInTheDocument()
    expect(within(banner).queryByRole('button', { name: 'Refresh' })).toBeNull()
  })

  it('shows the duplicate message when the add name matches a group, ignoring case, and posts nothing', async () => {
    const { fetchMock } = renderDialog(ok)
    const dialog = await screen.findByRole('dialog', { name: 'Groups (3)' })
    const field = within(dialog).getByLabelText('New group name')
    fireEvent.change(field, { target: { value: ' platform ' } })
    fireEvent.submit(field.closest('form') as HTMLFormElement)
    expect(within(dialog).getByText('A group named "platform" already exists.')).toBeInTheDocument()
    expect(changeSetPosts(fetchMock)).toHaveLength(0)
  })

  it('shows "Enter a group name." when Add group is pressed with an empty field', async () => {
    const { fetchMock } = renderDialog(ok)
    const dialog = await screen.findByRole('dialog', { name: 'Groups (3)' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add group' }))
    expect(within(dialog).getByText('Enter a group name.')).toBeInTheDocument()
    expect(changeSetPosts(fetchMock)).toHaveLength(0)
  })
})

describe('GroupsDialog styling', () => {
  it('uses only the UI-SPEC scale (text 12/14/18, weights 400/600, spacing 1/2/4/6)', () => {
    const banned = /\btext-(xs|sm|base|lg)\b|\bfont-(medium|bold|normal|semibold)\b|\bpx-(3|5)\b|\bpy-(1\.5|3)\b|\bgap-(5|sm|lg)\b/
    expect(dialogSource.match(banned)).toBeNull()
  })
})
