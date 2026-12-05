// The undo toast (D-12, D-13, EDIT-06): after a panel save the toast offers Undo, and Undo posts exactly the inverse the
// API returned through the same change-set endpoint. The API is a stubbed fetch, so the request bodies are what is
// asserted.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import DeliverablePanel from './DeliverablePanel'
import { UndoToastProvider } from './UndoToast'
// The component source as text, for the reduced-motion check below (Vite's ?raw import; the app has no node types).
import toastSource from './UndoToast.tsx?raw'
import { useUndoToast } from '../../hooks/useUndoToast'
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
  vi.useRealTimers()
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

// ---- Lifetime, replacement, keyboard path and refused undo (Task 2) -------------------------------------------------

const OTHER_INVERSE = {
  ops: [{ op: 'task.delete', id: '00000000-0000-4000-8000-000000000102' }],
  expected: { '00000000-0000-4000-8000-000000000102': 1 },
}

// Raises toasts the way the surfaces do, with two text fields to type into.
function Driver() {
  const toast = useUndoToast()
  return (
    <>
      <button
        type="button"
        onClick={() =>
          toast.show({ message: 'Saved Customer Portal.', name: 'Customer Portal', workspaceId: WORKSPACE_ID, inverse: INVERSE })
        }
      >
        show first
      </button>
      <button
        type="button"
        onClick={() =>
          toast.show({ message: 'Saved Billing.', name: 'Billing', workspaceId: WORKSPACE_ID, inverse: OTHER_INVERSE })
        }
      >
        show second
      </button>
      <input aria-label="Typing" />
      <textarea aria-label="Typing area" />
      <div aria-label="Editable" contentEditable suppressContentEditableWarning tabIndex={0} />
    </>
  )
}

function renderDriver() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const view = render(
    <Auth0TestProvider>
      <QueryClientProvider client={client}>
        <UndoToastProvider>
          <Driver />
        </UndoToastProvider>
      </QueryClientProvider>
    </Auth0TestProvider>,
  )
  return { ...view, client }
}

const showFirst = () => fireEvent.click(screen.getByRole('button', { name: 'show first' }))
const flush = (ms = 1) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

describe('UndoToast lifetime', () => {
  it('disappears after 10 seconds', () => {
    vi.useFakeTimers()
    renderDriver()
    showFirst()
    expect(screen.getByRole('status')).toBeInTheDocument()
    advance(9_999)
    expect(screen.getByRole('status')).toBeInTheDocument()
    advance(1)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('pauses while the pointer is over the toast and restarts the full 10 seconds on leave', () => {
    vi.useFakeTimers()
    renderDriver()
    showFirst()
    advance(9_000)
    fireEvent.pointerEnter(screen.getByRole('status'))
    advance(60_000)
    expect(screen.getByRole('status')).toBeInTheDocument()
    fireEvent.pointerLeave(screen.getByRole('status'))
    advance(9_999)
    expect(screen.getByRole('status')).toBeInTheDocument()
    advance(1)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('pauses while focus is inside the toast and restarts the full 10 seconds on blur', () => {
    vi.useFakeTimers()
    renderDriver()
    showFirst()
    const undo = screen.getByRole('button', { name: 'Undo' })
    advance(9_000)
    fireEvent.focus(undo)
    advance(60_000)
    expect(screen.getByRole('status')).toBeInTheDocument()
    fireEvent.blur(undo)
    advance(9_999)
    expect(screen.getByRole('status')).toBeInTheDocument()
    advance(1)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('removes Change undone. after 4 seconds', async () => {
    vi.useFakeTimers()
    const fetchMock = stubApi(() => ({ status: 200, body: UNDONE }))
    renderDriver()
    showFirst()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await flush(5)
    expect(screen.getByRole('status')).toHaveTextContent('Change undone.')
    advance(3_999)
    expect(screen.getByRole('status')).toBeInTheDocument()
    advance(1)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(postBodies(fetchMock)).toHaveLength(1)
  })

  it('the dismiss button removes the toast and hides the popover host', () => {
    renderDriver()
    showFirst()
    const host = screen.getByRole('status').closest('[popover]') as HTMLElement
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss message' }))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(host).toHaveAttribute('data-popover-open', 'false')
  })

  it('never takes focus', () => {
    renderDriver()
    ;(screen.getByRole('button', { name: 'show first' }) as HTMLElement).focus()
    showFirst()
    const host = screen.getByRole('status').closest('[popover]') as HTMLElement
    expect(host.contains(document.activeElement)).toBe(false)
  })

  it('is shown again, on top, whenever a dialog opens', async () => {
    renderDriver()
    showFirst()
    const host = screen.getByRole('status').closest('[popover]') as HTMLElement
    host.setAttribute('data-popover-open', 'false')
    const dialog = document.createElement('dialog')
    document.body.appendChild(dialog)
    dialog.showModal()
    await waitFor(() => expect(host).toHaveAttribute('data-popover-open', 'true'))
    dialog.remove()
  })
})

describe('UndoToast replacement (D-12: last change only)', () => {
  it('a second show() replaces the first toast, and only the second inverse can be sent', async () => {
    const fetchMock = stubApi(() => ({ status: 200, body: UNDONE }))
    renderDriver()
    showFirst()
    fireEvent.click(screen.getByRole('button', { name: 'show second' }))
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent('Saved Billing.')

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Change undone.'))
    const bodies = postBodies(fetchMock)
    expect(bodies).toEqual([OTHER_INVERSE])
  })
})

describe('UndoToast refused undo while the toast is replaced or dismissed (WR-05)', () => {
  // The first change-set POST (the undo) stays pending until `settle` is called.
  function stubPendingUndo(status: number, body: unknown) {
    let settle: () => void = () => {}
    const pending = new Promise<void>((resolve) => {
      settle = resolve
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown, init?: RequestInit) => {
        if (String(url).endsWith('/changesets') && init?.method === 'POST') {
          await pending
          return answer(status, body)
        }
        return answer(200, payload)
      }),
    )
    return settle
  }
  const CONFLICT = { message: 'Version mismatch', code: 'CONFLICT' }

  it('shows the error toast when the toast was replaced while the undo was in flight', async () => {
    const settle = stubPendingUndo(409, CONFLICT)
    renderDriver()
    showFirst()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Undoing…' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'show second' }))
    expect(screen.getByRole('status')).toHaveTextContent('Saved Billing.')

    await act(async () => {
      settle()
    })
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not undo. Someone else changed Customer Portal.')
  })

  it('shows the error toast when the toast was dismissed while the undo was in flight', async () => {
    const settle = stubPendingUndo(500, { message: 'Boom' })
    renderDriver()
    showFirst()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Undoing…' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss message' }))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    await act(async () => {
      settle()
    })
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not undo. Try again.')
  })
})

describe('UndoToast keyboard path', () => {
  it('Ctrl+Z presses Undo when focus is not in a text field, and a repeat sends nothing more', async () => {
    const fetchMock = stubApi(() => ({ status: 200, body: UNDONE }))
    renderDriver()
    showFirst()
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Change undone.'))
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    expect(postBodies(fetchMock)).toEqual([INVERSE])
  })

  it('Cmd+Z presses Undo too', async () => {
    const fetchMock = stubApi(() => ({ status: 200, body: UNDONE }))
    renderDriver()
    showFirst()
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true })
    await waitFor(() => expect(postBodies(fetchMock)).toEqual([INVERSE]))
  })

  it.each([['Typing'], ['Typing area']])('does nothing while typing in %s', (label) => {
    const fetchMock = stubApi(() => ({ status: 200, body: UNDONE }))
    renderDriver()
    showFirst()
    const field = screen.getByLabelText(label)
    field.focus()
    expect(document.activeElement).toBe(field)
    fireEvent.keyDown(field, { key: 'z', ctrlKey: true })
    fireEvent.keyDown(field, { key: 'z', metaKey: true })
    expect(postBodies(fetchMock)).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled()
  })

  it('does nothing while typing in a contenteditable element', () => {
    const fetchMock = stubApi(() => ({ status: 200, body: UNDONE }))
    renderDriver()
    showFirst()
    const editable = screen.getByLabelText('Editable')
    editable.focus()
    fireEvent.keyDown(editable, { key: 'z', ctrlKey: true })
    expect(postBodies(fetchMock)).toHaveLength(0)
  })

  it('ignores other keys and Ctrl+Shift+Z', () => {
    const fetchMock = stubApi(() => ({ status: 200, body: UNDONE }))
    renderDriver()
    showFirst()
    fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true })
    fireEvent.keyDown(document.body, { key: 'z' })
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, shiftKey: true })
    expect(postBodies(fetchMock)).toHaveLength(0)
  })
})

describe('UndoToast refused and failed undo (T-03-26, EDIT-06)', () => {
  it('a 409 CONFLICT refuses the undo with a role=alert toast that stays until dismissed', async () => {
    vi.useFakeTimers()
    const fetchMock = stubApi(() => ({ status: 409, body: { message: 'Version mismatch', code: 'CONFLICT' } }))
    renderDriver()
    showFirst()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await flush(5)

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Could not undo. Someone else changed Customer Portal. Refresh to see their version.')
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    await flush(60_000)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    // Exactly the refused request: nothing was retried or overwritten.
    expect(postBodies(fetchMock)).toEqual([INVERSE])

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss message' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('Refresh refetches the workspace projects', async () => {
    stubApi(() => ({ status: 409, body: { message: 'Version mismatch', code: 'CONFLICT' } }))
    const { client } = renderDriver()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    showFirst()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh' }))
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['workspace', WORKSPACE_ID, 'projects'] })
  })

  it('any other failure reads Could not undo. Try again.', async () => {
    stubApi(() => ({ status: 500, body: { message: 'boom' } }))
    renderDriver()
    showFirst()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not undo. Try again.')
    expect(screen.queryByRole('button', { name: 'Refresh' })).not.toBeInTheDocument()
  })

  it('shows Undoing… and disables the button while the undo is in flight', async () => {
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const fetchMock = vi.fn(async (url: unknown, init?: RequestInit) => {
      if (String(url).endsWith('/changesets') && init?.method === 'POST') {
        await gate
        return answer(200, UNDONE)
      }
      return answer(200, payload)
    })
    vi.stubGlobal('fetch', fetchMock)
    renderDriver()
    showFirst()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    const pending = await screen.findByRole('button', { name: 'Undoing…' })
    expect(pending).toBeDisabled()
    release?.()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Change undone.'))
  })
})

// Vitest hands CSS imports back empty, so index.css is read from disk. The app has no Node type declarations, so the fs
// module is reached through a dynamic import of a variable.
const FS_MODULE = 'node:fs'
const appRoot = decodeURIComponent(import.meta.url.replace(/^file:\/\//, '')).replace(/src\/components\/edit\/[^/]*$/, '')
let indexCss = ''

describe('UndoToast reduced motion', () => {
  beforeAll(async () => {
    const fs = await import(/* @vite-ignore */ FS_MODULE)
    indexCss = fs.readFileSync(appRoot + 'src/index.css', 'utf8') as string
  })

  it('reads the stylesheet that styles the toast (a missing file must not pass vacuously)', () => {
    expect(indexCss).toContain('.saas-toast')
  })

  it('has no transition or animation outside the no-preference media query', () => {
    expect(toastSource).not.toMatch(/\btransition\b|\banimate-|\bduration-/)
    const withoutMotion = indexCss.replace(
      /@media \(prefers-reduced-motion: no-preference\)\s*\{(?:[^{}]|\{[^{}]*\})*\}/g,
      '',
    )
    expect(withoutMotion).not.toMatch(/\.saas-toast[^{]*\{[^}]*(animation|transition)/)
  })

  it('animates the toast in only under no-preference', () => {
    expect(indexCss).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*\{[^@]*\.saas-toast[^{]*\{[^}]*animation/)
  })
})
