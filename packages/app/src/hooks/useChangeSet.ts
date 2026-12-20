import { useMutation, useQueryClient } from '@tanstack/react-query'
import { applyOps, modelToPayload, payloadToModel } from '@roadmapsnap/core'
import { useApi } from './useApi'
import type { ApiWorkspaceWithProjects, ChangeSetBody } from '../api/client'

/**
 * The one roadmap write: posts a change set and refetches the workspace's snapshot. Errors stay on the mutation state
 * (ApiError with the API's code) so each surface decides how to show them.
 */
export function useChangeSet(workspaceId: string) {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: ChangeSetBody) => api.postChangeSet(workspaceId, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'projects'] })
    },
  })
}

/**
 * The snapshot as it will be once `body` is accepted: the same core applyOps the API runs, applied locally to the
 * cached payload. Fields the edit model does not carry (the workspace slug, a deliverable's extras) stay as loaded.
 * Null when the change set does not apply to what is cached (a stale version, say): then nothing is shown early.
 */
function applyLocally(previous: ApiWorkspaceWithProjects, body: ChangeSetBody): ApiWorkspaceWithProjects | null {
  const result = applyOps(payloadToModel(previous as unknown as Parameters<typeof payloadToModel>[0]), body.ops, {
    expected: body.expected,
  })
  if (!result.ok) return null
  const next = modelToPayload(result.model) as unknown as ApiWorkspaceWithProjects
  const loaded = new Map(previous.projects.map((project) => [project.id, project]))
  return {
    ...previous,
    workspace: { ...previous.workspace, ...next.workspace },
    groups: next.groups,
    projects: next.projects.map((project) => ({ ...loaded.get(project.id), ...project })),
  }
}

/**
 * useChangeSet for the marker drag, the one edit that does not wait for the server (UI-SPEC: optimistic for marker drag
 * only). onMutate shows the locally applied snapshot at once, so the bar, the KPI cards and the arrows re-render with
 * the drop; an error puts the snapshot taken before back; a success refetches the real one.
 */
export function useOptimisticChangeSet(workspaceId: string) {
  const api = useApi()
  const queryClient = useQueryClient()
  const queryKey = ['workspace', workspaceId, 'projects']
  return useMutation({
    mutationFn: (body: ChangeSetBody) => api.postChangeSet(workspaceId, body),
    onMutate: async (body: ChangeSetBody) => {
      // An answer to a refetch that started before the drop must not overwrite the optimistic snapshot.
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<ApiWorkspaceWithProjects>(queryKey)
      const next = previous ? applyLocally(previous, body) : null
      if (next) queryClient.setQueryData(queryKey, next)
      return { previous }
    },
    onError: (_error, _body, context) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey })
    },
  })
}
