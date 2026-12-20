/**
 * RoadmapSnap core: dependency loop detection at milestone granularity (D-08, D-09, D-24).
 * A node is one (deliverable, milestone key) pair. Chain edges link the consecutive workflow milestones of one
 * deliverable, and every dependency adds an edge from the blocker's milestone (its "from" key, or its last milestone
 * when none is given) to the blocked deliverable's milestone (its "to" key, or its first milestone). A loop is a path
 * back to the start of a new edge, so A.M1 -> B.M1 together with B.M2 -> A.M2 is not a loop while two default
 * dependencies A on B and B on A are.
 * Pure: no DOM, no storage, no clock. The model is never mutated.
 */

import { getMilestones, getFirstMilestoneKey, getLastMilestoneKey } from './workflow.js';

/** Separates the deliverable id from the milestone key inside a node id. A NUL cannot occur in either part. */
const NODE_SEPARATOR = '\u0000';

/**
 * @typedef {Pick<import('./editModel.js').EditModel, 'workspace' | 'projects' | 'dependencies'>} CycleModel
 * @typedef {Pick<import('./editModel.js').ModelDependency, 'taskId' | 'dependsOnId' | 'fromMilestone' | 'toMilestone'>} CycleEdge
 * @typedef {{ name: string, key: string }} LoopStep
 */

/**
 * @param {string} taskId
 * @param {string} key
 * @returns {string}
 */
function nodeId(taskId, key) {
    return taskId + NODE_SEPARATOR + key;
}

/**
 * @param {string} node
 * @returns {{ taskId: string, key: string }}
 */
function splitNode(node) {
    const at = node.indexOf(NODE_SEPARATOR);
    return { taskId: node.slice(0, at), key: node.slice(at + 1) };
}

/**
 * The two nodes an edge connects: the blocker's milestone and the blocked deliverable's milestone.
 * @param {CycleEdge} edge
 * @param {string} firstKey
 * @param {string} lastKey
 * @returns {{ from: string, to: string }}
 */
function edgeNodes(edge, firstKey, lastKey) {
    return {
        from: nodeId(edge.dependsOnId, edge.fromMilestone === null ? lastKey : edge.fromMilestone),
        to: nodeId(edge.taskId, edge.toMilestone === null ? firstKey : edge.toMilestone),
    };
}

/**
 * @param {Map<string, string[]>} graph
 * @param {string} from
 * @param {string} to
 */
function link(graph, from, to) {
    const list = graph.get(from);
    if (list) list.push(to);
    else graph.set(from, [to]);
}

/**
 * @param {CycleModel} model
 * @param {CycleEdge[]} edges
 * @returns {Map<string, string[]>}
 */
function buildGraph(model, edges) {
    const workflow = model.workspace.workflow;
    const keys = getMilestones(workflow).map(item => item.key);
    const firstKey = getFirstMilestoneKey(workflow);
    const lastKey = getLastMilestoneKey(workflow);
    /** @type {Map<string, string[]>} */
    const graph = new Map();
    for (const id of model.projects.keys()) {
        for (let i = 0; i + 1 < keys.length; i++) link(graph, nodeId(id, keys[i]), nodeId(id, keys[i + 1]));
    }
    for (const edge of edges) {
        if (!model.projects.has(edge.taskId) || !model.projects.has(edge.dependsOnId)) continue;
        const nodes = edgeNodes(edge, firstKey, lastKey);
        link(graph, nodes.from, nodes.to);
    }
    return graph;
}

/**
 * The graph of a model: node id (deliverable id, a NUL, milestone key) to the node ids it points to. Dependencies that
 * name a deliverable missing from the model are skipped.
 * @param {CycleModel} model
 * @returns {Map<string, string[]>}
 */
export function buildMilestoneGraph(model) {
    return buildGraph(model, model.dependencies);
}

/**
 * The loop the new edge from -> to closes, or null. Breadth-first search from the edge's target looking for its
 * source; the loop is read from the parent links of that search. The first step is the blocker with its milestone, then
 * every deliverable the path enters with the milestone it enters at; the closing deliverable is the first one again and
 * is not repeated.
 * @param {Map<string, string[]>} graph graph that already holds the edge
 * @param {CycleModel} model
 * @param {string} from
 * @param {string} to
 * @returns {LoopStep[] | null}
 */
function loopThrough(graph, model, from, to) {
    /** @type {Map<string, string | null>} */
    const parent = new Map([[to, null]]);
    const queue = [to];
    for (let head = 0; head < queue.length && !parent.has(from); head++) {
        const node = queue[head];
        for (const next of graph.get(node) || []) {
            if (parent.has(next)) continue;
            parent.set(next, node);
            queue.push(next);
        }
    }
    if (!parent.has(from)) return null;

    /** @type {string[]} */
    const path = [];
    for (let node = /** @type {string | null} */ (from); node !== null; node = /** @type {string | null} */ (parent.get(node))) path.push(node);
    path.reverse();

    /** @param {string} node */
    const step = node => {
        const parts = splitNode(node);
        const project = model.projects.get(parts.taskId);
        return { name: project ? project.name : '', key: parts.key };
    };
    // The path runs from the target of the new edge to its source. A step enters a new deliverable whenever the
    // deliverable changes; the last such entry is the way back into the blocker, which the message closes with.
    /** @type {LoopStep[]} */
    const steps = [step(from), step(to)];
    /** @type {LoopStep[]} */
    const entries = [];
    for (let i = 1; i < path.length; i++) {
        if (splitNode(path[i]).taskId !== splitNode(path[i - 1]).taskId) entries.push(step(path[i]));
    }
    entries.pop();
    return steps.concat(entries);
}

/**
 * Finds the first added edge that closes a loop, together with its position in addedEdges. The model holds the edges
 * after the change; they are added to the graph one at a time in the given order, so the reported edge is the one that
 * completes the loop. Loops that existed before are never reported (D-24).
 * @param {CycleModel} model
 * @param {CycleEdge[]} addedEdges
 * @returns {{ index: number, loop: LoopStep[] } | null}
 */
export function findFirstLoop(model, addedEdges) {
    const same = /** @param {CycleEdge} a @param {CycleEdge} b */ (a, b) => a.taskId === b.taskId && a.dependsOnId === b.dependsOnId
        && a.fromMilestone === b.fromMilestone && a.toMilestone === b.toMilestone;
    const graph = buildGraph(model, model.dependencies.filter(edge => !addedEdges.some(added => same(added, edge))));
    const firstKey = getFirstMilestoneKey(model.workspace.workflow);
    const lastKey = getLastMilestoneKey(model.workspace.workflow);
    for (let index = 0; index < addedEdges.length; index++) {
        const edge = addedEdges[index];
        if (!model.projects.has(edge.taskId) || !model.projects.has(edge.dependsOnId)) continue;
        const nodes = edgeNodes(edge, firstKey, lastKey);
        link(graph, nodes.from, nodes.to);
        const loop = loopThrough(graph, model, nodes.from, nodes.to);
        if (loop) return { index, loop };
    }
    return null;
}

/**
 * The loop the added edges close, or null when none does.
 * @param {CycleModel} model
 * @param {CycleEdge[]} addedEdges
 * @returns {LoopStep[] | null}
 */
export function findLoop(model, addedEdges) {
    const found = findFirstLoop(model, addedEdges);
    return found ? found.loop : null;
}

/**
 * The one message the API and the picker show for a loop (D-09): "Would create a loop: A (M3) → B (M1) → A".
 * @param {LoopStep[]} loop
 * @returns {string}
 */
export function formatCycleMessage(loop) {
    const parts = loop.map(item => item.name + ' (' + item.key + ')');
    parts.push(loop[0].name);
    return 'Would create a loop: ' + parts.join(' → ');
}
