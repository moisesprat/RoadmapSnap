import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ApiError, createApiClient, isoToLiteDate } from './client'

describe('ApiClient', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('throws ApiError when fetch returns a non-ok status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({ message: 'Forbidden' }),
      })
    )

    // Client validates JWT shape (three segments) before fetch; use a dummy JWT-shaped string.
    const client = createApiClient(() => Promise.resolve('header.payload.signature'))

    await expect(client.getWorkspaces()).rejects.toThrow(ApiError)
    await expect(client.getWorkspaces()).rejects.toMatchObject({
      status: 403,
      message: 'Forbidden',
    })
  })
})

const TOKEN = 'header.payload.signature'
const BODY = { ops: [{ op: 'task.update', id: 'p1', patch: { name: 'New' } }], expected: { p1: 3 } }

describe('request (through postChangeSet)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('posts the change set as JSON to the workspace endpoint and resolves with the parsed result', async () => {
    const result = { changeSetId: 'c1', created: {}, versions: { p1: 4 }, inverse: [], warnings: [] }
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(result), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const client = createApiClient(() => Promise.resolve(TOKEN))

    await expect(client.postChangeSet('w1', BODY)).resolves.toEqual(result)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/workspaces/w1/changesets',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(BODY) }),
    )
  })

  it('resolves with undefined on a 204 empty body (CR-02)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })))

    const client = createApiClient(() => Promise.resolve(TOKEN))

    await expect(client.postChangeSet('w1', BODY)).resolves.toBeUndefined()
  })

  it('still parses JSON for responses that have a body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ projects: [] }), { status: 200 })))

    const client = createApiClient(() => Promise.resolve(TOKEN))

    await expect(client.getWorkspaceProjects('w1')).resolves.toEqual({ projects: [] })
  })

  it('rejects a failed request with its status and message (CR-02)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'Workspace not found' }), { status: 404 })),
    )

    const client = createApiClient(() => Promise.resolve(TOKEN))

    await expect(client.postChangeSet('w1', BODY)).rejects.toMatchObject({ status: 404, message: 'Workspace not found' })
  })

  it('carries the API code and the errors array of a 409 CONFLICT', async () => {
    const errors = [{ code: 'CONFLICT', id: 'p1', expected: 3, actual: 4, message: 'Changed by someone else' }]
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Conflict', message: 'Changed by someone else', code: 'CONFLICT', errors }), {
          status: 409,
        }),
      ),
    )

    const client = createApiClient(() => Promise.resolve(TOKEN))
    const failure = await client.postChangeSet('w1', BODY).catch((e: unknown) => e)

    expect(failure).toBeInstanceOf(ApiError)
    expect(failure).toMatchObject({ status: 409, code: 'CONFLICT', message: 'Changed by someone else' })
    expect((failure as ApiError).details).toEqual(errors)
  })

  it('carries code CYCLE and the loop errors of a 422', async () => {
    const errors = [{ code: 'CYCLE', loop: ['A', 'B', 'A'], message: 'A depends on B depends on A' }]
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Unprocessable Entity', message: 'Cycle', code: 'CYCLE', errors }), {
          status: 422,
        }),
      ),
    )

    const client = createApiClient(() => Promise.resolve(TOKEN))
    const failure = (await client.postChangeSet('w1', BODY).catch((e: unknown) => e)) as ApiError

    expect(failure.status).toBe(422)
    expect(failure.code).toBe('CYCLE')
    expect(failure.details).toEqual(errors)
  })

  it('leaves code undefined and falls back message, then error, then statusText', async () => {
    const respond = (body: string, statusText: string) =>
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 500, statusText })))
    const client = createApiClient(() => Promise.resolve(TOKEN))
    const failure = async () => (await client.postChangeSet('w1', BODY).catch((e: unknown) => e)) as ApiError

    respond(JSON.stringify({ message: 'From message', error: 'Internal Server Error' }), 'Server Error')
    expect(await failure()).toMatchObject({ code: undefined, details: undefined, message: 'From message' })

    respond(JSON.stringify({ error: 'Internal Server Error' }), 'Server Error')
    expect(await failure()).toMatchObject({ code: undefined, message: 'Internal Server Error' })

    respond(JSON.stringify({}), 'Server Error')
    expect(await failure()).toMatchObject({ code: undefined, message: 'Server Error' })
  })

  it('keeps the status text when the error body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502, statusText: 'Bad Gateway' })))

    const client = createApiClient(() => Promise.resolve(TOKEN))
    const failure = (await client.postChangeSet('w1', BODY).catch((e: unknown) => e)) as ApiError

    expect(failure).toMatchObject({ status: 502, message: 'Bad Gateway' })
    expect(failure.code).toBeUndefined()
    expect(failure.details).toBeUndefined()
  })
})

describe('isoToLiteDate', () => {
  it.each([
    ['2026-03-31', '31/03/2026'],
    ['2024-02-29', '29/02/2024'],
    ['2026-12-31', '31/12/2026'],
    [null, ''],
    [undefined, ''],
    ['', ''],
  ])('maps %s to %s', (input, expected) => {
    expect(isoToLiteDate(input)).toBe(expected)
  })

  it('returns non-ISO strings unchanged so unexpected values stay visible', () => {
    expect(isoToLiteDate('31/03/2026')).toBe('31/03/2026')
    expect(isoToLiteDate('garbage')).toBe('garbage')
  })
})

describe('getWorkspaceProjects', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('returns the raw payload: ISO dates and nulls pass through unchanged', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          workspace: { id: 'w1', name: 'WS', slug: 'ws' },
          projects: [
            {
              id: 'p1',
              name: 'Project',
              milestones: { START: '2026-03-31', END: null },
            },
          ],
        }),
      })
    )

    const client = createApiClient(() => Promise.resolve('header.payload.signature'))
    const result = await client.getWorkspaceProjects('w1')

    expect(result.projects[0].milestones).toEqual({ START: '2026-03-31', END: null })
  })
})
