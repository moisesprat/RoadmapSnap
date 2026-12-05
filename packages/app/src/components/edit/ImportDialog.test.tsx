// The Lite import dialog (D-17..D-21, IMP-01, IMP-02): choose a config.js, the server's report and preview, name the
// workspace, create it. The API is a stubbed fetch with a small in-memory "server", so the request bodies are what is
// asserted. The page tests render DashboardPage to prove the new workspace is selected and the notice shows.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ImportDialog from './ImportDialog'
import DashboardPage from '../../pages/DashboardPage'
import { Auth0TestProvider } from '../../test/auth0Stub'
import { LiteRoadmapView } from '../lite/LiteRoadmapView'
import type { LiteImportEntry, LiteImportPreview } from '../../api/client'
// @ts-ignore Lite fixtures are plain JavaScript without declarations
import { minimalConfig } from '../../../../../tests/fixtures/config.minimal.js'
// @ts-ignore
import { canonicalRoadmap, roadmapToApi } from '../../../../../tests/helpers/roadmapToApi.js'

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

function apiToRoadmapForTest() {
  return canonicalRoadmap(minimalConfig)
}

function entry(message: string, overrides: Partial<LiteImportEntry> = {}): LiteImportEntry {
  return { code: 'X', message, path: null, line: null, ...overrides }
}

function reportBody(
  errors: LiteImportEntry[],
  warnings: LiteImportEntry[],
  counts = { deliverables: 3, groups: 2, dependencies: 1 },
): LiteImportPreview {
  return previewBody({ preview: errors.length > 0 ? null : roadmapToApi(minimalConfig), report: { errors, warnings, counts } })
}

/** Opens the dialog on a server that answers `body` to the preview and waits for the review step. */
async function openReview(body: LiteImportPreview) {
  const server = newServer()
  server.preview = () => ({ status: 200, body })
  stubServer(server)
  const view = renderDialog()
  chooseFile(makeFile('config.js', SOURCE))
  await screen.findByLabelText('Workspace name')
  return { ...view, server, dialog: document.querySelector('dialog') as HTMLElement }
}

describe('ImportDialog report (D-19, D-20)', () => {
  it('lists Errors before Warnings, each item with its label, icon, message and location', async () => {
    const { dialog } = await openReview(
      reportBody(
        [entry('CONFIG.TITLE is not a string.', { line: 12 }), entry('Two deliverables are named "A". Names must be unique.', { path: 'DELIVERABLES[3].milestones' })],
        [entry('"B": milestone "M1" is dated before "START".', { line: 40 })],
      ),
    )
    const report = within(dialog).getByRole('region', { name: 'Import report' })
    const errorsHeading = within(report).getByRole('heading', { name: 'Errors (2)' })
    const warningsHeading = within(report).getByRole('heading', { name: 'Warnings (1)' })
    expect(errorsHeading.compareDocumentPosition(warningsHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const items = within(report).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(within(items[0]).getByText('Error')).toBeInTheDocument()
    expect(within(items[0]).getByText('CONFIG.TITLE is not a string.')).toBeInTheDocument()
    expect(within(items[0]).getByText('Line 12')).toBeInTheDocument()
    expect(within(items[1]).getByText('Error')).toBeInTheDocument()
    expect(within(items[1]).getByText('DELIVERABLES[3].milestones')).toBeInTheDocument()
    expect(within(items[2]).getByText('Warning')).toBeInTheDocument()
    expect(within(items[2]).getByText('Line 40')).toBeInTheDocument()

    // The error icon is danger text; the warning icon is neutral.
    expect(items[0].querySelector('svg[data-icon="error"]')?.getAttribute('class')).toContain('text-danger-text')
    const warningIcon = items[2].querySelector('svg[data-icon="warning"]')
    expect(warningIcon).not.toBeNull()
    expect(warningIcon?.getAttribute('class') ?? '').not.toContain('text-danger-text')
  })

  it('scrolls the report at max-h-60 on bg-bg-secondary rows', async () => {
    const { dialog } = await openReview(reportBody([entry('Bad.', { line: 1 })], []))
    const report = within(dialog).getByRole('region', { name: 'Import report' })
    expect(report.className).toContain('max-h-60')
    expect(report.className).toContain('overflow-y-auto')
    expect(within(report).getAllByRole('listitem')[0].className).toContain('bg-bg-secondary')
  })

  it('replaces the preview with the fix line and disables Create workspace when there are errors', async () => {
    const { dialog } = await openReview(reportBody([entry('One.', { line: 1 }), entry('Two.', { line: 2 })], [entry('Careful.')]))
    expect(within(dialog).getByText('Fix 2 errors in your file, then choose it again.')).toBeInTheDocument()
    expect(dialog.querySelector('.lite-area')).toBeNull()
    expect(within(dialog).queryByText('Preview')).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Create workspace' })).toBeDisabled()
  })

  it('reads "Fix 1 error" for a single error', async () => {
    const { dialog } = await openReview(reportBody([entry('Only one.', { line: 3 })], []))
    expect(within(dialog).getByText('Fix 1 error in your file, then choose it again.')).toBeInTheDocument()
  })

  it('never blocks on warnings: the list, the preview and an enabled Create workspace all show', async () => {
    const { dialog } = await openReview(reportBody([], [entry('Heads up.', { line: 9 })]))
    expect(within(dialog).getByRole('heading', { name: 'Warnings (1)' })).toBeInTheDocument()
    expect(within(dialog).queryByRole('heading', { name: /^Errors/ })).toBeNull()
    expect(dialog.querySelector('.lite-area')).not.toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Create workspace' })).toBeEnabled()
  })

  it('says "No errors or warnings." when the report is empty', async () => {
    const { dialog } = await openReview(reportBody([], []))
    expect(within(dialog).getByText('No errors or warnings.')).toBeInTheDocument()
    expect(within(dialog).queryByRole('heading', { name: /^(Errors|Warnings)/ })).toBeNull()
  })

  it('shows an error message with no location as plain text', async () => {
    const { dialog } = await openReview(reportBody([entry('This file needs 501 changes to import and at most 500 are allowed at once.', { code: 'TOO_LARGE' })], []))
    const item = within(dialog).getAllByRole('listitem')[0]
    expect(within(item).getByText(/needs 501 changes/)).toBeInTheDocument()
    expect(within(item).queryByText(/^Line /)).toBeNull()
  })
})

describe('ImportDialog counts, name and preview (D-20)', () => {
  it('reads the singular forms', async () => {
    const { dialog } = await openReview(reportBody([], [], { deliverables: 1, groups: 1, dependencies: 1 }))
    expect(within(dialog).getByText('1 deliverable, 1 group, 1 dependency')).toBeInTheDocument()
  })

  it('reads the plural forms, with zero as plural', async () => {
    const { dialog } = await openReview(reportBody([], [], { deliverables: 3, groups: 2, dependencies: 0 }))
    expect(within(dialog).getByText('3 deliverables, 2 groups, 0 dependencies')).toBeInTheDocument()
  })

  it('blocks Create workspace with "Enter a workspace name." when the name is cleared', async () => {
    const { dialog } = await openReview(reportBody([], []))
    const name = within(dialog).getByLabelText('Workspace name')
    expect(name).toHaveValue('Imported roadmap')
    expect(within(dialog).queryByText('Enter a workspace name.')).toBeNull()
    fireEvent.change(name, { target: { value: '   ' } })
    expect(within(dialog).getByText('Enter a workspace name.')).toBeInTheDocument()
    expect(name).toHaveAttribute('aria-invalid', 'true')
    expect(within(dialog).getByRole('button', { name: 'Create workspace' })).toBeDisabled()
    fireEvent.change(name, { target: { value: 'Back' } })
    expect(within(dialog).queryByText('Enter a workspace name.')).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Create workspace' })).toBeEnabled()
  })

  it('titles the preview and holds it in a bordered max-h-[60vh] container inside the max-w-6xl, max-h-[90vh] dialog', async () => {
    const { dialog } = await openReview(reportBody([], []))
    expect(within(dialog).getByRole('heading', { name: 'Preview' })).toBeInTheDocument()
    expect(within(dialog).getByText('This is how the roadmap will look. Nothing is saved until you create the workspace.')).toBeInTheDocument()
    const holder = dialog.querySelector('.lite-area')!.parentElement as HTMLElement
    expect(holder.className).toContain('max-h-[60vh]')
    expect(holder.className).toContain('border')
    expect(dialog.className).toContain('max-w-6xl')
    expect(dialog.innerHTML).toContain('max-h-[90vh]')
  })

  it("changes the preview's own view with its filter and zoom controls and never the page's", async () => {
    const server = newServer()
    stubServer(server)
    const config = apiToRoadmapForTest()
    const noop = () => {}
    render(
      wrap(
        <>
          <div id="page">
            <LiteRoadmapView config={config} today="15/04/2026" theme="light" onThemeChange={noop} onExportError={noop} />
          </div>
          <ImportDialog open today="15/04/2026" theme="light" onThemeChange={noop} onClose={noop} onImported={noop} />
        </>,
      ),
    )
    chooseFile(makeFile('config.js', SOURCE))
    await screen.findByLabelText('Workspace name')
    const active = (root: string) => (document.querySelector(`${root} .zoom-btn.active`) as HTMLElement).textContent
    const pageZoom = active('#page')
    const other = Array.from(document.querySelectorAll('dialog .zoom-btn')).find((b) => b.textContent !== active('dialog')) as HTMLElement
    fireEvent.click(other)
    expect(active('dialog')).toBe(other.textContent)
    expect(active('#page')).toBe(pageZoom)
    // Typing in the preview's search box does not reach the page's.
    const search = (root: string) => document.querySelector(`${root} .filter-bar input[type="text"], ${root} .filter-bar input[type="search"]`) as HTMLInputElement
    fireEvent.change(search('dialog'), { target: { value: 'zzz' } })
    expect(search('dialog').value).toBe('zzz')
    expect(search('#page').value).toBe('')
  })
})
