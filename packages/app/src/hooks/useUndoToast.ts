// The undo toast's public hook and the undo action behind it (D-12, D-13). Surfaces call useUndoToast() and hand over
// the inverse change set the API returned; the provider in components/edit/UndoToast.tsx shows one toast at a time.
// Undo posts that inverse through useChangeSet, the same endpoint, role check and version check as any edit (T-03-26),
// and never builds ops or ids of its own. Without a provider the hook is a no-op, so a surface that renders on its own
// (a test, a story) needs no setup.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../api/client'
import type { ChangeSetBody } from '../api/client'
import { useChangeSet } from './useChangeSet'

export interface UndoToastInput {
  /** The confirmation text: `Saved {name}.`, `Added {name}.`, `Deleted {name}.`. */
  message: string
  /** The changed item's name, for the refused-undo message. */
  name: string
  workspaceId: string
  /** The inverse change set from the API's answer. Undo posts it unchanged. */
  inverse: ChangeSetBody
}

export interface ErrorToastInput {
  message: string
  /** Shows a Refresh button that runs this. */
  onRefresh?: () => void
}

export interface UndoToastApi {
  show: (input: UndoToastInput) => void
  showError: (input: ErrorToastInput) => void
}

export interface UndoToastState {
  kind: 'undo'
  id: number
  message: string
  name: string
  workspaceId: string
  /** Null when the API sent nothing to undo with: the toast confirms the change and offers no Undo. */
  inverse: ChangeSetBody | null
}

export interface ErrorToastState {
  kind: 'error'
  id: number
  message: string
  onRefresh?: () => void
}

export type ToastState = UndoToastState | ErrorToastState

const NO_TOAST: UndoToastApi = { show: () => {}, showError: () => {} }

export const UndoToastContext = createContext<UndoToastApi>(NO_TOAST)

/** `show({ message, name, workspaceId, inverse })` after a successful change set; `showError({ message, onRefresh? })`. */
export function useUndoToast(): UndoToastApi {
  return useContext(UndoToastContext)
}

/** Whether the API's inverse holds something to post. */
export function hasInverse(inverse: unknown): inverse is ChangeSetBody {
  return (
    typeof inverse === 'object' && inverse !== null && Array.isArray((inverse as { ops?: unknown }).ops) &&
    (inverse as { ops: unknown[] }).ops.length > 0
  )
}

export type UndoPhase = 'idle' | 'undoing' | 'undone'

/**
 * The Undo button's behavior for one toast. It sends the inverse once: after the first press the phase is no longer
 * idle, so a second press, a Ctrl+Z repeat or a double click cannot send it again (EDIT-06). A conflict refuses the
 * undo and writes nothing; the toast becomes an error toast that stays until dismissed.
 *
 * The outcome is handled here from the mutateAsync promise, which settles even when this toast has been replaced or
 * dismissed while the undo was in flight (the per-mutate callbacks of TanStack Query do not run once the component that
 * called mutate has unmounted). A failed undo therefore always reaches the error toast, which lives in the provider.
 */
export function useToastUndo(toast: UndoToastState) {
  const { mutateAsync } = useChangeSet(toast.workspaceId)
  const queryClient = useQueryClient()
  const { showError } = useUndoToast()
  const [phase, setPhase] = useState<UndoPhase>('idle')
  const sentRef = useRef(false)
  const mountedRef = useRef(true)
  const { inverse, name, workspaceId } = toast

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const run = useCallback(
    async (body: ChangeSetBody) => {
      try {
        await mutateAsync(body)
        if (mountedRef.current) setPhase('undone')
      } catch (error) {
        if (error instanceof ApiError && error.status === 409 && error.code === 'CONFLICT') {
          showError({
            message: `Could not undo. Someone else changed ${name}. Refresh to see their version.`,
            onRefresh: () => {
              void queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'projects'] })
            },
          })
        } else {
          showError({ message: 'Could not undo. Try again.' })
        }
      }
    },
    [mutateAsync, name, queryClient, showError, workspaceId],
  )

  const undo = useCallback(() => {
    if (sentRef.current || inverse === null) return
    sentRef.current = true
    setPhase('undoing')
    void run(inverse)
  }, [inverse, run])

  return { phase, canUndo: phase === 'idle' && inverse !== null, undo }
}
