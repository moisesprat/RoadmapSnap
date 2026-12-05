// The All deliverables dialog (UI-SPEC partial state): editors reach every deliverable, including the ones the timeline
// does not show, from the header. It lists one row per deliverable regardless of the Lite filters, searches by name, and
// Edit closes the dialog and opens the side panel on that deliverable.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import AllDeliverablesDialog from './AllDeliverablesDialog'
import DeliverablePanel from './DeliverablePanel'
import SaasHeader from '../layout/SaasHeader'
import { Auth0TestProvider } from '../../test/auth0Stub'
// The source as text, for the banned-utility check below (Vite's ?raw import; the app has no node types).
import dialogSource from './AllDeliverablesDialog.tsx?raw'
import type { ApiProject, ApiWorkspaceWithProjects } from '../../api/client'

const WORKSPACE_ID = '00000000-0000-4000-8000-000000000001'
const GROUP_PLATFORM = '00000000-0000-4000-8000-000000000201'
const ME = { sub: 's', email: 'e', name: 'n', preferences: { theme: 'light' }, role: 'editor', orgId: 'o', orgs: [] }

function makeProject(id: string, name: string, groupId: string | null, showInTimeline = true): ApiProject {
  return {
    id,
    name,
    group_id: groupId,
    group_name: null,
    version: 1,
    at_risk: false,
    descoped: false,
    show_in_timeline: showInTimeline,
    tags: [],
    external_link: null,
    display_order: 0,
    milestones: {},
    dependencies: [],
  }
}

const BILLING = makeProject('00000000-0000-4000-8000-000000000301', 'Billing Portal', GROUP_PLATFORM)
const SEARCH = makeProject('00000000-0000-4000-8000-000000000302', 'Search', null)
const LEGACY = makeProject('00000000-0000-4000-8000-000000000303', 'Legacy Export', GROUP_PLATFORM, false)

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
  groups: [{ id: GROUP_PLATFORM, name: 'Platform', position: 0, version: 1 }],
  projects: [BILLING, SEARCH, LEGACY],
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderDialog(overrides: Partial<React.ComponentProps<typeof AllDeliverablesDialog>> = {}) {
  const props = { open: true, payload, onEdit: vi.fn(), onClose: vi.fn(), ...overrides }
  const view = render(<AllDeliverablesDialog {...props} />)
  return { ...view, props }
}

const dialog = () => screen.getByRole('dialog', { name: /^All deliverables \(/ })

describe('AllDeliverablesDialog', () => {
  it('is titled with the count, opens with the search focused, and lists one row per deliverable', () => {
    renderDialog()
    const d = dialog()
    expect(d).toHaveAttribute('open')
    expect(within(d).getByRole('heading', { name: 'All deliverables (3)' })).toBeInTheDocument()
    expect(within(d).getByRole('textbox', { name: 'Search deliverables' })).toHaveFocus()
    expect(within(d).getAllByRole('listitem')).toHaveLength(3)
  })

  it("shows each row's group or No group, and Hidden from timeline only when show_in_timeline is off", () => {
    renderDialog()
    const rows = within(dialog()).getAllByRole('listitem')
    const [billing, search, legacy] = rows
    expect(within(billing).getByText('Platform')).toBeInTheDocument()
    expect(within(billing).queryByText('Hidden from timeline')).toBeNull()
    expect(within(search).getByText('No group')).toBeInTheDocument()
    expect(within(search).queryByText('Hidden from timeline')).toBeNull()
    expect(within(legacy).getByText('Platform')).toBeInTheDocument()
    expect(within(legacy).getByText('Hidden from timeline')).toBeInTheDocument()
  })

  it('filters by case-insensitive name substring and keeps the title count at the total', () => {
    renderDialog()
    fireEvent.change(screen.getByRole('textbox', { name: 'Search deliverables' }), { target: { value: 'PORTAL' } })
    const rows = within(dialog()).getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    expect(within(rows[0]).getByText('Billing Portal')).toBeInTheDocument()
    expect(within(dialog()).getByRole('heading', { name: 'All deliverables (3)' })).toBeInTheDocument()
  })

  it('says no deliverable matches, with the query, and clears the message when the query matches again', () => {
    renderDialog()
    const field = screen.getByRole('textbox', { name: 'Search deliverables' })
    fireEvent.change(field, { target: { value: 'zzz' } })
    expect(within(dialog()).getByText('No deliverables match "zzz".')).toBeInTheDocument()
    expect(within(dialog()).queryAllByRole('listitem')).toHaveLength(0)
    fireEvent.change(field, { target: { value: 'sea' } })
    expect(within(dialog()).queryByText(/No deliverables match/)).toBeNull()
    expect(within(dialog()).getAllByRole('listitem')).toHaveLength(1)
  })

  it('closes and opens the panel on that deliverable when Edit {name} is pressed', () => {
    const { props } = renderDialog()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Edit Legacy Export' }))
    expect(props.onEdit).toHaveBeenCalledWith(LEGACY.id)
    expect(props.onClose).toHaveBeenCalled()
  })

  it('closes from the close icon, and from the backdrop', () => {
    const { props } = renderDialog()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Close all deliverables dialog' }))
    expect(props.onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(dialog())
    expect(props.onClose).toHaveBeenCalledTimes(2)
  })

  it('truncates a long name to one line and keeps the full text in title', () => {
    const longName = 'N'.repeat(300)
    renderDialog({ payload: { ...payload, projects: [makeProject('00000000-0000-4000-8000-000000000399', longName, null)] } })
    const name = screen.getByText(longName)
    expect(name).toHaveAttribute('title', longName)
    expect(name.className).toMatch(/\btruncate\b/)
  })

  it('scrolls the list inside max-h-[80vh] while the header and search stay fixed', () => {
    renderDialog()
    expect(within(dialog()).getByRole('list').className).toMatch(/\boverflow-y-auto\b/)
    expect(dialog().firstElementChild?.className).toMatch(/max-h-\[80vh\]/)
  })

  it('reads as an empty workspace when there are no deliverables', () => {
    renderDialog({ payload: { ...payload, projects: [] } })
    expect(within(dialog()).getByText('This workspace has no deliverables yet.')).toBeInTheDocument()
  })

  it('uses only the UI-SPEC scale (text 12/14/18, weights 400/600, spacing 1/2/4/6)', () => {
    const banned = /\btext-(xs|sm|base|lg)\b|\bfont-(medium|bold|normal|semibold)\b|\bpx-(3|5)\b|\bpy-(1\.5|3)\b|\bgap-(5|sm|lg)\b/
    expect(dialogSource.match(banned)).toBeNull()
  })
})

// The page's wiring in miniature: the real header, the dialog and the panel, so the whole path from the header button to
// the open panel is covered, including a deliverable the timeline hides.
function Page() {
  const [allOpen, setAllOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const editing = payload.projects.find((p) => p.id === editingId)
  return (
    <>
      <SaasHeader
        workspaces={[{ id: WORKSPACE_ID, name: 'Acme', slug: 'acme' }]}
        workspacesLoading={false}
        workspaceId={WORKSPACE_ID}
        onWorkspaceChange={() => {}}
        onAddDeliverable={() => {}}
        onAddGroup={() => {}}
          onImport={() => {}}
        onShowAll={() => setAllOpen(true)}
      />
      <AllDeliverablesDialog open={allOpen} payload={payload} onEdit={setEditingId} onClose={() => setAllOpen(false)} />
      <DeliverablePanel
        open={editing !== undefined}
        mode="edit"
        project={editing}
        payload={payload}
        workspaceId={WORKSPACE_ID}
        onClose={() => setEditingId(null)}
      />
    </>
  )
}

describe('All deliverables from the header', () => {
  it('opens from the header button and Edit opens the side panel on a hidden deliverable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, statusText: 'OK', json: async () => ME })),
    )
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <Auth0TestProvider>
        <QueryClientProvider client={client}>
          <Page />
        </QueryClientProvider>
      </Auth0TestProvider>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'All deliverables' }))
    expect(dialog()).toHaveAttribute('open')
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Edit Legacy Export' }))
    expect(screen.queryByRole('dialog', { name: /^All deliverables \(/ })).toBeNull()
    const panel = await screen.findByRole('dialog', { name: 'Edit deliverable' })
    expect(within(panel).getByLabelText('Name')).toHaveValue('Legacy Export')
    expect(within(panel).getByLabelText('Show in timeline')).not.toBeChecked()
  })
})
