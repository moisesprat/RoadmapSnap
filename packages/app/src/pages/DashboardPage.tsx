import { useMemo, useState } from 'react'
import { useAuth0 } from '@auth0/auth0-react'
import { useQueryClient } from '@tanstack/react-query'
import { apiToRoadmap, formatDDMMYYYY, formatDateDisplay, isoToLite } from '@roadmapsnap/core'
import { ApiError } from '../api/client'
import { LiteRoadmapView } from '../components/lite/LiteRoadmapView'
import {
  LoadError,
  LoadingSkeleton,
  NoticeRegion,
  NoWorkspaces,
  SessionExpired,
  WorkflowNotConfigured,
} from '../components/layout/PageStates'
import type { Notice } from '../components/layout/PageStates'
import SaasHeader from '../components/layout/SaasHeader'
import AllDeliverablesDialog from '../components/edit/AllDeliverablesDialog'
import DeliverablePanel from '../components/edit/DeliverablePanel'
import GroupsDialog from '../components/edit/GroupsDialog'
import ImportDialog from '../components/edit/ImportDialog'
import { UndoToastProvider } from '../components/edit/UndoToast'
import { useOptimisticChangeSet } from '../hooks/useChangeSet'
import { useRole } from '../hooks/useRole'
import { useTheme } from '../hooks/useTheme'
import { useUndoToast } from '../hooks/useUndoToast'
import { useWorkspaceProjects, useWorkspaces } from '../hooks/useWorkspace'

const PNG_EXPORT_FAILED = 'PNG export failed. Try again.'
const NO_DELIVERABLES_EDITOR =
  'This workspace has no deliverables yet. Use Add deliverable to create the first one, or Import Lite config to start from an existing roadmap.'
const NO_DELIVERABLES_VIEWER = 'This workspace has no deliverables yet.'

// The SaaS page: workspaces and projects load through TanStack Query, core apiToRoadmap turns the raw ISO payload into
// the Lite config (D-15), and LiteRoadmapView renders Lite's page for it (D-02). Loading, error and empty states and
// the notice region come from PageStates; the theme comes from useTheme.
export default function DashboardPage() {
  return (
    <UndoToastProvider>
      <DashboardPageContent />
    </UndoToastProvider>
  )
}

function DashboardPageContent() {
  const { loginWithRedirect } = useAuth0()
  const { can } = useRole()
  const { theme, setTheme, notice: themeNotice, dismissNotice } = useTheme()
  const {
    data: workspacesData,
    isLoading: workspacesLoading,
    error: workspacesError,
    refetch: refetchWorkspaces,
  } = useWorkspaces()
  const workspaces = workspacesData?.workspaces ?? []
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null)
  const workspaceId = selectedWorkspaceId ?? workspaces[0]?.id ?? null
  const {
    data: projectsData,
    isLoading: projectsLoading,
    error: projectsError,
    refetch: refetchProjects,
  } = useWorkspaceProjects(workspaceId)
  const [exportFailed, setExportFailed] = useState(false)
  // The deliverable open in the side panel (D-01), by id so a refetch cannot swap it for another one.
  const [editingId, setEditingId] = useState<string | null>(null)
  // The header's Add deliverable opens the same panel in add mode.
  const [adding, setAdding] = useState(false)
  // The header's Add group opens the Groups dialog, where groups are also renamed, moved and deleted (D-05).
  const [groupsOpen, setGroupsOpen] = useState(false)
  // The header's All deliverables lists every deliverable, hidden ones included, and opens the panel on the chosen one.
  const [allOpen, setAllOpen] = useState(false)
  // The header's Import Lite config opens the import dialog; a finished import leaves its notice until it is dismissed.
  const [importOpen, setImportOpen] = useState(false)
  const [importedNotice, setImportedNotice] = useState<string | null>(null)
  // Set when the panel was opened from a marker press: the milestone whose date input takes focus.
  const [focusKey, setFocusKey] = useState<string | undefined>(undefined)
  const undoToast = useUndoToast()
  const moveMilestone = useOptimisticChangeSet(workspaceId ?? '')
  const queryClient = useQueryClient()

  const today = formatDDMMYYYY(new Date())
  const config = useMemo(() => (projectsData ? apiToRoadmap(projectsData, { today }) : null), [projectsData, today])

  function selectWorkspace(id: string) {
    setSelectedWorkspaceId(id)
    setExportFailed(false)
    setEditingId(null)
    setAdding(false)
    setGroupsOpen(false)
    setAllOpen(false)
    setImportOpen(false)
    setImportedNotice(null)
    setFocusKey(undefined)
  }

  // The import dialog is a native dialog (top layer), so it lives with the header and shows over every page state.
  const header = (
    <>
      <SaasHeader
        workspaces={workspaces}
        workspacesLoading={workspacesLoading}
        workspaceId={workspaceId}
        onWorkspaceChange={selectWorkspace}
        onAddDeliverable={() => setAdding(true)}
        onAddGroup={() => setGroupsOpen(true)}
        onImport={() => setImportOpen(true)}
        onShowAll={() => setAllOpen(true)}
      />
      {can('editor') && (
        <ImportDialog
          open={importOpen}
          today={today}
          theme={theme}
          onThemeChange={setTheme}
          onClose={() => setImportOpen(false)}
          onImported={(workspace) => {
            // Import only ever creates: select the new workspace and say so. Nothing existing changed, so no undo toast.
            selectWorkspace(workspace.id)
            setImportedNotice(`Imported ${workspace.name} as a new workspace.`)
          }}
        />
      )}
    </>
  )

  const error = workspacesError ?? projectsError
  if (error) {
    if (error instanceof ApiError && error.status === 401) {
      return (
        <>
          {header}
          <SessionExpired onSignIn={() => void loginWithRedirect()} />
        </>
      )
    }
    return (
      <>
        {header}
        <LoadError
          message={error.message}
          onRetry={() => {
            void refetchWorkspaces()
            if (workspaceId) void refetchProjects()
          }}
        />
      </>
    )
  }
  if (workspacesLoading || (workspaceId && projectsLoading)) {
    return (
      <>
        {header}
        <LoadingSkeleton />
      </>
    )
  }
  if (workspaces.length === 0) {
    return (
      <>
        {header}
        <NoWorkspaces />
      </>
    )
  }
  if (!projectsData || !config) {
    // A workspace whose projects cannot be requested (its id is not a UUID) never loads; say so instead of spinning.
    return (
      <>
        {header}
        <LoadError onRetry={() => void refetchWorkspaces()} />
      </>
    )
  }
  if ((projectsData.workspace?.workflow_definition?.length ?? 0) === 0) {
    return (
      <>
        {header}
        <WorkflowNotConfigured />
      </>
    )
  }

  const notices: Notice[] = []
  if (importedNotice) notices.push({ id: 'imported', text: importedNotice, onDismiss: () => setImportedNotice(null) })
  if (projectsData.projects.length === 0) {
    notices.push({ id: 'no-deliverables', text: can('editor') ? NO_DELIVERABLES_EDITOR : NO_DELIVERABLES_VIEWER })
  }
  if (exportFailed) notices.push({ id: 'png', text: PNG_EXPORT_FAILED, onDismiss: () => setExportFailed(false) })
  if (themeNotice) notices.push({ id: 'theme', text: themeNotice, onDismiss: dismissNotice })

  // Editors open the panel from the Lite area; viewers get no editing prop and so Lite's plain view (D-04). The API
  // refuses a viewer's write regardless. Names are unique within a workspace (D-16), so a name finds its deliverable.
  const editing = can('editor')
    ? {
        onEditDeliverable: (name: string) => {
          const found = projectsData.projects.find((p) => p.name === name)
          if (found) {
            setFocusKey(undefined)
            setEditingId(found.id)
          }
        },
        // D-06: a dragged marker saves one milestone.set with the loaded version, shown at once through the optimistic
        // cache. False means nothing was sent (the date did not change, the deliverable is gone, or the previous move is
        // still saving), so the marker snaps back. A failure puts the cache and the marker back and says why.
        onMoveMilestone: (
          { name, key, date }: { name: string; key: string; date: string },
          { revert }: { revert: () => void },
        ) => {
          const found = projectsData.projects.find((p) => p.name === name)
          if (!found || !workspaceId || found.milestones[key] === date || moveMilestone.isPending) return false
          moveMilestone.mutate(
            { ops: [{ op: 'milestone.set', task: found.id, key, date }], expected: { [found.id]: found.version } },
            {
              onSuccess: (result) =>
                undoToast.show({
                  message: `Moved ${key} for ${name} to ${formatDateDisplay(isoToLite(date))}.`,
                  name,
                  workspaceId,
                  inverse: result.inverse,
                }),
              onError: (error) => {
                revert()
                if (error instanceof ApiError && error.status === 409 && error.code === 'CONFLICT') {
                  undoToast.showError({
                    message: `Someone else changed ${name}. Refresh to see their version.`,
                    onRefresh: () => {
                      void queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'projects'] })
                    },
                  })
                } else {
                  undoToast.showError({ message: 'Could not move the milestone. Try again.' })
                }
              },
            },
          )
          return true
        },
        // A press under 3px of movement: the panel opens with that milestone's date input focused.
        onOpenAtMilestone: ({ name, key }: { name: string; key: string }) => {
          const found = projectsData.projects.find((p) => p.name === name)
          if (!found) return
          setFocusKey(key)
          setEditingId(found.id)
        },
      }
    : undefined
  const editingProject = editingId ? projectsData.projects.find((p) => p.id === editingId) : undefined

  return (
    <>
      {header}
      <NoticeRegion notices={notices} />
      <LiteRoadmapView
        config={config}
        today={today}
        theme={theme}
        onThemeChange={setTheme}
        // LiteExportControls logs the error as Lite does; the page tells the user.
        onExportError={() => setExportFailed(true)}
        resetKey={workspaceId ?? ''}
        editing={editing}
      />
      {editing && workspaceId && (
        <DeliverablePanel
          open={adding || editingProject !== undefined}
          mode={adding ? 'add' : 'edit'}
          project={adding ? undefined : editingProject}
          payload={projectsData}
          workspaceId={workspaceId}
          focusKey={adding ? undefined : focusKey}
          onClose={() => {
            setEditingId(null)
            setAdding(false)
            setFocusKey(undefined)
          }}
        />
      )}
      {editing && (
        <AllDeliverablesDialog
          open={allOpen}
          payload={projectsData}
          onEdit={(id) => {
            setFocusKey(undefined)
            setEditingId(id)
          }}
          onClose={() => setAllOpen(false)}
        />
      )}
      {editing && workspaceId && (
        <GroupsDialog
          open={groupsOpen}
          payload={projectsData}
          workspaceId={workspaceId}
          onClose={() => setGroupsOpen(false)}
        />
      )}
    </>
  )
}
