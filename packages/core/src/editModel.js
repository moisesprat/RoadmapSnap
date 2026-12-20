/**
 * RoadmapSnap core: the id-keyed edit model and its payload round trip.
 * applyOps works on an EditModel, not on the Lite config: entities are addressed by id, groups are rows, and every
 * project and group carries the version the change-set contract compares against (D-10). payloadToModel and
 * modelToPayload convert to and from the EditPayload, which is exactly the GET /workspaces/:id/projects response, so
 * the browser, the API snapshot loader and the Lite import all produce and consume one shape.
 * Pure: no DOM, no storage, no clock.
 */

import { normalizeWorkflow, getMilestones } from './workflow.js';

/**
 * @typedef {{ start_month?: string, end_month?: string, non_filterable_groups?: string[] }} ModelSettings
 */

/**
 * @typedef {{
 *   id: string,
 *   name: string,
 *   workflow: import('./workflow.js').WorkflowItem[],
 *   entityLabels: Record<string, string>,
 *   dashboardText: Record<string, string>,
 *   settings: ModelSettings
 * }} ModelWorkspace
 */

/** @typedef {{ id: string, name: string, position: number, version: number }} ModelGroup */

/**
 * @typedef {{
 *   id: string,
 *   name: string,
 *   groupId: string | null,
 *   atRisk: boolean,
 *   descoped: boolean,
 *   showInTimeline: boolean,
 *   tags: string[],
 *   link: string | null,
 *   displayOrder: number,
 *   version: number,
 *   milestones: Record<string, string | null>
 * }} ModelProject
 */

/**
 * An edge: taskId is the blocked deliverable (to_project_id), dependsOnId the blocker (from_project_id).
 * fromMilestone is a milestone key of the blocker and toMilestone one of the blocked task; null means Lite's defaults.
 * @typedef {{ taskId: string, dependsOnId: string, fromMilestone: string | null, toMilestone: string | null, position: number }} ModelDependency
 */

/**
 * @typedef {{
 *   workspace: ModelWorkspace,
 *   groups: Map<string, ModelGroup>,
 *   projects: Map<string, ModelProject>,
 *   dependencies: ModelDependency[]
 * }} EditModel
 */

/**
 * The GET /workspaces/:id/projects shape. Dependencies are the INBOUND edges of the project: task is the blocker's
 * name, task_id the blocker's id, from and to are present only when set.
 * @typedef {{
 *   workspace: {
 *     id: string,
 *     name: string,
 *     workflow_definition: import('./workflow.js').WorkflowItem[],
 *     entity_labels: Record<string, string>,
 *     dashboard_text: Record<string, string>,
 *     settings: ModelSettings
 *   },
 *   groups: { id: string, name: string, position: number, version: number }[],
 *   projects: {
 *     id: string,
 *     name: string,
 *     group_id: string | null,
 *     group_name: string | null,
 *     at_risk: boolean,
 *     descoped: boolean,
 *     show_in_timeline: boolean,
 *     tags: string[],
 *     external_link: string | null,
 *     display_order: number,
 *     version: number,
 *     milestones: Record<string, string | null>,
 *     dependencies: { task: string, task_id: string, from?: string, to?: string }[]
 *   }[]
 * }} EditPayload
 */

/**
 * @template T
 * @param {T} value
 * @returns {T}
 */
function clone(value) {
    return structuredClone(value);
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function numberOr(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * An empty model for a workspace, used by the Lite import before any op has run. Missing workspace parts default:
 * the default workflow, empty labels and text, no settings.
 * @param {{ workspace?: Partial<ModelWorkspace> | null }} [input]
 * @returns {EditModel}
 */
export function emptyModel({ workspace } = {}) {
    const w = workspace || {};
    return {
        workspace: {
            id: typeof w.id === 'string' ? w.id : '',
            name: typeof w.name === 'string' ? w.name : '',
            workflow: Array.isArray(w.workflow) && w.workflow.length > 0 ? clone(w.workflow) : normalizeWorkflow({}),
            entityLabels: w.entityLabels ? clone(w.entityLabels) : {},
            dashboardText: w.dashboardText ? clone(w.dashboardText) : {},
            settings: w.settings ? clone(w.settings) : {},
        },
        groups: new Map(),
        projects: new Map(),
        dependencies: [],
    };
}

/**
 * Builds the edit model from an EditPayload. Inbound dependencies of each project become flat edges whose position is
 * the index in that project's list. Absent optional parts default; the input is never mutated.
 * @param {Partial<EditPayload> | null | undefined} payload
 * @returns {EditModel}
 */
export function payloadToModel(payload) {
    const source = payload || {};
    const w = source.workspace;
    const model = emptyModel({
        workspace: w ? {
            id: w.id,
            name: w.name,
            workflow: w.workflow_definition,
            entityLabels: w.entity_labels,
            dashboardText: w.dashboard_text,
            settings: w.settings,
        } : undefined,
    });
    // emptyModel falls back to the default workflow; a payload that carries its own (even empty) keeps it as sent.
    if (w && Array.isArray(w.workflow_definition)) model.workspace.workflow = clone(w.workflow_definition);

    for (const group of Array.isArray(source.groups) ? source.groups : []) {
        model.groups.set(group.id, {
            id: group.id,
            name: group.name,
            position: numberOr(group.position, 0),
            version: numberOr(group.version, 1),
        });
    }
    for (const project of Array.isArray(source.projects) ? source.projects : []) {
        model.projects.set(project.id, {
            id: project.id,
            name: project.name,
            groupId: project.group_id == null ? null : project.group_id,
            atRisk: Boolean(project.at_risk),
            descoped: Boolean(project.descoped),
            showInTimeline: project.show_in_timeline !== false,
            tags: Array.isArray(project.tags) ? [...project.tags] : [],
            link: project.external_link == null ? null : project.external_link,
            displayOrder: numberOr(project.display_order, 0),
            version: numberOr(project.version, 1),
            milestones: project.milestones ? { ...project.milestones } : {},
        });
        (Array.isArray(project.dependencies) ? project.dependencies : []).forEach((dep, index) => {
            model.dependencies.push({
                taskId: project.id,
                dependsOnId: dep.task_id,
                fromMilestone: dep.from == null ? null : dep.from,
                toMilestone: dep.to == null ? null : dep.to,
                position: index,
            });
        });
    }
    return model;
}

/**
 * Milestone entries of a project with keys in workflow order, unknown keys after them in their stored order.
 * @param {Record<string, string | null>} milestones
 * @param {string[]} workflowKeys
 * @returns {Record<string, string | null>}
 */
function orderMilestones(milestones, workflowKeys) {
    const present = Object.keys(milestones);
    const ordered = [
        ...workflowKeys.filter(key => Object.hasOwn(milestones, key)),
        ...present.filter(key => !workflowKeys.includes(key)),
    ];
    return Object.fromEntries(ordered.map(key => [key, milestones[key]]));
}

/**
 * Builds the EditPayload from an edit model. Groups are ordered by position, projects by display order then name,
 * each project's inbound dependencies by position and milestone keys in workflow order. group_name is derived from
 * the group row. Dependency from and to are written only when set.
 * @param {EditModel} model
 * @returns {EditPayload}
 */
export function modelToPayload(model) {
    const workflowKeys = getMilestones(model.workspace.workflow).map(m => m.key);
    const groups = [...model.groups.values()]
        .map((group, index) => ({ group, index }))
        .sort((a, b) => (a.group.position - b.group.position) || (a.index - b.index))
        .map(({ group }) => ({ id: group.id, name: group.name, position: group.position, version: group.version }));

    const projects = [...model.projects.values()]
        .sort((a, b) => (a.displayOrder - b.displayOrder) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .map(project => {
            const group = project.groupId == null ? null : model.groups.get(project.groupId);
            const dependencies = model.dependencies
                .filter(edge => edge.taskId === project.id)
                .sort((a, b) => a.position - b.position)
                .map(edge => {
                    const blocker = model.projects.get(edge.dependsOnId);
                    /** @type {{ task: string, task_id: string, from?: string, to?: string }} */
                    const dep = { task: blocker ? blocker.name : '', task_id: edge.dependsOnId };
                    if (edge.fromMilestone != null) dep.from = edge.fromMilestone;
                    if (edge.toMilestone != null) dep.to = edge.toMilestone;
                    return dep;
                });
            return {
                id: project.id,
                name: project.name,
                group_id: project.groupId,
                group_name: group ? group.name : null,
                at_risk: project.atRisk,
                descoped: project.descoped,
                show_in_timeline: project.showInTimeline,
                tags: [...project.tags],
                external_link: project.link,
                display_order: project.displayOrder,
                version: project.version,
                milestones: orderMilestones(project.milestones, workflowKeys),
                dependencies,
            };
        });

    return {
        workspace: {
            id: model.workspace.id,
            name: model.workspace.name,
            workflow_definition: clone(model.workspace.workflow),
            entity_labels: clone(model.workspace.entityLabels),
            dashboard_text: clone(model.workspace.dashboardText),
            settings: clone(model.workspace.settings),
        },
        groups,
        projects,
    };
}
