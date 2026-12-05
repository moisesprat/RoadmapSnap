// The thin SaaS header above the Lite area (D-02, D-04, UI-SPEC "Header, left to right"): product name, workspace
// select, flexible space, then Import Lite config, All deliverables, Add group and Add deliverable for editors and admins
// or the View only badge for viewers, and the account menu. It scrolls away with the page on purpose: Lite's .filter-bar pins itself at top: 10px, and a pinned
// header would cover it or force a different offset, which breaks parity. The header is `relative z-[110]`: a
// stacking context above Lite's sticky .filter-bar (z-index 100 in packages/tokens/lite.css), so the account menu
// dropdown, which is z-50 inside this context, paints over the filter bar. Import Lite config, All deliverables, Add
// group and Add deliverable only report the click; the page opens the matching dialog or the side panel, which render in the top layer
// (native dialogs) and never touch the Lite area's view state. Gating on the role is cosmetic: the API answers 403 to a
// viewer's write regardless.
import type { WorkspaceSummary } from '../../api/client'
import { useRole } from '../../hooks/useRole'
import ViewOnlyBadge from '../edit/ViewOnlyBadge'
import { ADD_DELIVERABLE_ID, primaryButton, secondaryButton } from './chromeClasses'
import UserMenu from './UserMenu'

interface SaasHeaderProps {
  workspaces: WorkspaceSummary[]
  workspacesLoading: boolean
  /** The selected workspace, or null while none is selected. */
  workspaceId: string | null
  onWorkspaceChange: (id: string) => void
  /** Editors' Add deliverable: the page opens the side panel in add mode. */
  onAddDeliverable: () => void
  /** Editors' Add group: the page opens the Groups dialog with its name field focused. */
  onAddGroup: () => void
  /** Editors' Import Lite config: the page opens the import dialog, which creates a new workspace. */
  onImport: () => void
  /** Editors' All deliverables: the page opens the dialog that lists every deliverable, hidden ones included. */
  onShowAll: () => void
}

export default function SaasHeader({
  workspaces,
  workspacesLoading,
  workspaceId,
  onWorkspaceChange,
  onAddDeliverable,
  onAddGroup,
  onImport,
  onShowAll,
}: SaasHeaderProps) {
  const { can } = useRole()
  const noWorkspaces = !workspacesLoading && workspaces.length === 0
  const selectDisabled = workspacesLoading || noWorkspaces
  const hasWorkspace = workspaceId !== null

  return (
    <header className="saas-header relative z-[110] border-b border-border bg-bg-white text-text-dark">
      <div className="mx-auto flex min-h-12 max-w-screen flex-wrap items-center gap-2 px-page py-2">
        <span className="text-18 font-600 leading-tight text-text-dark">RoadmapSnap</span>
        <select
          aria-label="Workspace"
          value={workspaceId ?? ''}
          disabled={selectDisabled}
          onChange={(e) => onWorkspaceChange(e.target.value)}
          title={workspaces.find((w) => w.id === workspaceId)?.name}
          className="order-last h-8 w-full max-w-[240px] truncate rounded-sm border border-border bg-bg-white px-2 text-14 font-400 text-text-dark disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:order-none md:w-auto"
        >
          {noWorkspaces ? (
            <option value="">No workspaces</option>
          ) : (
            <>
              {workspaceId === null && <option value="">Select workspace</option>}
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </>
          )}
        </select>
        <div className="flex-1" />
        {can('editor') ? (
          <>
            <button type="button" className={secondaryButton} disabled={!hasWorkspace} onClick={onImport}>
              Import Lite config
            </button>
            <button type="button" className={secondaryButton} disabled={!hasWorkspace} onClick={onShowAll}>
              All deliverables
            </button>
            <button type="button" className={secondaryButton} disabled={!hasWorkspace} onClick={onAddGroup}>
              Add group
            </button>
            <button
              id={ADD_DELIVERABLE_ID}
              type="button"
              className={primaryButton}
              disabled={!hasWorkspace}
              onClick={onAddDeliverable}
            >
              Add deliverable
            </button>
          </>
        ) : (
          <ViewOnlyBadge />
        )}
        <UserMenu />
      </div>
    </header>
  )
}
