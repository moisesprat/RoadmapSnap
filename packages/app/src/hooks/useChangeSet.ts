import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useApi } from './useApi'
import type { ChangeSetBody } from '../api/client'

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
