// The deliverable side panel (D-01, D-03): a rename saves as one change set with the loaded version, Discard changes
// sends nothing, and add mode posts task.create. The API is a stubbed fetch, so the request body is what is asserted.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import DeliverablePanel from './DeliverablePanel'
import { UndoToastProvider } from './UndoToast'
import { ADD_DELIVERABLE_ID } from '../layout/chromeClasses'
// The sources as text, for the banned-utility check below (Vite's ?raw import; the app has no node types).
import panelSource from './DeliverablePanel.tsx?raw'
import draftSource from './deliverableDraft.ts?raw'
import pickerSource from './DependencyPicker.tsx?raw'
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

// Another deliverable (its name is taken) and two groups, so the Group select and the duplicate-name rule have data.
const GROUP_PLATFORM = '00000000-0000-4000-8000-000000000201'
const GROUP_MOBILE = '00000000-0000-4000-8000-000000000202'
const otherProject: ApiProject = {
  ...project,
  id: '00000000-0000-4000-8000-000000000102',
  name: 'Billing',
  version: 3,
  milestones: {},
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
  groups: [
    { id: GROUP_MOBILE, name: 'Mobile', position: 1, version: 1 },
    { id: GROUP_PLATFORM, name: 'Platform', position: 0, version: 1 },
  ],
  projects: [project, otherProject],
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
interface PanelOptions {
  focusKey?: string
  project?: ApiProject
  payload?: ApiWorkspaceWithProjects
  /** Wraps the panel in the undo toast provider, as the page does. */
  toast?: boolean
  /** Renders the header's Add deliverable button next to the panel, for the focus-return check. */
  header?: boolean
}

function Harness({ mode, focusKey, ...rest }: { mode: 'edit' | 'add' } & PanelOptions) {
  const [open, setOpen] = useState(true)
  return (
    <DeliverablePanel
      open={open}
      mode={mode}
      project={mode === 'edit' ? (rest.project ?? project) : undefined}
      payload={rest.payload ?? payload}
      focusKey={focusKey}
      workspaceId={WORKSPACE_ID}
      onClose={() => setOpen(false)}
    />
  )
}

function renderPanel(mode: 'edit' | 'add', options: PanelOptions | string = {}) {
  const opts = typeof options === 'string' ? { focusKey: options } : options
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const harness = (
    <>
      {opts.header && (
        <button id={ADD_DELIVERABLE_ID} type="button">
          Add deliverable
        </button>
      )}
      <Harness mode={mode} {...opts} />
    </>
  )
  const view = render(
    <Auth0TestProvider>
      <QueryClientProvider client={client}>
        {opts.toast ? <UndoToastProvider>{harness}</UndoToastProvider> : harness}
      </QueryClientProvider>
    </Auth0TestProvider>,
  )
  return { ...view, client }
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
    const fetchMock = stubFetch(500, { message: 'The database is down' })
    const { container } = renderPanel('edit')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Renamed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The database is down')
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

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Reporting ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add deliverable' }))

    await waitFor(() => expect(postsTo(fetchMock)).toHaveLength(1))
    expect(JSON.parse(String(postsTo(fetchMock)[0][1]?.body))).toEqual({
      ops: [{ op: 'task.create', ref: 'new', name: 'Reporting', group: null }],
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

describe('DeliverablePanel details form (EDIT-01, D-15, D-16)', () => {
  const groupedProject: ApiProject = {
    ...project,
    group_id: GROUP_MOBILE,
    group_name: 'Mobile',
    tags: ['alpha', 'beta'],
    external_link: 'https://example.com/portal',
    at_risk: true,
    descoped: false,
    show_in_timeline: false,
  }
  const select = () => screen.getByLabelText('Group') as HTMLSelectElement
  const lastBody = (fetchMock: ReturnType<typeof stubFetch>) => JSON.parse(String(postsTo(fetchMock)[0][1]?.body))

  it('renders the Group, Tags and External link controls and the three checkboxes', () => {
    stubFetch()
    renderPanel('edit')
    const labels = ['Group', 'Tags', 'External link', 'At risk', 'Descoped', 'Show in timeline']
    const missing = labels.filter((label) => screen.queryByLabelText(label) === null)
    expect(missing.join(', ')).toBe('')
  })

  it('prefills every field from the loaded deliverable and lists No group first, then groups by position', () => {
    stubFetch()
    renderPanel('edit', { project: groupedProject, payload: { ...payload, projects: [groupedProject, otherProject] } })
    expect(screen.getByRole('heading', { name: 'Details' })).toBeInTheDocument()
    expect(Array.from(select().options).map((o) => o.textContent)).toEqual(['No group', 'Platform', 'Mobile'])
    expect(select().value).toBe(GROUP_MOBILE)
    expect((screen.getByLabelText('Tags') as HTMLTextAreaElement).value).toBe('alpha, beta')
    expect(screen.getByText('(comma-separated)')).toBeInTheDocument()
    expect((screen.getByLabelText('External link') as HTMLInputElement).value).toBe('https://example.com/portal')
    expect(screen.getByLabelText('At risk')).toBeChecked()
    expect(screen.getByLabelText('Descoped')).not.toBeChecked()
    expect(screen.getByLabelText('Show in timeline')).not.toBeChecked()
  })

  it('selects No group for a deliverable without a group', () => {
    stubFetch()
    renderPanel('edit')
    expect(select().value).toBe('')
    expect(screen.getByLabelText('Show in timeline')).toBeChecked()
  })

  it('posts task.update with only the tags when only the tags changed (empty entries dropped)', async () => {
    const fetchMock = stubFetch()
    renderPanel('edit')
    fireEvent.change(screen.getByLabelText('Tags'), { target: { value: ' a, , b ,' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(postsTo(fetchMock)).toHaveLength(1))
    expect(lastBody(fetchMock)).toEqual({
      ops: [{ op: 'task.update', id: PROJECT_ID, patch: { tags: ['a', 'b'] } }],
      expected: { [PROJECT_ID]: 7 },
    })
  })

  it('posts the group id, null for No group, the link and the flags in one task.update patch', async () => {
    const fetchMock = stubFetch()
    renderPanel('edit', { project: groupedProject, payload: { ...payload, projects: [groupedProject, otherProject] } })
    fireEvent.change(select(), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('External link'), { target: { value: '' } })
    fireEvent.click(screen.getByLabelText('At risk'))
    fireEvent.click(screen.getByLabelText('Show in timeline'))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(postsTo(fetchMock)).toHaveLength(1))
    expect(lastBody(fetchMock).ops).toEqual([
      {
        op: 'task.update',
        id: PROJECT_ID,
        patch: { group: null, link: null, atRisk: false, showInTimeline: true },
      },
    ])
  })

  it('opens add mode empty with Name focused, No group, Show in timeline checked and no dates', () => {
    stubFetch()
    renderPanel('add')
    expect(screen.getByRole('heading', { name: 'Add deliverable' })).toBeInTheDocument()
    expect(document.activeElement).toBe(screen.getByLabelText('Name'))
    expect(select().value).toBe('')
    expect(screen.getByLabelText('Show in timeline')).toBeChecked()
    expect(screen.getByLabelText('At risk')).not.toBeChecked()
    expect(Array.from(document.querySelectorAll<HTMLInputElement>('input[type="date"]')).map((el) => el.value)).toEqual([
      '',
      '',
      '',
    ])
  })

  it('posts task.create with the group, details and milestone dates in one op and an empty expected map', async () => {
    const fetchMock = stubFetch()
    renderPanel('add')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Payments' } })
    fireEvent.change(select(), { target: { value: GROUP_PLATFORM } })
    fireEvent.change(screen.getByLabelText('Tags'), { target: { value: 'x' } })
    fireEvent.change(screen.getByLabelText('External link'), { target: { value: 'https://e.com' } })
    fireEvent.click(screen.getByLabelText('Show in timeline'))
    fireEvent.change(screen.getByLabelText('UAT Complete (A2)'), { target: { value: '2026-05-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add deliverable' }))
    await waitFor(() => expect(postsTo(fetchMock)).toHaveLength(1))
    expect(lastBody(fetchMock)).toEqual({
      ops: [
        {
          op: 'task.create',
          ref: 'new',
          name: 'Payments',
          group: GROUP_PLATFORM,
          showInTimeline: false,
          tags: ['x'],
          link: 'https://e.com',
          milestones: { A2: '2026-05-01' },
        },
      ],
      expected: {},
    })
  })

  it('takes the entity noun from the workspace labels', () => {
    stubFetch()
    const labelled = { ...payload, workspace: { ...payload.workspace, entity_labels: { singular: 'Initiative' } } }
    renderPanel('add', { payload: labelled })
    expect(screen.getByRole('heading', { name: 'Add initiative' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add initiative' })).toBeInTheDocument()
  })
})

describe('DeliverablePanel validation (D-16)', () => {
  const nameInput = () => screen.getByLabelText('Name') as HTMLInputElement
  const form = (container: HTMLElement) => container.querySelector('form') as HTMLFormElement

  it('shows the empty-name message on blur, with aria-invalid and the id on Save', () => {
    stubFetch()
    renderPanel('add')
    expect(screen.queryByText('Enter a deliverable name.')).toBeNull()
    fireEvent.blur(nameInput())
    const message = screen.getByText('Enter a deliverable name.')
    expect(nameInput()).toHaveAttribute('aria-invalid', 'true')
    expect(nameInput().getAttribute('aria-describedby')).toContain(message.id)
    const save = screen.getByRole('button', { name: 'Add deliverable' })
    expect(save).toBeDisabled()
    expect(save.getAttribute('aria-describedby')).toBe(message.id)
  })

  it('shows the duplicate-name message on blur and keeps Save disabled', () => {
    stubFetch()
    renderPanel('add')
    fireEvent.change(nameInput(), { target: { value: 'Billing' } })
    fireEvent.blur(nameInput())
    expect(screen.getByText('A deliverable named "Billing" already exists. Names must be unique.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add deliverable' })).toBeDisabled()
  })

  it('allows keeping the deliverable\'s own name and shows the duplicate message on submit without a blur', () => {
    const fetchMock = stubFetch()
    const { container } = renderPanel('edit')
    fireEvent.change(nameInput(), { target: { value: 'Billing' } })
    fireEvent.submit(form(container))
    expect(screen.getByText('A deliverable named "Billing" already exists. Names must be unique.')).toBeInTheDocument()
    expect(document.activeElement).toBe(nameInput())
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects a javascript: link with the shared message and Save focuses the first invalid control', () => {
    const fetchMock = stubFetch()
    const { container } = renderPanel('edit')
    fireEvent.change(screen.getByLabelText('External link'), { target: { value: 'javascript:alert(1)' } })
    expect(screen.getByText('Enter a link that starts with http:// or https://.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    fireEvent.submit(form(container))
    expect(document.activeElement).toBe(screen.getByLabelText('External link'))
    expect(fetchMock).not.toHaveBeenCalled()

    // With the name also invalid, the first control in the panel's order (Name) takes focus.
    fireEvent.change(nameInput(), { target: { value: 'Billing' } })
    fireEvent.submit(form(container))
    expect(document.activeElement).toBe(nameInput())
  })

  it('names the too-long name rule once the name passes 200 characters', () => {
    stubFetch()
    renderPanel('add')
    fireEvent.change(nameInput(), { target: { value: 'n'.repeat(201) } })
    fireEvent.blur(nameInput())
    expect(screen.getByText('Names can be at most 200 characters.')).toBeInTheDocument()
  })

  it('shows Saving… with every footer button disabled while the save is pending', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    renderPanel('edit')
    fireEvent.change(nameInput(), { target: { value: 'Renamed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Close deliverable panel' })).toBeDisabled()
  })
})

describe('DeliverablePanel dirty close', () => {
  const dialog = (container: HTMLElement) => container.querySelector('dialog') as HTMLDialogElement
  const pressEscape = (container: HTMLElement) =>
    fireEvent(dialog(container), new Event('cancel', { cancelable: true }))
  const isOpen = (container: HTMLElement) => dialog(container).hasAttribute('open')

  it('closes a pristine panel at once on Escape, the backdrop and the close icon', async () => {
    stubFetch()
    const first = renderPanel('edit')
    pressEscape(first.container)
    await waitFor(() => expect(isOpen(first.container)).toBe(false))
    first.unmount()

    const second = renderPanel('edit')
    fireEvent.click(dialog(second.container))
    await waitFor(() => expect(isOpen(second.container)).toBe(false))
    second.unmount()

    const third = renderPanel('edit')
    fireEvent.click(screen.getByRole('button', { name: 'Close deliverable panel' }))
    await waitFor(() => expect(isOpen(third.container)).toBe(false))
  })

  it('asks before discarding a dirty draft, with Keep editing focused', async () => {
    const fetchMock = stubFetch()
    const { container } = renderPanel('edit')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Changed' } })
    pressEscape(container)

    expect(screen.getByText('You have unsaved changes.')).toBeInTheDocument()
    expect(isOpen(container)).toBe(true)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Keep editing' }))
    // The bar replaces the footer row.
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(screen.queryByText('You have unsaved changes.')).toBeNull()
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Changed')

    fireEvent.click(screen.getByRole('button', { name: 'Close deliverable panel' }))
    expect(screen.getByText('You have unsaved changes.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    await waitFor(() => expect(isOpen(container)).toBe(false))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('treats a backdrop click on a dirty draft like Escape', () => {
    stubFetch()
    const { container } = renderPanel('edit')
    fireEvent.click(screen.getByLabelText('Show in timeline'))
    fireEvent.click(dialog(container))
    expect(screen.getByText('You have unsaved changes.')).toBeInTheDocument()
    expect(isOpen(container)).toBe(true)
  })

  it('lets the footer Discard changes close a dirty draft without asking', async () => {
    const fetchMock = stubFetch()
    const { container } = renderPanel('edit')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Changed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    await waitFor(() => expect(isOpen(container)).toBe(false))
    expect(screen.queryByText('You have unsaved changes.')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('DeliverablePanel long text and style rules (UI-SPEC backstop)', () => {
  it('takes a 200-character name and 40 tags with no error and no horizontal overflow', () => {
    stubFetch()
    renderPanel('add')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'n'.repeat(200) } })
    const tags = Array.from({ length: 40 }, (_, i) => `a-rather-long-tag-name-${i}`).join(', ')
    fireEvent.change(screen.getByLabelText('Tags'), { target: { value: tags } })
    fireEvent.blur(screen.getByLabelText('Name'))

    expect(screen.queryByText('Names can be at most 200 characters.')).toBeNull()
    expect(screen.getByRole('button', { name: 'Add deliverable' })).toBeEnabled()
    // Tags is a textarea, so a long list wraps instead of scrolling sideways inside one line.
    expect(screen.getByLabelText('Tags').tagName).toBe('TEXTAREA')
    const body = screen.getByLabelText('Tags').closest('.overflow-y-auto') as HTMLElement
    expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth)
    expect(body.className).toContain('min-w-0')
    expect(body.className).toContain('break-words')
  })

  it('uses only the UI-SPEC type and spacing scale', () => {
    const banned = /\btext-(xs|sm|base|lg)\b|\bfont-(medium|bold|normal|semibold)\b|\bpx-(3|5)\b|\bpy-(1\.5|3)\b|\bgap-(5|sm|lg)\b/
    for (const source of [panelSource, draftSource, pickerSource]) {
      expect(source.match(banned)).toBeNull()
    }
  })
})

// A fetch stub with a route per call: the change-set POST answers from `post(n)` (n counts from 1) and the snapshot GET
// from `projects()`, so a test can play a conflict, a refresh and a second save in one go.
function stubRoutes(routes: {
  post: (n: number) => { status: number; body: unknown }
  projects?: () => unknown | Promise<unknown>
}) {
  let posts = 0
  const answer = (status: number, body: unknown) => ({
    ok: status < 400,
    status,
    statusText: String(status),
    json: async () => body,
  })
  const fetchMock = vi.fn(async (url: unknown, init?: RequestInit) => {
    if (String(url).endsWith('/changesets') && init?.method === 'POST') {
      const { status, body } = routes.post(++posts)
      return answer(status, body)
    }
    if (String(url).endsWith('/projects') && routes.projects) return answer(200, await routes.projects())
    return answer(404, { message: 'Not found' })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('DeliverablePanel conflict, deleted and forbidden banners (D-11, T-03-25)', () => {
  const CONFLICT = { status: 409, body: { message: 'Someone else changed this roadmap', code: 'CONFLICT', conflicts: [] } }
  const CONFLICT_TEXT = 'Someone else changed this deliverable. Refresh to see their version.'
  const fresh = { ...payload, projects: [{ ...project, name: 'Server name', version: 8 }, otherProject] }
  const nameInput = () => screen.getByLabelText('Name') as HTMLInputElement
  const saveWithName = (value: string) => {
    fireEvent.change(nameInput(), { target: { value } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  }

  it('keeps the panel open with the typed edits, shows the conflict banner and disables Save', async () => {
    stubRoutes({ post: () => CONFLICT })
    const { container } = renderPanel('edit')
    saveWithName('My rename')
    const banner = await screen.findByRole('alert')
    expect(banner).toHaveTextContent(CONFLICT_TEXT)
    expect(banner.className).toContain('border-danger-text')
    expect(nameInput().value).toBe('My rename')
    expect(container.querySelector('dialog')?.hasAttribute('open')).toBe(true)
    const save = screen.getByRole('button', { name: 'Save changes' })
    expect(save).toBeDisabled()
    expect(save.getAttribute('aria-describedby')).toBe(screen.getByText(CONFLICT_TEXT).id)
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled()
  })

  it('Refresh shows Refreshing…, replaces the draft with the server version and the next save carries its version', async () => {
    let release: (value: unknown) => void = () => {}
    const fetchMock = stubRoutes({
      post: (n) => (n === 1 ? CONFLICT : { status: 200, body: RESULT }),
      projects: () => new Promise((resolve) => (release = resolve)),
    })
    renderPanel('edit')
    saveWithName('My rename')
    await screen.findByText(CONFLICT_TEXT)

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByRole('button', { name: 'Refreshing…' })).toBeDisabled()
    release(fresh)

    await waitFor(() => expect(nameInput().value).toBe('Server name'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()

    saveWithName('Server name 2')
    await waitFor(() => expect(postsTo(fetchMock)).toHaveLength(2))
    expect(JSON.parse(String(postsTo(fetchMock)[1][1]?.body))).toEqual({
      ops: [{ op: 'task.update', id: PROJECT_ID, patch: { name: 'Server name 2' } }],
      expected: { [PROJECT_ID]: 8 },
    })
  })

  it('shows the deleted banner with Close panel when the refetch no longer holds the deliverable', async () => {
    stubRoutes({ post: () => CONFLICT, projects: () => ({ ...payload, projects: [otherProject] }) })
    const { container } = renderPanel('edit')
    saveWithName('My rename')
    await screen.findByText(CONFLICT_TEXT)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))

    expect(await screen.findByText('This deliverable was deleted by someone else.')).toBeInTheDocument()
    expect(screen.queryByText(CONFLICT_TEXT)).toBeNull()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Close panel' }))
    await waitFor(() => expect(container.querySelector('dialog')?.hasAttribute('open')).toBe(false))
  })

  it('shows the deleted banner directly on a 404 NOT_FOUND naming this deliverable', async () => {
    stubFetch(404, {
      message: 'Deliverable not found in this workspace.',
      code: 'NOT_FOUND',
      errors: [{ code: 'NOT_FOUND', opIndex: 0, id: PROJECT_ID, message: 'Deliverable not found in this workspace.' }],
    })
    renderPanel('edit')
    saveWithName('My rename')
    expect(await screen.findByText('This deliverable was deleted by someone else.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close panel' })).toBeInTheDocument()
  })

  it('treats a 404 that names another entity (a group) as a plain failure with the API message', async () => {
    stubFetch(404, {
      message: 'Group not found in this workspace.',
      code: 'NOT_FOUND',
      errors: [{ code: 'NOT_FOUND', opIndex: 0, id: GROUP_PLATFORM, message: 'Group not found in this workspace.' }],
    })
    renderPanel('edit')
    saveWithName('My rename')
    expect(await screen.findByText('Could not save the deliverable. Try again.')).toBeInTheDocument()
    expect(screen.getByText('Group not found in this workspace.')).toBeInTheDocument()
    expect(screen.queryByText('This deliverable was deleted by someone else.')).toBeNull()
  })

  it('shows the forbidden banner on a 403 and invalidates the me query', async () => {
    stubFetch(403, { message: 'Forbidden' })
    const { client } = renderPanel('edit')
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    saveWithName('My rename')
    expect(await screen.findByText("You don't have permission to change this roadmap.")).toBeInTheDocument()
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['me'] })
  })

  it('shows the failure line and the API message in 12px text-light on any other failure, and Save stays usable', async () => {
    stubFetch(500, { message: 'The database is down' })
    const { container } = renderPanel('edit')
    saveWithName('My rename')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not save the deliverable. Try again.')
    const detail = screen.getByText('The database is down')
    expect(detail.className).toContain('text-12')
    expect(detail.className).toContain('text-text-light')
    expect(nameInput().value).toBe('My rename')
    expect(container.querySelector('dialog')?.hasAttribute('open')).toBe(true)
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  })

  it('colors every error message with the danger-text token, never the danger fill color', () => {
    stubFetch()
    renderPanel('add')
    fireEvent.change(nameInput(), { target: { value: 'Billing' } })
    fireEvent.blur(nameInput())
    const message = screen.getByText('A deliverable named "Billing" already exists. Names must be unique.')
    expect(message.className).toContain('text-danger-text')
    expect(panelSource.match(/\b(text|border)-danger\b(?!-text)/)).toBeNull()
  })
})

// ---- Delete a deliverable through the confirm dialog, and undo it (D-12, D-13, EDIT-06) -----------------------------

const SEARCH_ID = '00000000-0000-4000-8000-000000000103'

// Zero, one or two edges around Customer Portal: it depends on Billing (inbound), and Search depends on it (outbound).
function withDependencies(count: 0 | 1 | 2): { project: ApiProject; payload: ApiWorkspaceWithProjects } {
  const inbound = count >= 1 ? [{ task: 'Billing', task_id: otherProject.id }] : []
  const target: ApiProject = { ...project, dependencies: inbound }
  const search: ApiProject = {
    ...project,
    id: SEARCH_ID,
    name: 'Search',
    version: 2,
    milestones: {},
    dependencies: count === 2 ? [{ task: 'Customer Portal', task_id: PROJECT_ID }] : [],
  }
  return { project: target, payload: { ...payload, projects: [target, otherProject, search] } }
}

// What deleting Customer Portal answers: the change set that recreates it and its edges.
const DELETE_INVERSE = {
  ops: [
    { op: 'task.create', ref: 'restore-1', name: 'Customer Portal', milestones: { A1: '2026-03-10' } },
    { op: 'dependency.add', task: 'restore-1', dependsOn: otherProject.id },
  ],
  expected: {},
}
const DELETED = { changeSetId: 'c9', created: {}, versions: {}, inverse: DELETE_INVERSE, warnings: [] }

describe('DeliverablePanel delete (D-12, D-13)', () => {
  const panelDialog = (container: HTMLElement) => container.querySelector('dialog') as HTMLDialogElement
  const confirmDialog = () => screen.getByRole('dialog', { name: 'Delete deliverable' })
  const openConfirm = () => fireEvent.click(screen.getByRole('button', { name: 'Delete deliverable' }))

  it('shows Delete deliverable in the footer in edit mode only', () => {
    stubFetch()
    const edit = renderPanel('edit')
    expect(screen.getByRole('button', { name: 'Delete deliverable' })).toBeInTheDocument()
    edit.unmount()
    renderPanel('add')
    expect(screen.queryByRole('button', { name: 'Delete deliverable' })).toBeNull()
  })

  it('styles the footer action as danger text, not a filled button', () => {
    stubFetch()
    renderPanel('edit')
    const button = screen.getByRole('button', { name: 'Delete deliverable' })
    expect(button.className).toContain('text-danger-text')
    expect(button.className).not.toContain('bg-danger')
  })

  it.each([
    [0, 'Delete Customer Portal? Its milestones are removed too. You can undo this for 10 seconds.'],
    [1, 'Delete Customer Portal? Its milestones and 1 dependency are removed too. You can undo this for 10 seconds.'],
    [2, 'Delete Customer Portal? Its milestones and 2 dependencies are removed too. You can undo this for 10 seconds.'],
  ] as const)('opens the confirm with the inbound plus outbound dependency count (%i)', (count, body) => {
    const fetchMock = stubFetch()
    renderPanel('edit', withDependencies(count))
    openConfirm()
    const dialog = within(confirmDialog())
    expect(dialog.getByRole('heading', { name: 'Delete deliverable' })).toBeInTheDocument()
    expect(dialog.getByText(body)).toBeInTheDocument()
    expect(document.activeElement).toBe(dialog.getByRole('button', { name: 'Keep deliverable' }))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('Escape and the backdrop keep the deliverable: the confirm closes, the panel and its draft stay, nothing is sent', async () => {
    const fetchMock = stubFetch()
    const { container } = renderPanel('edit')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Typed edit' } })
    openConfirm()
    fireEvent(confirmDialog(), new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete deliverable' })).toBeNull())
    expect(panelDialog(container)).toHaveAttribute('open')
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Typed edit')
    // Escape on the confirm is not also Escape on the panel: no unsaved-changes bar replaces the footer.
    expect(screen.queryByText('You have unsaved changes.')).toBeNull()

    openConfirm()
    fireEvent.click(confirmDialog())
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete deliverable' })).toBeNull())
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('Keep deliverable closes the confirm and nothing is sent', async () => {
    const fetchMock = stubFetch()
    renderPanel('edit')
    openConfirm()
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Keep deliverable' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete deliverable' })).toBeNull())
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('confirming posts task.delete with the loaded version, closes confirm and panel, and shows Deleted {name}. with Undo', async () => {
    const fetchMock = stubFetch(200, DELETED)
    const { container } = renderPanel('edit', { toast: true })
    openConfirm()
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Delete deliverable' }))

    await waitFor(() => expect(postsTo(fetchMock)).toHaveLength(1))
    expect(JSON.parse(String(postsTo(fetchMock)[0][1]?.body))).toEqual({
      ops: [{ op: 'task.delete', id: PROJECT_ID }],
      expected: { [PROJECT_ID]: 7 },
    })
    await waitFor(() => expect(panelDialog(container)).not.toHaveAttribute('open'))
    expect(screen.queryByRole('dialog', { name: 'Delete deliverable' })).toBeNull()
    const toast = await screen.findByRole('status')
    expect(toast).toHaveTextContent('Deleted Customer Portal.')
    expect(within(toast).getByRole('button', { name: 'Undo' })).toBeInTheDocument()
  })

  it('Undo posts the inverse the delete returned (task.create plus dependency.add), unchanged', async () => {
    const fetchMock = stubFetch(200, DELETED)
    renderPanel('edit', { toast: true })
    openConfirm()
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Delete deliverable' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))

    await waitFor(() => expect(postsTo(fetchMock)).toHaveLength(2))
    expect(JSON.parse(String(postsTo(fetchMock)[1][1]?.body))).toEqual(DELETE_INVERSE)
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Change undone.'))
  })

  it('reads Deleting… with both buttons disabled while the delete is pending', async () => {
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        await gate
        return { ok: true, status: 200, statusText: '200', json: async () => DELETED }
      }),
    )
    renderPanel('edit')
    openConfirm()
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Delete deliverable' }))

    const dialog = within(confirmDialog())
    expect(await dialog.findByRole('button', { name: 'Deleting…' })).toBeDisabled()
    expect(dialog.getByRole('button', { name: 'Keep deliverable' })).toBeDisabled()
    release?.()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete deliverable' })).toBeNull())
  })

  it('keeps the confirm open with the failure text, and the panel behind it, when the delete fails', async () => {
    const fetchMock = stubFetch(500, { message: 'boom' })
    const { container } = renderPanel('edit')
    openConfirm()
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Delete deliverable' }))

    expect(await within(confirmDialog()).findByRole('alert')).toHaveTextContent('Could not delete the deliverable. Try again.')
    expect(panelDialog(container)).toHaveAttribute('open')
    // The buttons are usable again, so the user can try again.
    expect(within(confirmDialog()).getByRole('button', { name: 'Delete deliverable' })).toBeEnabled()
    expect(postsTo(fetchMock)).toHaveLength(1)
  })

  it('refetches who the user is when the delete is refused with a 403', async () => {
    stubFetch(403, { message: 'Forbidden' })
    const { client } = renderPanel('edit')
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    openConfirm()
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Delete deliverable' }))
    await within(confirmDialog()).findByRole('alert')
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['me'] })
  })

  it('refetches the roadmap when the delete answers 409, so the next open carries the current version', async () => {
    stubFetch(409, { message: 'Version mismatch', code: 'CONFLICT' })
    const { client } = renderPanel('edit')
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    openConfirm()
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Delete deliverable' }))
    expect(await within(confirmDialog()).findByRole('alert')).toHaveTextContent('Could not delete the deliverable. Try again.')
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['workspace', WORKSPACE_ID, 'projects'] })
  })

  it('disables the footer Delete while a conflict banner blocks the panel', async () => {
    stubRoutes({ post: () => ({ status: 409, body: { message: 'Version mismatch', code: 'CONFLICT' } }) })
    renderPanel('edit')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Renamed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByText('Someone else changed this deliverable. Refresh to see their version.')
    expect(screen.getByRole('button', { name: 'Delete deliverable' })).toBeDisabled()
  })

  it('moves focus to the header Add deliverable button once the deleted row is gone', async () => {
    stubFetch(200, DELETED)
    renderPanel('edit', { toast: true, header: true })
    openConfirm()
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Delete deliverable' }))
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById(ADD_DELIVERABLE_ID)))
  })

  it('leaves focus alone after an ordinary save', async () => {
    stubFetch()
    renderPanel('edit', { toast: true, header: true })
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Renamed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByRole('status')
    expect(document.activeElement).not.toBe(document.getElementById(ADD_DELIVERABLE_ID))
  })

  it('uses only the UI-SPEC type and spacing scale', () => {
    const banned = /\btext-(xs|sm|base|lg)\b|\bfont-(medium|bold|normal|semibold)\b|\bpx-(3|5)\b|\bpy-(1\.5|3)\b|\bgap-(5|sm|lg)\b/
    expect(panelSource.match(banned)).toBeNull()
  })
})
