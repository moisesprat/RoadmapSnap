// The SaaS header (D-02, D-04): role gating (Add deliverable for editors, the View only badge for viewers), the
// workspace select states and the account menu.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SaasHeader from './SaasHeader'
import { Auth0TestProvider } from '../../test/auth0Stub'
import { primaryButton, secondaryButton } from './chromeClasses'

const WORKSPACE_ID = '00000000-0000-4000-8000-000000000001'

// The app has no Node type declarations, so the fs module is reached through a dynamic import of a variable.
const FS_MODULE = 'node:fs'
const appRoot = decodeURIComponent(import.meta.url.replace(/^file:\/\//, '')).replace(/src\/components\/layout\/[^/]*$/, '')

/** The z-index of the plain `.filter-bar` rule in lite.css (the dark-theme block has none), or NaN when absent. */
function filterBarZIndex(css: string): number {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const selector = m[1].slice(m[1].lastIndexOf(';') + 1).trim()
    if (selector !== '.filter-bar') continue
    const z = /z-index:\s*(\d+)/.exec(m[2])
    if (z) return Number(z[1])
  }
  return NaN
}

let filterBarZ = NaN

beforeAll(async () => {
  const fs = await import(/* @vite-ignore */ FS_MODULE)
  filterBarZ = filterBarZIndex(fs.readFileSync(appRoot + '../tokens/lite.css', 'utf8') as string)
})

function stubMe(role: 'viewer' | 'editor' | 'admin', overrides: Record<string, unknown> = {}) {
  const me = { sub: 's', email: 'db@example.com', name: 'Db Name', preferences: { theme: 'light' }, role, orgId: 'o', orgs: [], ...overrides }
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, status: 200, statusText: 'OK', json: async () => me })),
  )
}

function renderHeader(props: Partial<React.ComponentProps<typeof SaasHeader>> = {}, authOverrides = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <Auth0TestProvider overrides={authOverrides}>
      <QueryClientProvider client={client}>
        <SaasHeader
          workspaces={[{ id: WORKSPACE_ID, name: 'Main workspace', slug: 'main' }]}
          workspacesLoading={false}
          workspaceId={WORKSPACE_ID}
          onWorkspaceChange={() => {}}
          onAddDeliverable={() => {}}
          onAddGroup={() => {}}
          onImport={() => {}}
          onShowAll={() => {}}
          {...props}
        />
      </QueryClientProvider>
    </Auth0TestProvider>,
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('SaasHeader', () => {
  it('is a plain, non-sticky header with the product name', () => {
    stubMe('editor')
    const { container } = renderHeader()
    const header = container.querySelector('header.saas-header') as HTMLElement
    expect(header).not.toBeNull()
    expect(header.className).not.toMatch(/sticky|fixed/)
    expect(within(header).getByText('RoadmapSnap')).toBeInTheDocument()
  })

  it('carries a stacking context above the Lite filter bar so the account menu paints over it', () => {
    stubMe('editor')
    const { container } = renderHeader()
    const header = container.querySelector('header.saas-header') as HTMLElement
    // A missing z-index in lite.css must fail loudly instead of passing vacuously.
    expect(Number.isFinite(filterBarZ)).toBe(true)
    // z-index only applies to a positioned element.
    expect(header.className).toMatch(/(^|\s)relative(\s|$)/)
    const z = /(^|\s)z-\[(\d+)\](\s|$)/.exec(header.className)
    expect(z).not.toBeNull()
    expect(Number(z![2])).toBeGreaterThan(filterBarZ)
    // The menu renders inline (no portal), so it inherits the header's stacking context.
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    expect(header.contains(screen.getByRole('menu'))).toBe(true)
  })

  it('shows Add deliverable and no badge to an editor, and reports the click', async () => {
    stubMe('editor')
    const onAddDeliverable = vi.fn()
    const { container } = renderHeader({ onAddDeliverable })
    const add = await screen.findByRole('button', { name: 'Add deliverable' })
    expect(add).toBeEnabled()
    expect(screen.queryByText('View only')).toBeNull()
    fireEvent.click(add)
    expect(onAddDeliverable).toHaveBeenCalledTimes(1)
    expect(container.textContent).not.toMatch(/project/i)
  })

  it('orders the editor header buttons Import Lite config, All deliverables, Add group, Add deliverable and reports each click', async () => {
    stubMe('editor')
    const onImport = vi.fn()
    const onShowAll = vi.fn()
    const onAddGroup = vi.fn()
    const onAddDeliverable = vi.fn()
    const { container } = renderHeader({ onImport, onShowAll, onAddGroup, onAddDeliverable })
    await screen.findByRole('button', { name: 'Add deliverable' })
    const header = container.querySelector('header') as HTMLElement
    expect(
      within(header)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label') ?? b.textContent),
    ).toEqual(['Import Lite config', 'All deliverables', 'Add group', 'Add deliverable', 'Account menu'])
    fireEvent.click(screen.getByRole('button', { name: 'Import Lite config' }))
    fireEvent.click(screen.getByRole('button', { name: 'All deliverables' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add group' }))
    expect(onImport).toHaveBeenCalledTimes(1)
    expect(onShowAll).toHaveBeenCalledTimes(1)
    expect(onAddGroup).toHaveBeenCalledTimes(1)
    expect(onAddDeliverable).not.toHaveBeenCalled()
  })

  it('draws Import Lite config, All deliverables and Add group as secondary buttons from chromeClasses', async () => {
    stubMe('editor')
    renderHeader()
    expect((await screen.findByRole('button', { name: 'Import Lite config' })).className).toBe(secondaryButton)
    expect(screen.getByRole('button', { name: 'All deliverables' }).className).toBe(secondaryButton)
    expect(screen.getByRole('button', { name: 'Add group' }).className).toBe(secondaryButton)
  })

  it('disables Import Lite config, All deliverables and Add group until a workspace is selected', async () => {
    stubMe('editor')
    renderHeader({ workspaces: [], workspaceId: null })
    expect(await screen.findByRole('button', { name: 'Import Lite config' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'All deliverables' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Add group' })).toBeDisabled()
  })

  it('shows an admin the same action as an editor', async () => {
    stubMe('admin')
    renderHeader()
    expect(await screen.findByRole('button', { name: 'Add deliverable' })).toBeInTheDocument()
  })

  it('disables Add deliverable until a workspace is selected', async () => {
    stubMe('editor')
    renderHeader({ workspaces: [], workspaceId: null })
    expect(await screen.findByRole('button', { name: 'Add deliverable' })).toBeDisabled()
  })

  it('shows a viewer the View only badge with its title and no header actions', async () => {
    stubMe('viewer')
    const { container } = renderHeader()
    const badge = screen.getByText('View only')
    expect(badge).toHaveAttribute('title', 'You can view this roadmap but not change it.')
    expect(badge.closest('button')).toBeNull()
    expect(badge.tagName).not.toBe('BUTTON')
    expect(screen.queryByRole('button', { name: 'Add deliverable' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add group' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'All deliverables' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Import Lite config' })).toBeNull()
    // The only button a viewer has in the header is the account menu.
    expect(within(container.querySelector('header') as HTMLElement).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Account menu',
    ])
    expect(container.textContent).not.toMatch(/project/i)
  })

  it('imports its button classes from chromeClasses instead of retyping them', async () => {
    stubMe('editor')
    renderHeader()
    const add = await screen.findByRole('button', { name: 'Add deliverable' })
    expect(add.className).toBe(primaryButton)
  })

  it('disables the workspace select and reads "No workspaces" with zero workspaces', () => {
    stubMe('editor')
    renderHeader({ workspaces: [], workspaceId: null })
    const select = screen.getByLabelText('Workspace') as HTMLSelectElement
    expect(select).toBeDisabled()
    expect(select).toHaveDisplayValue('No workspaces')
  })

  it('disables the workspace select while workspaces load', () => {
    stubMe('editor')
    renderHeader({ workspaces: [], workspacesLoading: true, workspaceId: null })
    expect(screen.getByLabelText('Workspace')).toBeDisabled()
  })

  it('reports the chosen workspace', () => {
    stubMe('editor')
    const onWorkspaceChange = vi.fn()
    renderHeader(
      {
        workspaces: [
          { id: WORKSPACE_ID, name: 'Main workspace', slug: 'main' },
          { id: 'second', name: 'Second', slug: 'second' },
        ],
        onWorkspaceChange,
      },
    )
    fireEvent.change(screen.getByLabelText('Workspace'), { target: { value: 'second' } })
    expect(onWorkspaceChange).toHaveBeenCalledWith('second')
  })
})

describe('UserMenu', () => {
  it('shows the Auth0 user at once and switches to the /auth/me record when it loads', async () => {
    stubMe('editor')
    renderHeader()
    const trigger = screen.getByRole('button', { name: 'Account menu' })
    expect(trigger).toHaveTextContent('Test User')
    await waitFor(() => expect(trigger).toHaveTextContent('Db Name'))
    fireEvent.click(trigger)
    const menu = screen.getByRole('menu')
    expect(within(menu).getByText('Db Name')).toBeInTheDocument()
    expect(within(menu).getByText('db@example.com')).toBeInTheDocument()
  })

  it('signs out through the Auth0 SDK and closes on Escape', async () => {
    stubMe('editor')
    const logout = vi.fn(async () => {})
    renderHeader({}, { logout })
    const trigger = screen.getByRole('button', { name: 'Account menu' })
    fireEvent.click(trigger)
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    expect(logout).toHaveBeenCalledWith({ logoutParams: { returnTo: window.location.origin } })
  })
})
