import { expect, type BrowserContext, type Page } from '@playwright/test'
import { FIXED_NOW } from './lite'
// @ts-ignore plain JavaScript test helper without declarations
import { roadmapToApi } from '../../../tests/helpers/roadmapToApi.js'

/** The SaaS page (parity.html: the real DashboardPage with a stub Auth0 context), served on 4303 by playwright.config. */
export const SAAS_URL = 'http://127.0.0.1:4303/parity.html'

const ORG_ID = '00000000-0000-4000-8000-0000000000a1'

export interface InstallApiStubsOptions {
  config: unknown
  theme: string
  role?: 'viewer' | 'editor' | 'admin'
  /** Served for GET .../projects instead of roadmapToApi(config): an import preview is already in the API shape. */
  payload?: any
}

const patchBodies = new WeakMap<Page, unknown[]>()
const changeSetBodies = new WeakMap<Page, unknown[]>()

/** The JSON bodies of every PATCH /auth/me the page sent, in order. */
export function recordedPatches(page: Page): unknown[] {
  return patchBodies.get(page) ?? []
}

/** The JSON bodies of every POST /api/v1/workspaces/:id/changesets the page sent, in order. */
export function recordedChangeSets(page: Page): any[] {
  return changeSetBodies.get(page) ?? []
}

/**
 * Answers the four API routes the SaaS page calls, with the same canonical data Lite renders: GET /auth/me, PATCH
 * /auth/me (recorded and echoed), GET /api/v1/workspaces and GET /api/v1/workspaces/:id/projects (roadmapToApi), and
 * the change-set route: POST .../changesets is recorded and answered like the API does (200 with the new versions and
 * the inverse), and a milestone.set op is applied to the served snapshot, so the refetch that follows a save shows the
 * saved state instead of snapping the marker back.
 */
export async function installApiStubs(
  page: Page,
  { config, theme, role = 'editor', payload: given }: InstallApiStubsOptions,
): Promise<void> {
  const payload = structuredClone(given ?? roadmapToApi(config))
  const changeSets: unknown[] = []
  changeSetBodies.set(page, changeSets)
  let preferences = { theme }
  const recorded: unknown[] = []
  patchBodies.set(page, recorded)

  await page.route('**/auth/me', async (route) => {
    const request = route.request()
    if (request.method() === 'PATCH') {
      const body = request.postDataJSON() as { preferences?: { theme: string } }
      recorded.push(body)
      if (body.preferences) preferences = { ...preferences, ...body.preferences }
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ sub: 'parity|user', email: 'parity@example.test', name: 'Parity User', preferences }),
      })
    }
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        sub: 'parity|user',
        email: 'parity@example.test',
        name: 'Parity User',
        preferences,
        role,
        orgId: ORG_ID,
        orgs: [{ id: ORG_ID, name: 'Parity Org', role }],
      }),
    })
  })
  await page.route('**/api/v1/workspaces', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        workspaces: [{ id: payload.workspace.id, name: payload.workspace.name, slug: payload.workspace.slug }],
      }),
    }),
  )
  await page.route('**/api/v1/workspaces/*/projects', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(payload) }),
  )
  await page.route('**/api/v1/workspaces/*/changesets', (route) => {
    const body = route.request().postDataJSON() as { ops: any[] }
    changeSets.push(body)
    const versions: Record<string, number> = {}
    for (const op of body.ops) {
      if (op.op !== 'milestone.set') continue
      const project = payload.projects.find((p: any) => p.id === op.task)
      if (!project) continue
      project.milestones = { ...project.milestones, [op.key]: op.date }
      project.version += 1
      versions[project.id] = project.version
    }
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        changeSetId: '00000000-0000-4000-8000-0000000000c1',
        created: {},
        versions,
        inverse: { ops: [], expected: {} },
        warnings: [],
      }),
    })
  })
}

export interface OpenSaasOptions {
  config: unknown
  theme: string
  role?: 'viewer' | 'editor' | 'admin'
  /** The workspace payload to serve; defaults to roadmapToApi(config). */
  payload?: any
  /** The frozen clock; defaults to FIXED_NOW. */
  now?: Date
}

/**
 * Opens the SaaS page rendering `config` (served through the stubbed API) in `theme`, with the clock frozen like
 * openLite. Resolves once the Lite area is drawn and fonts are loaded.
 */
export async function openSaas(
  context: BrowserContext,
  { config, theme, role, payload, now = FIXED_NOW }: OpenSaasOptions,
  baseUrl: string = SAAS_URL,
): Promise<Page> {
  const page = await context.newPage()
  await page.clock.setFixedTime(now)
  await page.addInitScript((t) => localStorage.setItem('roadmapsnap-theme', t), theme)
  await installApiStubs(page, { config, theme, role, payload })
  await page.goto(baseUrl)
  await page.waitForSelector('.lite-area .summary-dashboard')
  // The version line differs between the products; hide it but keep its layout space, as openLite does for Lite.
  const buildText = await page.locator('.build-version').textContent()
  expect(buildText).toMatch(/^v.+ · Build /)
  await page.addStyleTag({ content: '.build-version { visibility: hidden !important; }' })
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
  })
  return page
}
