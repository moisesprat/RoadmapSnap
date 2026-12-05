// Interface-only stub, committed with the failing tests (RED) so they fail on assertions rather than on a missing module.
import type { ApiWorkspaceWithProjects } from '../../api/client'

export interface AllDeliverablesDialogProps {
  open: boolean
  /** The loaded workspace payload: every deliverable and the groups they belong to. */
  payload: ApiWorkspaceWithProjects
  /** Opens the side panel on this deliverable. The dialog has already asked to close. */
  onEdit: (id: string) => void
  onClose: () => void
}

export default function AllDeliverablesDialog(_props: AllDeliverablesDialogProps) {
  return null
}
