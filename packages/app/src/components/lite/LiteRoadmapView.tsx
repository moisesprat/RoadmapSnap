// The Lite area of the SaaS page: Lite's page (renderPageHTML in js/ui/page.js) as one React composition built from
// a RoadmapConfig. Order and nesting are Lite's: filter bar, export controls, the #roadmap-export container with the
// dashboard and the timeline grid, the dependency-arrow overlay, then the footers. `.filter-bar` stays a direct
// child of `.lite-area` so its sticky positioning behaves as in Lite (Pitfall 6). All view state lives in
// useLiteViewState; every change re-renders the whole area (the equivalent of Lite's renderRoadmap()).
import { useCallback, useMemo, useRef, useState } from 'react'
import {
  buildDashboardModel,
  buildFilterBarModel,
  buildRoadmapModel,
  groupNamesOf,
  liteToIso,
} from '@roadmapsnap/core'
import type { RoadmapConfig, ThemeName } from '@roadmapsnap/core'
import { useLiteViewState } from '../../hooks/useLiteViewState'
import { earlierThanPrevious, useMilestoneDrag } from '../../hooks/useMilestoneDrag'
import type { MarkerTarget, MilestoneChange } from '../../hooks/useMilestoneDrag'
import DragTooltip from '../edit/DragTooltip'
import type { DragTooltipHandle } from '../edit/DragTooltip'
import { LiteDashboard } from './LiteDashboard'
import { LiteDependencyArrows } from './LiteDependencyArrows'
import { LiteExportControls } from './LiteExportControls'
import { LiteFilterBar } from './LiteFilterBar'
import { LiteFooter } from './LiteFooter'
import { LiteTimelineGrid } from './LiteTimelineGrid'

export interface LiteRoadmapViewProps {
  config: RoadmapConfig
  /** Today as DD/MM/YYYY. */
  today: string
  theme: ThemeName
  onThemeChange: (theme: ThemeName) => void
  /** Not used by the preview variant, which has no export controls. */
  onExportError?: (err: unknown) => void
  /**
   * 'preview' is the read-only copy the import dialog shows: no export controls, no footers, no data-editable and no
   * drag tooltip, whatever else is passed. It keeps its own view state, so its filters, zoom and graph never touch
   * the page's. Default: the page's full Lite area.
   */
  variant?: 'page' | 'preview'
  /** Changing it (the workspace id) resets filter, sort, zoom, collapsed groups and the dependency graph. */
  resetKey?: string
  /**
   * Passed for editors only (D-01, D-04). It adds data-editable to .lite-area and click handlers to the row names and
   * bars; the rendered elements, classes and text stay Lite's. Viewers get no prop, so they get Lite's plain markup.
   */
  editing?: {
    onEditDeliverable: (name: string) => void
    /** D-06: a marker was dragged to a new day. Return false when nothing was saved; the marker then snaps back. */
    onMoveMilestone?: (change: MilestoneChange, handle: { revert: () => void }) => boolean | void
    /** A press on a marker that did not become a drag: open the panel on that milestone's date. */
    onOpenAtMilestone?: (target: MarkerTarget) => void
  }
}

const NOOP = () => {}

function LiteRoadmapArea({ config, today, theme, onThemeChange, onExportError, variant, editing: editingProp }: LiteRoadmapViewProps) {
  const preview = variant === 'preview'
  const editing = preview ? undefined : editingProp
  // The area's element, kept as state so the arrow overlay re-measures inside it once it exists.
  const [area, setArea] = useState<HTMLElement | null>(null)
  const [state, actions] = useLiteViewState()
  const roadmap = useMemo(() => buildRoadmapModel({ config, state, today, theme }), [config, state, today, theme])
  const dashboard = useMemo(() => buildDashboardModel(roadmap), [roadmap])
  const filterBar = useMemo(() => buildFilterBarModel(roadmap), [roadmap])
  const groupNames = useMemo(() => groupNamesOf(config.DELIVERABLES), [config])
  const deliverables = useMemo(() => config.DELIVERABLES || [], [config])

  // The arrows are measured after the commit; rows move when any of these change without a prop of the overlay changing.
  const layoutKey = useMemo(
    () => JSON.stringify([state.zoom, state.sort, state.filter, state.groupCollapsed, state.showGantt]),
    [state.zoom, state.sort, state.filter, state.groupCollapsed, state.showGantt],
  )

  // D-07: the date the drag would set, against the nearest earlier dated milestone of the same deliverable.
  const tooltipRef = useRef<DragTooltipHandle>(null)
  const previousFor = useCallback(
    (target: MarkerTarget, iso: string) => {
      const source = deliverables.find((d) => d.name === target.name)
      if (!source) return null
      const milestones: Record<string, string | null> = {}
      for (const [key, value] of Object.entries(source.milestones || {})) milestones[key] = liteToIso(value)
      return earlierThanPrevious({ workflow: roadmap.workflow, milestones, key: target.key, iso })
    },
    [deliverables, roadmap.workflow],
  )
  const drag = useMilestoneDrag({
    months: roadmap.timeline.months,
    onCommit: editing?.onMoveMilestone ?? NOOP,
    onClickOpen: editing?.onOpenAtMilestone ?? NOOP,
    tooltipRef,
    previousFor,
  })

  return (
    <div className="lite-area" data-editable={editing ? 'true' : undefined} ref={setArea}>
      <LiteFilterBar
        model={filterBar}
        search={state.filter.search}
        actions={actions}
        groupNames={groupNames}
        theme={theme}
        onThemeChange={onThemeChange}
      />
      {!preview && <LiteExportControls config={config} today={today} onExportError={onExportError} />}
      <div className="roadmap-container" id="roadmap-export">
        <LiteDashboard
          model={dashboard}
          onStatusClick={actions.statusClick}
          onRiskToggle={actions.toggleRisk}
          onDescopedToggle={actions.toggleDescoped}
        />
        <LiteTimelineGrid
          model={roadmap.timeline}
          onToggleGroup={actions.toggleGroup}
          onToggleGraph={(name) => actions.toggleGraph(name, groupNames)}
          editable={editing !== undefined}
          onEditRow={editing?.onEditDeliverable}
          onMarkerPointerDown={editing?.onMoveMilestone ? drag.onPointerDown : undefined}
        />
      </div>
      <LiteDependencyArrows
        graphName={state.activeDependencyGraph}
        riskOnly={state.filter.riskOnly}
        deliverables={deliverables}
        workflow={roadmap.workflow}
        today={today}
        months={roadmap.timeline.months}
        layoutKey={layoutKey}
        onCloseGraph={actions.closeGraph}
        onClearStatusFilters={actions.clearStatusFilters}
        area={area}
      />
      {!preview && <LiteFooter />}
      {/* A portal on document.body: nothing is added to the Lite area. */}
      {editing?.onMoveMilestone && <DragTooltip ref={tooltipRef} />}
    </div>
  )
}

export function LiteRoadmapView(props: LiteRoadmapViewProps) {
  // A new resetKey remounts the area, so the view state starts from the defaults (the theme is owned by the caller).
  return <LiteRoadmapArea key={props.resetKey ?? ''} {...props} />
}
