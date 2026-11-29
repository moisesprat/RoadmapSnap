// Test-only inverse of the core adapter: turns a Lite roadmap config into the payload shape
// GET /workspaces/:id/projects returns, and canonicalizes a config by passing it through the adapter.
// It is deliberately not exported from @roadmapsnap/core: production code never needs the inverse.
// Used by the core export/adapter tests and the Lite/SaaS parity suite.

import { apiToRoadmap, normalizeWorkflow } from '../../packages/core/src/index.js';

const WORKSPACE_ID = '00000000-0000-4000-8000-000000000001';

// DD/MM/YYYY -> YYYY-MM-DD by string operations only; anything else becomes null (no date).
function liteToIso(value) {
  if (typeof value !== 'string') return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  return m ? m[3] + '-' + m[2] + '-' + m[1] : null;
}

function projectId(index) {
  return '00000000-0000-4000-8000-0000000001' + String(index + 1).padStart(2, '0');
}

function groupId(index) {
  return '00000000-0000-4000-8000-0000000002' + String(index + 1).padStart(2, '0');
}

// task_id is the blocker's id when the config names a deliverable that exists; a dangling name carries none.
function dependencyToApi(dep, idByName) {
  const task = typeof dep === 'string' ? dep : dep.task;
  const out = { task };
  if (idByName.has(task)) out.task_id = idByName.get(task);
  if (typeof dep !== 'string') {
    if (dep.from != null) out.from = dep.from;
    if (dep.to != null) out.to = dep.to;
  }
  return out;
}

/**
 * Group names in the order Lite renders them: GROUP_ORDER entries first (an entry no deliverable uses is an
 * empty group), then the remaining names alphabetically. This mirrors core orderGroupNames: the alphabetical
 * sort is plain code-unit order when the config has no GROUP_ORDER and localeCompare when it has one.
 */
function effectiveGroupNames(config) {
  const used = [];
  for (const d of config.DELIVERABLES) {
    if (d.group && !used.includes(d.group)) used.push(d.group);
  }
  const order = Array.isArray(config.GROUP_ORDER) && config.GROUP_ORDER.length > 0 ? config.GROUP_ORDER : null;
  if (!order) return used.sort();
  const listed = [];
  for (const name of order) {
    if (!listed.includes(name)) listed.push(name);
  }
  const rest = used.filter((name) => !listed.includes(name)).sort((a, b) => a.localeCompare(b));
  return [...listed, ...rest];
}

/**
 * @param {import('../../packages/core/src/workflow.js').RoadmapConfig} config
 * @returns {{ workspace: object, groups: object[], projects: object[] }} the GET snapshot shape: groups carry id,
 *   position and version, projects carry group_id, group_name and version, dependencies carry task_id
 */
export function roadmapToApi(config) {
  const settings = {
    start_month: config.TIMELINE && config.TIMELINE.START_MONTH,
    end_month: config.TIMELINE && config.TIMELINE.END_MONTH,
  };
  if (Array.isArray(config.NON_FILTERABLE_GROUPS)) settings.non_filterable_groups = [...config.NON_FILTERABLE_GROUPS];
  const workspace = {
    id: WORKSPACE_ID,
    name: (config.DASHBOARD_TEXT && config.DASHBOARD_TEXT.title) || 'Workspace',
    slug: 'parity',
    workflow_definition: normalizeWorkflow(config),
    entity_labels: config.ENTITY_LABELS ? { ...config.ENTITY_LABELS } : {},
    dashboard_text: config.DASHBOARD_TEXT ? { ...config.DASHBOARD_TEXT } : {},
    settings,
  };
  const groups = effectiveGroupNames(config).map((name, index) => ({ id: groupId(index), name, position: index, version: 1 }));
  const groupByName = new Map(groups.map((g) => [g.name, g]));
  const idByName = new Map(config.DELIVERABLES.map((d, index) => [d.name, projectId(index)]));
  const projects = config.DELIVERABLES.map((d, index) => {
    const milestones = {};
    for (const [key, value] of Object.entries(d.milestones || {})) {
      milestones[key] = liteToIso(value);
    }
    return {
      id: projectId(index),
      name: d.name,
      group_id: d.group ? groupByName.get(d.group).id : null,
      group_name: d.group ? d.group : null,
      at_risk: Boolean(d.atRisk),
      descoped: Boolean(d.descoped),
      show_in_timeline: d.showInTimeline !== false,
      tags: d.tags ? [...d.tags] : [],
      external_link: d.link == null ? null : d.link,
      display_order: index,
      version: 1,
      milestones,
      dependencies: (d.dependencies || []).map((dep) => dependencyToApi(dep, idByName)),
    };
  });
  return { workspace, groups, projects };
}

/**
 * The config a roadmap becomes after one trip through the API shape and the adapter.
 * @param {import('../../packages/core/src/workflow.js').RoadmapConfig} config
 */
export function canonicalRoadmap(config) {
  return apiToRoadmap(roadmapToApi(config), { today: config.TIMELINE.TODAY });
}
