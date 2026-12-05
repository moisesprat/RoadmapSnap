// The Lite import dialog (D-17..D-21, IMP-01, IMP-02): choose a config.js, the server's report and preview, name the
// workspace, create it. The API is a stubbed fetch with a small in-memory "server", so the request bodies are what is
// asserted. The page tests render DashboardPage to prove the new workspace is selected and the notice shows.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ImportDialog from './ImportDialog'
import DashboardPage from '../../pages/DashboardPage'
import { Auth0TestProvider } from '../../test/auth0Stub'
import type { LiteImportPreview } from '../../api/client'
// @ts-ignore Lite fixtures are plain JavaScript without declarations
import { minimalConfig } from '../../../../../tests/fixtures/config.minimal.js'
// @ts-ignore
import { roadmapToApi } from '../../../../../tests/helpers/roadmapToApi.js'

// Real captures need a browser; the page mounts export controls that import html2canvas.
vi.mock('html2canvas', () => ({ default: vi.fn(() => Promise.reject(new Error('capture failed'))) }))

const WORKSPACE_ID = '00000000-0000-4000-8000-000000000001'
const NEW_WORKSPACE_ID = '00000000-0000-4000-8000-0000000000aa'
const ME = { sub: 's', email: 'e', name: 'n', preferences: { theme: 'light' }, role: 'editor', orgId: 'o', orgs: [] }
const SOURCE = "var CONFIG = { TITLE: 'Imported' };\n// a comment with café and 日本語\n"

function answer(status: number, body: unknown) {
  return { ok: status < 400, status, statusText: String(status), json: async () => body }
}

/** A File whose text() answers `text` (jsdom's Blob has no text()) and whose size can be set for the size limits. */
function makeFile(name: string, text: string, size?: number): File {
  const file = new File([text], name, { type: 'text/javascript' })
  Object.defineProperty(file, 'text', { value: async () => text })
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size })
  return file
}

function previewBody(overrides: Partial<LiteImportPreview> = {}): LiteImportPreview {
  return {
    preview: roadmapToApi(minimalConfig),
    report: { errors: [], warnings: [], counts: { deliverables: 3, groups: 2, dependencies: 1 } },
    suggestedName: 'Imported roadmap',
    ...overrides,
  }
}

interface Server {
  workspaces: { id: string; name: string; slug: string }[]
  /** The answer of POST /imports/lite/preview. */
  preview: () => { status: number; body: unknown }
  /** The answer of POST /imports/lite; the default adds the workspace to the list. */
  confirm?: (body: { name: string }) => { status: number; body: unknown }
  previewPosts: { filename: string; source: string }[]
  confirmPosts: { name: string; filename: string; source: string }[]
}

function newServer(): Server {
  return {
    workspaces: [{ id: WORKSPACE_ID, name: 'Main', slug: 'main' }],
    preview: () => ({ status: 200, body: previewBody() }),
    previewPosts: [],
    confirmPosts: [],
  }
}

function stubServer(server: Server) {
  const fetchMock = vi.fn(async (url: unknown, init?: RequestInit) => {
    const path = String(url)
    if (path.endsWith('/auth/me')) return answer(200, ME)
    if (path.endsWith('/imports/lite/preview') && init?.method === 'POST') {
      server.previewPosts.push(JSON.parse(String(init.body)))
      const reply = server.preview()
      return answer(reply.status, reply.body)
    }
    if (path.endsWith('/imports/lite') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Server['confirmPosts'][number]
      server.confirmPosts.push(body)
      if (server.confirm) {
        const reply = server.confirm(body)
        return answer(reply.status, reply.body)
      }
      const workspace = { id: NEW_WORKSPACE_ID, name: body.name, slug: 'imported-abc123' }
      server.workspaces.push(workspace)
      return answer(201, { workspace })
    }
    if (path.endsWith('/api/v1/workspaces')) return answer(200, { workspaces: server.workspaces })
    if (/\/api\/v1\/workspaces\/[^/]+\/projects$/.test(path)) return answer(200, roadmapToApi(minimalConfig))
    return answer(404, { message: 'Not found' })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function wrap(children: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <Auth0TestProvider>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </Auth0TestProvider>
  )
}

function renderDialog(props: Partial<React.ComponentProps<typeof ImportDialog>> = {}) {
  const onClose = vi.fn()
  const onImported = vi.fn()
  const view = render(
    wrap(
      <ImportDialog open today="15/04/2026" theme="light" onThemeChange={() => {}} onClose={onClose} onImported={onImported} {...props} />,
    ),
  )
  return { ...view, onClose, onImported }
}

function chooseFile(file: File) {
  const input = document.querySelector('dialog input[type="file"]') as HTMLInputElement
  fireEvent.change(input, { target: { files: [file] } })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-04-15T12:00:00Z'))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('ImportDialog tracer', () => {
  it('sends the chosen file text byte for byte as source and shows a read-only Lite preview', async () => {
    const server = newServer()
    stubServer(server)
    renderDialog()
    chooseFile(makeFile('config.js', SOURCE))

    const dialog = document.querySelector('dialog') as HTMLElement
    await waitFor(() => expect(dialog.querySelector('.lite-area')).not.toBeNull())
    expect(server.previewPosts).toEqual([{ filename: 'config.js', source: SOURCE }])

    const area = dialog.querySelector('.lite-area') as HTMLElement
    expect(area.hasAttribute('data-editable')).toBe(false)
    expect(area.querySelector('.export-controls')).toBeNull()
    expect(area.querySelector('.export-btn')).toBeNull()
    expect(area.querySelector('.page-footer')).toBeNull()
    expect(area.querySelector('.build-version')).toBeNull()
    // Lite's filter bar and timeline are there to explore.
    expect(area.querySelector('.filter-bar')).not.toBeNull()
    expect(area.querySelector('#timeline-section')).not.toBeNull()
  })

  it('names the dialog and offers a labelled close button', () => {
    stubServer(newServer())
    renderDialog()
    const dialog = screen.getByRole('dialog', { hidden: true })
    expect(within(dialog).getByRole('heading', { name: 'Import Lite config' })).toBeInTheDocument()
    expect(dialog.getAttribute('aria-labelledby')).toBe(within(dialog).getByRole('heading').id)
    expect(within(dialog).getByRole('button', { name: 'Close import dialog' })).toBeInTheDocument()
  })

  it('creates the workspace with the edited name and the same source, then hands it to the page', async () => {
    const server = newServer()
    stubServer(server)
    const { onImported } = renderDialog()
    chooseFile(makeFile('config.js', SOURCE))

    const name = await screen.findByLabelText('Workspace name')
    expect(name).toHaveValue('Imported roadmap')
    fireEvent.change(name, { target: { value: '  Q3 plan  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }))

    await waitFor(() => expect(onImported).toHaveBeenCalledTimes(1))
    expect(server.confirmPosts).toEqual([{ name: 'Q3 plan', filename: 'config.js', source: SOURCE }])
    expect(onImported).toHaveBeenCalledWith({ id: NEW_WORKSPACE_ID, name: 'Q3 plan', slug: 'imported-abc123' })
  })

  it('never executes the file in the browser: no eval, Function, script element or import of its text', async () => {
    const server = newServer()
    stubServer(server)
    const evalSpy = vi.spyOn(globalThis, 'eval')
    const appendSpy = vi.spyOn(document.head, 'appendChild')
    renderDialog()
    chooseFile(makeFile('config.js', 'window.__ran = true; var CONFIG = {};'))
    await waitFor(() => expect(document.querySelector('dialog .lite-area')).not.toBeNull())
    expect((window as unknown as { __ran?: boolean }).__ran).toBeUndefined()
    expect(evalSpy).not.toHaveBeenCalled()
    expect(appendSpy).not.toHaveBeenCalled()
    expect(document.querySelector('script')).toBeNull()
  })
})

describe('DashboardPage import flow', () => {
  it('selects the returned workspace and shows the notice after Create workspace', async () => {
    const server = newServer()
    stubServer(server)
    render(wrap(<DashboardPage />))

    fireEvent.click(await screen.findByRole('button', { name: 'Import Lite config' }))
    chooseFile(makeFile('config.js', SOURCE))
    const name = await screen.findByLabelText('Workspace name')
    fireEvent.change(name, { target: { value: 'Q3 plan' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }))

    const notice = await screen.findByText('Imported Q3 plan as a new workspace.')
    expect(notice.closest('[role="status"]')).not.toBeNull()
    const select = screen.getByLabelText('Workspace') as HTMLSelectElement
    await waitFor(() => expect(select.value).toBe(NEW_WORKSPACE_ID))
    expect(within(select).getByRole('option', { name: 'Q3 plan' })).toBeInTheDocument()
    // The dialog closed; no undo toast is offered, since no existing workspace changed.
    expect(document.querySelector('dialog[open]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })
})
