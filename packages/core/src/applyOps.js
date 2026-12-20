/**
 * RoadmapSnap core: the change-set reducer (D-22, D-10).
 * applyOps(model, ops, opts) validates a whole change set against an ApplyModel and, only when every op is valid,
 * returns the next model plus everything a writer and an undo need: the resolved row mutations, the entities
 * touched, the version every touched entity will have afterwards, the ids given to created refs, the inverse change
 * set and the warnings. The browser runs it as an advisory dry run and the API runs it as the authority, so it is
 * deterministic: ids come from opts.newId and nothing reads a clock or the environment.
 * Pure: no DOM, no storage, no clock. The input model is never mutated.
 */

import { validateOps, ERROR_CODES, WARNING_CODES, LIMITS, UUID_PATTERN } from './ops.js';
import { isIsoDate } from './dates.js';
import { safeHttpUrl } from './markup.js';
import { findFirstLoop, formatCycleMessage } from './cycles.js';

/**
 * @typedef {import('./editModel.js').EditModel} ApplyModel
 * @typedef {import('./editModel.js').ModelProject} ApplyProject
 * @typedef {import('./editModel.js').ModelGroup} ApplyGroup
 * @typedef {import('./editModel.js').ModelDependency} ApplyDependency
 * @typedef {Record<string, any>} Op
 * @typedef {{ code: string, opIndex: number | null, message: string, [extra: string]: any }} ApplyError
 * @typedef {{ code: string, opIndex: number | null, [extra: string]: any }} ApplyWarning
 */

/**
 * @typedef {{
 *   newId?: () => string,
 *   expected?: Record<string, number>,
 *   checkVersions?: boolean,
 *   rejectCycles?: boolean,
 *   widenRange?: boolean
 * }} ApplyOptions
 */

/**
 * @typedef {{
 *   opts: { newId: (() => string) | undefined, checkVersions: boolean, rejectCycles: boolean, widenRange: boolean },
 *   original: ApplyModel,
 *   workflowKeys: string[],
 *   settings: import('./editModel.js').ModelSettings,
 *   settingsPatch: { startMonth?: string, endMonth?: string, nonFilterableGroups?: string[] } | null,
 *   groups: Map<string, ApplyGroup>,
 *   projects: Map<string, ApplyProject>,
 *   dependencies: ApplyDependency[],
 *   addedEdges: { opIndex: number, edge: ApplyDependency }[],
 *   refs: Map<string, { kind: 'project' | 'group', id: string | null }>,
 *   touchedProjects: Set<string>,
 *   touchedGroups: Set<string>,
 *   changedProjects: Set<string>,
 *   createdProjects: Set<string>,
 *   deletedProjects: Set<string>,
 *   createdGroups: Set<string>,
 *   deletedGroups: Set<string>,
 *   groupRestoreRefs: Map<string, string>,
 *   restoreCounter: number,
 *   restoreRefs: Map<string, string>,
 *   inverseByOp: Op[][],
 *   milestoneRows: Map<string, { projectId: string, key: string, date: string | null }>,
 *   errors: ApplyError[],
 *   warnings: ApplyWarning[]
 * }} Ctx
 */

/**
 * An op handler returns the ops that undo it (in the order they must run), or null when it failed or was skipped.
 * @typedef {(ctx: Ctx, op: Op, index: number) => Op[] | null} OpHandler
 */

/**
 * @param {Ctx} ctx
 * @param {string} code
 * @param {number | null} opIndex
 * @param {string} message
 * @param {Record<string, any>} [extra]
 */
function addError(ctx, code, opIndex, message, extra) {
    ctx.errors.push({ code, opIndex, message, ...(extra || {}) });
}

/**
 * Sets one key of a plain object without assignment, so a key such as "__proto__" stays an ordinary own key.
 * @template T
 * @param {Record<string, T>} object
 * @param {string} key
 * @param {T} value
 * @returns {Record<string, T>}
 */
function withEntry(object, key, value) {
    const entries = Object.entries(object).filter(([k]) => k !== key);
    entries.push([key, value]);
    return Object.fromEntries(entries);
}

/**
 * Resolves a project reference (an id or a ref created earlier) against the working state. Reports NOT_FOUND or
 * UNKNOWN_REF and returns null on failure. A ref whose creating op failed is skipped silently (null, no error), so one
 * bad op does not bury the real error under follow-ups.
 * @param {Ctx} ctx
 * @param {unknown} value
 * @param {number} opIndex
 * @returns {ApplyProject | null}
 */
function resolveProject(ctx, value, opIndex) {
    if (typeof value !== 'string') return null;
    if (UUID_PATTERN.test(value)) {
        const row = ctx.projects.get(value);
        if (!row) {
            addError(ctx, ERROR_CODES.NOT_FOUND, opIndex, 'Deliverable not found in this workspace.', { id: value });
            return null;
        }
        return row;
    }
    const entry = ctx.refs.get(value);
    if (!entry || entry.kind !== 'project') {
        addError(ctx, ERROR_CODES.UNKNOWN_REF, opIndex, '"' + value + '" is not a deliverable created earlier in this change set.', { ref: value });
        return null;
    }
    if (entry.id === null) return null;
    const row = ctx.projects.get(entry.id);
    if (!row) {
        addError(ctx, ERROR_CODES.NOT_FOUND, opIndex, 'Deliverable not found in this workspace.', { id: entry.id });
        return null;
    }
    return row;
}

/**
 * Trims a deliverable name and checks it: not empty, at most LIMITS.NAME_MAX code points, and exactly unique among the
 * other deliverables (no case folding, no Unicode normalization, D-16). Returns the trimmed name or null after
 * reporting the error.
 * @param {Ctx} ctx
 * @param {unknown} raw
 * @param {string | null} selfId id of the deliverable being renamed, excluded from the uniqueness check
 * @param {number} opIndex
 * @returns {string | null}
 */
function checkName(ctx, raw, selfId, opIndex) {
    const name = typeof raw === 'string' ? raw.trim() : '';
    if (name === '') {
        addError(ctx, ERROR_CODES.EMPTY_NAME, opIndex, 'Enter a deliverable name.');
        return null;
    }
    // UTF-16 length is never below the code point count, so a string over twice the limit is too long without counting.
    if (name.length > LIMITS.NAME_MAX * 2 || Array.from(name).length > LIMITS.NAME_MAX) {
        addError(ctx, ERROR_CODES.NAME_TOO_LONG, opIndex, 'Names can be at most ' + LIMITS.NAME_MAX + ' characters.');
        return null;
    }
    for (const other of ctx.projects.values()) {
        if (other.id !== selfId && other.name === name) {
            addError(ctx, ERROR_CODES.DUPLICATE_NAME, opIndex, 'A deliverable named "' + name + '" already exists. Names must be unique.', { name });
            return null;
        }
    }
    return name;
}

/**
 * Month text MM/YYYY (month 1..12, day-less) as a month index, or null when it does not parse.
 * @param {unknown} value
 * @returns {number | null}
 */
function monthIndex(value) {
    if (typeof value !== 'string') return null;
    const match = /^(\d{1,2})\/(\d{4})$/.exec(value);
    if (!match) return null;
    const month = parseInt(match[1], 10);
    if (month < 1 || month > 12) return null;
    return parseInt(match[2], 10) * 12 + (month - 1);
}

/**
 * @param {number} index
 * @returns {string}
 */
function monthText(index) {
    return String((index % 12) + 1).padStart(2, '0') + '/' + String(Math.floor(index / 12)).padStart(4, '0');
}

/**
 * D-25: widens the explicit month range of the workspace settings so that it contains an edited date. Does nothing when
 * widenRange is off, the date is null, or the settings do not hold both an explicit start and end month.
 * @param {Ctx} ctx
 * @param {string | null} date ISO
 * @param {number} opIndex
 */
function widenRangeFor(ctx, date, opIndex) {
    if (!ctx.opts.widenRange || date === null) return;
    const start = monthIndex(ctx.settings.start_month);
    const end = monthIndex(ctx.settings.end_month);
    if (start === null || end === null) return;
    const month = parseInt(date.slice(0, 4), 10) * 12 + (parseInt(date.slice(5, 7), 10) - 1);
    if (month >= start && month <= end) return;
    const nextStart = Math.min(start, month);
    const nextEnd = Math.max(end, month);
    const startMonth = monthText(nextStart);
    const endMonth = monthText(nextEnd);
    ctx.settings = { ...ctx.settings, start_month: startMonth, end_month: endMonth };
    ctx.settingsPatch = { ...(ctx.settingsPatch || {}), startMonth, endMonth };
    ctx.warnings.push({ code: WARNING_CODES.RANGE_WIDENED, opIndex, startMonth, endMonth });
}

/**
 * D-07: warns, never blocks, when a date is strictly earlier than the nearest earlier workflow milestone that has one.
 * @param {Ctx} ctx
 * @param {Pick<ApplyProject, "id" | "name">} row the deliverable as it is before the date is applied
 * @param {Record<string, string | null>} milestones the milestones to compare against
 * @param {string} key
 * @param {string | null} date ISO
 * @param {number} opIndex
 */
function warnMilestoneOrder(ctx, row, milestones, key, date, opIndex) {
    if (date === null) return;
    for (let i = ctx.workflowKeys.indexOf(key) - 1; i >= 0; i--) {
        const previousKey = ctx.workflowKeys[i];
        const previous = Object.hasOwn(milestones, previousKey) ? milestones[previousKey] : null;
        if (typeof previous !== 'string' || !isIsoDate(previous)) continue;
        if (date < previous) {
            ctx.warnings.push({ code: WARNING_CODES.MILESTONE_ORDER, opIndex, task: row.id, name: row.name, key, previousKey });
        }
        return;
    }
}

/**
 * Checks a milestone key and date. Reports UNKNOWN_MILESTONE or INVALID_DATE and returns false on failure.
 * @param {Ctx} ctx
 * @param {unknown} key
 * @param {unknown} date
 * @param {number} opIndex
 * @returns {boolean}
 */
function checkMilestone(ctx, key, date, opIndex) {
    let ok = true;
    if (typeof key !== 'string' || !ctx.workflowKeys.includes(key)) {
        addError(ctx, ERROR_CODES.UNKNOWN_MILESTONE, opIndex, 'Unknown milestone "' + String(key) + '".', { key });
        ok = false;
    }
    if (date !== null && !isIsoDate(date)) {
        addError(ctx, ERROR_CODES.INVALID_DATE, opIndex, 'Enter a date between ' + LIMITS.YEAR_MIN + ' and ' + LIMITS.YEAR_MAX + '.', { key, date });
        ok = false;
    }
    return ok;
}

/**
 * @param {Ctx} ctx
 * @param {string} id
 */
function touchProject(ctx, id) {
    if (!ctx.createdProjects.has(id)) ctx.touchedProjects.add(id);
}

/**
 * Records that the columns of a deliverable changed, so a writer issues an UPDATE. Created deliverables are inserted
 * with their final row instead.
 * @param {Ctx} ctx
 * @param {string} id
 */
function markChanged(ctx, id) {
    if (!ctx.createdProjects.has(id)) ctx.changedProjects.add(id);
}

/** @type {OpHandler} */
function opMilestoneSet(ctx, op, index) {
    const row = resolveProject(ctx, op.task, index);
    if (!row) return null;
    if (!checkMilestone(ctx, op.key, op.date, index)) return null;
    const key = /** @type {string} */ (op.key);
    const date = /** @type {string | null} */ (op.date);
    const previous = Object.hasOwn(row.milestones, key) ? row.milestones[key] : null;
    warnMilestoneOrder(ctx, row, row.milestones, key, date, index);
    widenRangeFor(ctx, date, index);
    ctx.projects.set(row.id, { ...row, milestones: withEntry(row.milestones, key, date) });
    ctx.milestoneRows.set(JSON.stringify([row.id, key]), { projectId: row.id, key, date });
    touchProject(ctx, row.id);
    return [{ op: 'milestone.set', task: row.id, key, date: previous }];
}

/**
 * Resolves a group field: null (or absent) is no group, an id must exist in this workspace, a ref must name a group
 * created earlier. Reports the error and returns null on failure; callers compare the error count.
 * @param {Ctx} ctx
 * @param {unknown} value
 * @param {number} opIndex
 * @returns {string | null}
 */
function resolveGroupField(ctx, value, opIndex) {
    if (value === null || value === undefined) return null;
    if (typeof value !== 'string') return null;
    if (UUID_PATTERN.test(value)) {
        if (!ctx.groups.has(value)) {
            addError(ctx, ERROR_CODES.NOT_FOUND, opIndex, 'Group not found in this workspace.', { id: value });
            return null;
        }
        return value;
    }
    const entry = ctx.refs.get(value);
    if (!entry || entry.kind !== 'group') {
        addError(ctx, ERROR_CODES.UNKNOWN_REF, opIndex, '"' + value + '" is not a group created earlier in this change set.', { ref: value });
        return null;
    }
    return entry.id;
}

/**
 * Trims tags and checks them: at most LIMITS.TAGS_MAX, each 1..LIMITS.TAG_MAX code points after trimming.
 * @param {Ctx} ctx
 * @param {string[]} raw
 * @param {number} opIndex
 * @returns {string[]}
 */
function checkTags(ctx, raw, opIndex) {
    if (raw.length > LIMITS.TAGS_MAX) {
        addError(ctx, ERROR_CODES.INVALID_TAG, opIndex, 'Add at most ' + LIMITS.TAGS_MAX + ' tags.');
        return [];
    }
    /** @type {string[]} */
    const tags = [];
    for (const tag of raw) {
        const trimmed = tag.trim();
        if (trimmed === '') {
            addError(ctx, ERROR_CODES.INVALID_TAG, opIndex, 'Tags cannot be empty.');
        } else if (trimmed.length > LIMITS.TAG_MAX * 2 || Array.from(trimmed).length > LIMITS.TAG_MAX) {
            addError(ctx, ERROR_CODES.INVALID_TAG, opIndex, 'Tags can be at most ' + LIMITS.TAG_MAX + ' characters.');
        } else {
            tags.push(trimmed);
        }
    }
    return tags;
}

/**
 * A link is null or an http(s) URL that is at most LIMITS.LINK_MAX long and survives safeHttpUrl unchanged (so no
 * surrounding whitespace is silently dropped).
 * @param {Ctx} ctx
 * @param {string | null} raw
 * @param {number} opIndex
 * @returns {string | null}
 */
function checkLink(ctx, raw, opIndex) {
    if (raw === null) return null;
    if (raw.length > LIMITS.LINK_MAX || safeHttpUrl(raw) !== raw) {
        addError(ctx, ERROR_CODES.INVALID_LINK, opIndex, 'Enter a link that starts with http:// or https://.');
        return null;
    }
    return raw;
}

/**
 * Registers the ref of a creating op. Returns false (after reporting DUPLICATE_REF) when the ref is already taken.
 * Deliverable and group refs share one namespace.
 * @param {Ctx} ctx
 * @param {string | null} ref
 * @param {number} opIndex
 * @param {'project' | 'group'} [kind]
 * @returns {boolean}
 */
function claimRef(ctx, ref, opIndex, kind) {
    if (ref === null) return true;
    if (ctx.refs.has(ref)) {
        addError(ctx, ERROR_CODES.DUPLICATE_REF, opIndex, 'The ref "' + ref + '" is used by more than one op.', { ref });
        return false;
    }
    // Poisoned until the creating op succeeds, so a failed create does not trigger UNKNOWN_REF follow-ups.
    ctx.refs.set(ref, { kind: kind || 'project', id: null });
    return true;
}

/**
 * @param {Ctx} ctx
 * @returns {string}
 */
function nextId(ctx) {
    if (typeof ctx.opts.newId !== 'function') {
        throw new TypeError('applyOps needs opts.newId to create entities');
    }
    return ctx.opts.newId();
}

/** @type {OpHandler} */
function opTaskCreate(ctx, op, index) {
    const ref = typeof op.ref === 'string' ? op.ref : null;
    if (!claimRef(ctx, ref, index)) return null;
    const before = ctx.errors.length;

    const name = checkName(ctx, op.name, null, index);
    const groupId = resolveGroupField(ctx, op.group, index);
    const tags = Array.isArray(op.tags) ? checkTags(ctx, op.tags, index) : [];
    const link = checkLink(ctx, op.link === undefined ? null : op.link, index);
    const given = /** @type {Record<string, string | null>} */ (op.milestones || {});
    for (const key of Object.keys(given)) checkMilestone(ctx, key, given[key], index);
    if (ctx.errors.length > before || name === null) return null;

    const id = nextId(ctx);
    let displayOrder = 0;
    if (typeof op.displayOrder === 'number') {
        displayOrder = op.displayOrder;
    } else {
        for (const row of ctx.projects.values()) displayOrder = Math.max(displayOrder, row.displayOrder + 1);
    }
    /** @type {Record<string, string | null>} */
    let milestones = {};
    for (const key of ctx.workflowKeys) {
        if (!Object.hasOwn(given, key)) continue;
        const date = given[key];
        if (date === null) continue;
        warnMilestoneOrder(ctx, { id, name }, milestones, key, date, index);
        widenRangeFor(ctx, date, index);
        milestones = withEntry(milestones, key, date);
        ctx.milestoneRows.set(JSON.stringify([id, key]), { projectId: id, key, date });
    }
    ctx.createdProjects.add(id);
    ctx.projects.set(id, {
        id,
        name,
        groupId,
        atRisk: op.atRisk === true,
        descoped: op.descoped === true,
        showInTimeline: op.showInTimeline !== false,
        tags,
        link,
        displayOrder,
        version: 1,
        milestones,
    });
    if (ref !== null) ctx.refs.set(ref, { kind: 'project', id });
    return [{ op: 'task.delete', id }];
}

/** Patch field name to deliverable row field. */
const PATCH_ROW_FIELDS = /** @type {Record<string, keyof ApplyProject>} */ ({
    name: 'name',
    group: 'groupId',
    atRisk: 'atRisk',
    descoped: 'descoped',
    showInTimeline: 'showInTimeline',
    tags: 'tags',
    link: 'link',
});

/** @type {OpHandler} */
function opTaskUpdate(ctx, op, index) {
    const row = resolveProject(ctx, op.id, index);
    if (!row) return null;
    const patch = /** @type {Record<string, any>} */ (op.patch);
    const before = ctx.errors.length;
    /** @type {Record<string, any>} */
    const next = {};
    /** @type {Record<string, any>} */
    const previous = {};
    for (const field of Object.keys(patch)) {
        const rowField = PATCH_ROW_FIELDS[field];
        previous[field] = Array.isArray(row[rowField]) ? [...row.tags] : row[rowField];
        switch (field) {
            case 'name':
                next[rowField] = checkName(ctx, patch.name, row.id, index);
                break;
            case 'group':
                next[rowField] = resolveGroupField(ctx, patch.group, index);
                break;
            case 'tags':
                next[rowField] = checkTags(ctx, patch.tags, index);
                break;
            case 'link':
                next[rowField] = checkLink(ctx, patch.link, index);
                break;
            default:
                next[rowField] = patch[field];
                break;
        }
    }
    if (ctx.errors.length > before) return null;
    ctx.projects.set(row.id, { ...row, ...next });
    markChanged(ctx, row.id);
    touchProject(ctx, row.id);
    return [{ op: 'task.update', id: row.id, patch: previous }];
}

/**
 * Called when an entity leaves the model inside the set. Earlier undo ops that edit it (task.update, milestone.set) or
 * remove its edges are dropped, because the undo recreates it from its starting state. Undo ops that add an edge to it
 * are kept and later re-pointed at its restore ref; they are dropped only when the entity never existed before the set.
 * @param {Ctx} ctx
 * @param {string} id
 * @param {boolean} existedBefore
 */
function purgeInverseMentions(ctx, id, existedBefore) {
    for (let k = 0; k < ctx.inverseByOp.length; k++) {
        const list = ctx.inverseByOp[k];
        if (!list) continue;
        ctx.inverseByOp[k] = list.filter(o => {
            const mentions = o.id === id || o.task === id || o.dependsOn === id;
            if (!mentions) return true;
            return existedBefore && o.op === 'dependency.add';
        });
    }
}

/** @type {OpHandler} */
function opTaskDelete(ctx, op, index) {
    const row = resolveProject(ctx, op.id, index);
    if (!row) return null;
    const id = row.id;
    const wasCreated = ctx.createdProjects.has(id);
    // D-13: the undo recreates the deliverable as it was when the set began, plus every edge it had at delete time.
    const base = wasCreated ? row : (ctx.original.projects.get(id) || row);
    // Only edges that existed before the set come back: an edge this set added to the deliverable is gone after the
    // delete and was never in the starting state.
    const inbound = ctx.dependencies.filter(edge => edge.taskId === id && isOriginalEdge(ctx, edge)).sort((a, b) => a.position - b.position);
    const outbound = ctx.dependencies.filter(edge => edge.dependsOnId === id && edge.taskId !== id && isOriginalEdge(ctx, edge));

    /** @type {Op[]} */
    const inverse = [];
    if (!wasCreated) {
        ctx.restoreCounter += 1;
        const restoreRef = 'restore_' + ctx.restoreCounter;
        ctx.restoreRefs.set(id, restoreRef);
        /** @type {Record<string, string>} */
        let dated = {};
        for (const key of ctx.workflowKeys) {
            const date = Object.hasOwn(base.milestones, key) ? base.milestones[key] : null;
            if (typeof date === 'string') dated = withEntry(dated, key, date);
        }
        inverse.push({
            op: 'task.create', ref: restoreRef, name: base.name, group: base.groupId, atRisk: base.atRisk,
            descoped: base.descoped, showInTimeline: base.showInTimeline, tags: [...base.tags], link: base.link,
            milestones: dated, displayOrder: base.displayOrder,
        });
        for (const edge of inbound) {
            inverse.push({ op: 'dependency.add', task: restoreRef, dependsOn: edge.dependsOnId, fromMilestone: edge.fromMilestone, toMilestone: edge.toMilestone });
        }
        for (const edge of outbound) {
            inverse.push({ op: 'dependency.add', task: edge.taskId, dependsOn: restoreRef, fromMilestone: edge.fromMilestone, toMilestone: edge.toMilestone });
        }
    }
    // Everything an earlier op did to this deliverable is covered by recreating it from its starting state.
    purgeInverseMentions(ctx, id, !wasCreated);

    ctx.projects.delete(id);
    ctx.dependencies = ctx.dependencies.filter(edge => edge.taskId !== id && edge.dependsOnId !== id);
    for (const edge of outbound) {
        // Cascade: the blocked deliverable loses an inbound edge. It is bumped but never version-checked.
        if (ctx.projects.has(edge.taskId)) touchProject(ctx, edge.taskId);
    }
    for (const key of [...ctx.milestoneRows.keys()]) {
        if (/** @type {{ projectId: string }} */ (ctx.milestoneRows.get(key)).projectId === id) ctx.milestoneRows.delete(key);
    }
    ctx.touchedProjects.delete(id);
    ctx.changedProjects.delete(id);
    if (wasCreated) ctx.createdProjects.delete(id);
    else ctx.deletedProjects.add(id);
    return inverse;
}

/**
 * @param {Pick<ApplyDependency, "taskId" | "dependsOnId" | "fromMilestone" | "toMilestone">} a
 * @param {Pick<ApplyDependency, "taskId" | "dependsOnId" | "fromMilestone" | "toMilestone">} b
 * @returns {boolean}
 */
function sameEdge(a, b) {
    return a.taskId === b.taskId && a.dependsOnId === b.dependsOnId
        && a.fromMilestone === b.fromMilestone && a.toMilestone === b.toMilestone;
}

/**
 * True when the edge was already in the model the set started from (NULL milestones compare equal).
 * @param {Ctx} ctx
 * @param {ApplyDependency} edge
 * @returns {boolean}
 */
function isOriginalEdge(ctx, edge) {
    return ctx.original.dependencies.some(other => sameEdge(other, edge));
}

/**
 * Reads the optional from and to keys of a dependency op: absent or null is Lite's default endpoint (null).
 * @param {Op} op
 * @returns {{ from: string | null, to: string | null }}
 */
function edgeKeys(op) {
    return {
        from: typeof op.fromMilestone === 'string' ? op.fromMilestone : null,
        to: typeof op.toMilestone === 'string' ? op.toMilestone : null,
    };
}

/** @type {OpHandler} */
function opDependencyAdd(ctx, op, index) {
    const task = resolveProject(ctx, op.task, index);
    const blocker = resolveProject(ctx, op.dependsOn, index);
    if (!task || !blocker) return null;
    const before = ctx.errors.length;
    if (task.id === blocker.id) {
        addError(ctx, ERROR_CODES.SELF_DEPENDENCY, index, task.name + ' cannot depend on itself.', { task: task.id });
        return null;
    }
    const keys = edgeKeys(op);
    for (const key of [keys.from, keys.to]) {
        if (key !== null && !ctx.workflowKeys.includes(key)) {
            addError(ctx, ERROR_CODES.UNKNOWN_MILESTONE, index, 'Unknown milestone "' + key + '".', { key });
        }
    }
    if (ctx.errors.length > before) return null;
    const candidate = { taskId: task.id, dependsOnId: blocker.id, fromMilestone: keys.from, toMilestone: keys.to };
    if (ctx.dependencies.some(edge => sameEdge(edge, candidate))) {
        addError(ctx, ERROR_CODES.DUPLICATE_DEPENDENCY, index, blocker.name + ' is already a dependency with these milestones.', { task: task.id, dependsOn: blocker.id });
        return null;
    }
    let position = 0;
    for (const edge of ctx.dependencies) {
        if (edge.taskId === task.id) position = Math.max(position, edge.position + 1);
    }
    const edge = { ...candidate, position };
    ctx.dependencies = [...ctx.dependencies, edge];
    ctx.addedEdges.push({ opIndex: index, edge });
    // The edge belongs to the blocked deliverable; the blocker is neither version-checked nor bumped.
    touchProject(ctx, task.id);
    return [{ op: 'dependency.remove', task: task.id, dependsOn: blocker.id, fromMilestone: keys.from, toMilestone: keys.to }];
}

/** @type {OpHandler} */
function opDependencyRemove(ctx, op, index) {
    const task = resolveProject(ctx, op.task, index);
    const blocker = resolveProject(ctx, op.dependsOn, index);
    if (!task || !blocker) return null;
    const keys = edgeKeys(op);
    const candidate = { taskId: task.id, dependsOnId: blocker.id, fromMilestone: keys.from, toMilestone: keys.to };
    if (!ctx.dependencies.some(edge => sameEdge(edge, candidate))) {
        addError(ctx, ERROR_CODES.NOT_FOUND, index, task.name + ' does not depend on ' + blocker.name + ' with these milestones.', { task: task.id, dependsOn: blocker.id });
        return null;
    }
    ctx.dependencies = ctx.dependencies.filter(edge => !sameEdge(edge, candidate));
    touchProject(ctx, task.id);
    return [{ op: 'dependency.add', task: task.id, dependsOn: blocker.id, fromMilestone: keys.from, toMilestone: keys.to }];
}

/**
 * D-24: checks only the edges this set added (and that are still there at the end). A loop is an error with
 * rejectCycles and a warning without it; either way it carries the loop and the one shared message.
 * @param {Ctx} ctx
 */
function checkNewLoops(ctx) {
    const added = ctx.addedEdges.filter(entry =>
        ctx.dependencies.some(edge => sameEdge(edge, entry.edge)) && !isOriginalEdge(ctx, entry.edge));
    if (added.length === 0) return;
    const found = findFirstLoop(
        { workspace: ctx.original.workspace, projects: ctx.projects, dependencies: ctx.dependencies },
        added.map(entry => entry.edge),
    );
    if (!found) return;
    const opIndex = added[found.index].opIndex;
    const message = formatCycleMessage(found.loop);
    if (ctx.opts.rejectCycles) addError(ctx, ERROR_CODES.CYCLE, opIndex, message, { loop: found.loop });
    else ctx.warnings.push({ code: WARNING_CODES.CYCLE, opIndex, loop: found.loop, message });
}

/**
 * Group names follow the deliverable rules (D-16): trimmed, 1..LIMITS.NAME_MAX code points, exactly unique among the
 * other groups of the workspace (no case folding, no Unicode normalization). Returns the trimmed name or null after
 * reporting the error.
 * @param {Ctx} ctx
 * @param {unknown} raw
 * @param {string | null} selfId id of the group being renamed, excluded from the uniqueness check
 * @param {number} opIndex
 * @returns {string | null}
 */
function checkGroupName(ctx, raw, selfId, opIndex) {
    const name = typeof raw === 'string' ? raw.trim() : '';
    if (name === '') {
        addError(ctx, ERROR_CODES.EMPTY_NAME, opIndex, 'Enter a group name.');
        return null;
    }
    if (name.length > LIMITS.NAME_MAX * 2 || Array.from(name).length > LIMITS.NAME_MAX) {
        addError(ctx, ERROR_CODES.NAME_TOO_LONG, opIndex, 'Names can be at most ' + LIMITS.NAME_MAX + ' characters.');
        return null;
    }
    for (const other of ctx.groups.values()) {
        if (other.id !== selfId && other.name === name) {
            addError(ctx, ERROR_CODES.DUPLICATE_NAME, opIndex, 'A group named "' + name + '" already exists.', { name });
            return null;
        }
    }
    return name;
}

/**
 * Resolves the id a group op addresses. Reports NOT_FOUND and returns null when the group is not in this workspace.
 * @param {Ctx} ctx
 * @param {unknown} value
 * @param {number} opIndex
 * @returns {ApplyGroup | null}
 */
function resolveGroup(ctx, value, opIndex) {
    /** @type {ApplyGroup | undefined} */
    let row;
    if (typeof value === 'string' && UUID_PATTERN.test(value)) {
        row = ctx.groups.get(value);
    } else if (typeof value === 'string') {
        // A ref names a group created earlier in the set (the undo of a delete recreates the group under one).
        const entry = ctx.refs.get(value);
        if (!entry || entry.kind !== 'group') {
            addError(ctx, ERROR_CODES.UNKNOWN_REF, opIndex, '"' + value + '" is not a group created earlier in this change set.', { ref: value });
            return null;
        }
        if (entry.id === null) return null;
        row = ctx.groups.get(entry.id);
    }
    if (!row) {
        addError(ctx, ERROR_CODES.NOT_FOUND, opIndex, 'Group not found in this workspace.', { id: value });
        return null;
    }
    return row;
}

/**
 * Group ids in display order (position, then the order they are held in).
 * @param {Ctx} ctx
 * @returns {string[]}
 */
function orderedGroupIds(ctx) {
    return [...ctx.groups.values()]
        .map((group, at) => ({ group, at }))
        .sort((a, b) => (a.group.position - b.group.position) || (a.at - b.at))
        .map(entry => entry.group.id);
}

/**
 * Renumbers the groups to the given order, positions 0..n-1. Only groups whose position changes are rewritten, and
 * their version is not touched: a position-only change is not a version bump.
 * @param {Ctx} ctx
 * @param {string[]} ids
 */
function applyGroupOrder(ctx, ids) {
    ids.forEach((id, position) => {
        const group = /** @type {ApplyGroup} */ (ctx.groups.get(id));
        if (group.position !== position) ctx.groups.set(id, { ...group, position });
    });
}

/**
 * @param {Ctx} ctx
 * @param {string} id
 */
function touchGroup(ctx, id) {
    if (!ctx.createdGroups.has(id)) ctx.touchedGroups.add(id);
}

/**
 * D-18: the non-filterable groups are a list of names in the workspace settings.
 * @param {Ctx} ctx
 * @returns {string[]}
 */
function nonFilterableList(ctx) {
    return Array.isArray(ctx.settings.non_filterable_groups) ? ctx.settings.non_filterable_groups : [];
}

/**
 * @param {Ctx} ctx
 * @param {string[]} list
 */
function setNonFilterable(ctx, list) {
    ctx.settings = { ...ctx.settings, non_filterable_groups: list };
    ctx.settingsPatch = { ...(ctx.settingsPatch || {}), nonFilterableGroups: [...list] };
}

/**
 * Called when a group that the set created is deleted later in the same set. The group never existed before the set, so
 * the undo ops that create, rename or move it go, and so does the group field of the undo ops that put a deliverable
 * back into it. (A group that existed before the set keeps all of these: its undo recreates it at the position and under
 * the name it had at delete time, and the earlier rename and move undo ops are re-pointed at that restore ref.)
 * @param {Ctx} ctx
 * @param {string} id
 */
function purgeCreatedGroupMentions(ctx, id) {
    for (let k = 0; k < ctx.inverseByOp.length; k++) {
        const list = ctx.inverseByOp[k];
        if (!list) continue;
        ctx.inverseByOp[k] = list.filter(o => {
            if (o.id === id && typeof o.op === 'string' && o.op.startsWith('group.')) return false;
            if (o.op === 'task.update' && o.patch && o.patch.group === id) {
                const { group, ...rest } = o.patch;
                if (Object.keys(rest).length === 0) return false;
                o.patch = rest;
            }
            return true;
        });
    }
}

/** @type {OpHandler} */
function opGroupCreate(ctx, op, index) {
    const ref = typeof op.ref === 'string' ? op.ref : null;
    if (!claimRef(ctx, ref, index, 'group')) return null;
    const name = checkGroupName(ctx, op.name, null, index);
    if (name === null) return null;
    const id = nextId(ctx);
    const order = orderedGroupIds(ctx);
    const position = typeof op.position === 'number' ? Math.min(op.position, order.length) : order.length;
    order.splice(position, 0, id);
    ctx.groups.set(id, { id, name, position, version: 1 });
    ctx.createdGroups.add(id);
    applyGroupOrder(ctx, order);
    if (op.nonFilterable === true && !nonFilterableList(ctx).includes(name)) setNonFilterable(ctx, [...nonFilterableList(ctx), name]);
    if (ref !== null) ctx.refs.set(ref, { kind: 'group', id });
    return [{ op: 'group.delete', id }];
}

/** @type {OpHandler} */
function opGroupRename(ctx, op, index) {
    const group = resolveGroup(ctx, op.id, index);
    if (!group) return null;
    const name = checkGroupName(ctx, op.name, group.id, index);
    if (name === null) return null;
    const previous = group.name;
    const list = nonFilterableList(ctx);
    if (previous !== name && list.includes(previous)) {
        setNonFilterable(ctx, list.map(entry => (entry === previous ? name : entry)));
    }
    ctx.groups.set(group.id, { ...group, name });
    touchGroup(ctx, group.id);
    return [{ op: 'group.rename', id: group.id, name: previous }];
}

/** @type {OpHandler} */
function opGroupMove(ctx, op, index) {
    const group = resolveGroup(ctx, op.id, index);
    if (!group) return null;
    const order = orderedGroupIds(ctx);
    const previous = order.indexOf(group.id);
    order.splice(previous, 1);
    order.splice(Math.min(/** @type {number} */ (op.toIndex), order.length), 0, group.id);
    applyGroupOrder(ctx, order);
    touchGroup(ctx, group.id);
    return [{ op: 'group.move', id: group.id, toIndex: previous }];
}

/** @type {OpHandler} */
function opGroupDelete(ctx, op, index) {
    const group = resolveGroup(ctx, op.id, index);
    if (!group) return null;
    const id = group.id;
    const wasCreated = ctx.createdGroups.has(id);
    const order = orderedGroupIds(ctx);
    const previousIndex = order.indexOf(id);
    const list = nonFilterableList(ctx);
    const flagged = list.includes(group.name);
    const members = [...ctx.projects.values()].filter(row => row.groupId === id);

    /** @type {Op[]} */
    const inverse = [];
    if (!wasCreated) {
        ctx.restoreCounter += 1;
        const restoreRef = 'restore_' + ctx.restoreCounter;
        ctx.groupRestoreRefs.set(id, restoreRef);
        // The undo recreates the group as it is now: same name, same position. Any rename or move of this group earlier in
        // the set has its own undo op, which runs after this one and is re-pointed at the restore ref, so the group ends
        // up at its starting name and position (and the groups around it where they started).
        inverse.push({
            op: 'group.create', ref: restoreRef, name: group.name, position: previousIndex, nonFilterable: flagged,
        });
        for (const member of members) inverse.push({ op: 'task.update', id: member.id, patch: { group: restoreRef } });
    }
    if (wasCreated) purgeCreatedGroupMentions(ctx, id);

    ctx.groups.delete(id);
    order.splice(previousIndex, 1);
    applyGroupOrder(ctx, order);
    if (flagged) setNonFilterable(ctx, list.filter(entry => entry !== group.name));
    // Members are set to no group by the database foreign key; their version still moves (D-10), so they are touched.
    for (const member of members) {
        ctx.projects.set(member.id, { ...member, groupId: null });
        touchProject(ctx, member.id);
    }
    ctx.touchedGroups.delete(id);
    if (wasCreated) ctx.createdGroups.delete(id);
    else ctx.deletedGroups.add(id);
    return inverse;
}

/** @type {Record<string, OpHandler>} */
const HANDLERS = {
    'group.create': opGroupCreate,
    'group.rename': opGroupRename,
    'group.move': opGroupMove,
    'group.delete': opGroupDelete,
    'milestone.set': opMilestoneSet,
    'task.create': opTaskCreate,
    'task.update': opTaskUpdate,
    'task.delete': opTaskDelete,
    'dependency.add': opDependencyAdd,
    'dependency.remove': opDependencyRemove,
};

/**
 * The existing entities an op addresses directly by id: these need an entry in expected (D-10). Refs name entities
 * created in the same set and are never versioned.
 * @param {Op} op
 * @returns {{ kind: 'project' | 'group', id: string }[]}
 */
function directTargets(op) {
    /** @type {{ kind: 'project' | 'group', id: string }[]} */
    const targets = [];
    /**
     * @param {'project' | 'group'} kind
     * @param {unknown} value
     */
    const add = (kind, value) => {
        if (typeof value === 'string' && UUID_PATTERN.test(value)) targets.push({ kind, id: value });
    };
    switch (op.op) {
        case 'task.update':
        case 'task.delete':
            add('project', op.id);
            break;
        case 'milestone.set':
        case 'dependency.add':
        case 'dependency.remove':
            add('project', op.task);
            break;
        case 'group.rename':
        case 'group.move':
        case 'group.delete':
            add('group', op.id);
            break;
        default:
            break;
    }
    return targets;
}

/**
 * D-10: every existing entity an op targets directly must carry the version the client loaded. A missing entry is
 * MISSING_VERSION, every mismatch is gathered into one CONFLICT error listing all of them. Returns the errors.
 * @param {ApplyModel} model
 * @param {Op[]} ops
 * @param {Record<string, number>} expected
 * @returns {ApplyError[]}
 */
function checkExpectedVersions(model, ops, expected) {
    /** @type {Map<string, { kind: 'project' | 'group', id: string, opIndex: number }>} */
    const seen = new Map();
    ops.forEach((op, opIndex) => {
        for (const target of directTargets(op)) {
            const exists = target.kind === 'project' ? model.projects.has(target.id) : model.groups.has(target.id);
            if (exists && !seen.has(target.id)) seen.set(target.id, { ...target, opIndex });
        }
    });
    /** @type {ApplyError[]} */
    const errors = [];
    /** @type {{ kind: 'project' | 'group', id: string, expected: number, actual: number }[]} */
    const conflicts = [];
    let firstConflictOp = null;
    for (const target of seen.values()) {
        const actual = /** @type {{ version: number }} */ (
            target.kind === 'project' ? model.projects.get(target.id) : model.groups.get(target.id)).version;
        if (!Object.hasOwn(expected, target.id)) {
            errors.push({
                code: ERROR_CODES.MISSING_VERSION,
                opIndex: target.opIndex,
                message: 'The loaded version of this ' + (target.kind === 'project' ? 'deliverable' : 'group') + ' is missing from the change set.',
                kind: target.kind,
                id: target.id,
            });
        } else if (expected[target.id] !== actual) {
            conflicts.push({ kind: target.kind, id: target.id, expected: expected[target.id], actual });
            if (firstConflictOp === null) firstConflictOp = target.opIndex;
        }
    }
    if (conflicts.length > 0) {
        errors.push({
            code: ERROR_CODES.CONFLICT,
            opIndex: firstConflictOp,
            message: 'Someone else changed this roadmap since you loaded it. Reload to see their changes.',
            conflicts,
        });
    }
    return errors;
}

/**
 * @returns {Record<string, any>}
 */
function emptyResolved() {
    return {
        groups: { insert: [], update: [], delete: [] },
        projects: { insert: [], update: [], delete: [] },
        milestones: { upsert: [] },
        dependencies: { insert: [], delete: [] },
        settings: null,
    };
}

/**
 * @param {ApplyModel} model
 * @param {ApplyError[]} errors
 */
function failure(model, errors) {
    return {
        ok: false,
        model,
        resolved: emptyResolved(),
        touched: { projects: /** @type {string[]} */ ([]), groups: /** @type {string[]} */ ([]) },
        versions: /** @type {Record<string, number>} */ ({}),
        created: /** @type {Record<string, string>} */ ({}),
        inverse: null,
        warnings: /** @type {ApplyWarning[]} */ ([]),
        errors,
    };
}

/**
 * @param {ApplyGroup} row
 * @returns {Record<string, any>}
 */
function groupRow(row) {
    return { id: row.id, name: row.name, position: row.position };
}

/**
 * @param {ApplyProject} row
 * @returns {Record<string, any>}
 */
function projectRow(row) {
    return {
        id: row.id,
        name: row.name,
        groupId: row.groupId,
        atRisk: row.atRisk,
        descoped: row.descoped,
        showInTimeline: row.showInTimeline,
        tags: [...row.tags],
        link: row.link,
        displayOrder: row.displayOrder,
    };
}

/**
 * A deliverable restored by the undo of a delete may belong to a group that an earlier op of the set deleted, so the
 * group's restore sits after it in the list. Moves each such group.create to just before the first op that needs it.
 * @param {Op[]} ops
 * @returns {Op[]}
 */
function hoistGroupRestores(ops) {
    const out = [...ops];
    for (let i = 0; i < out.length; i++) {
        const op = out[i];
        if (op.op !== 'task.create' || typeof op.group !== 'string') continue;
        const at = out.findIndex((other, position) => position > i && other.op === 'group.create' && other.ref === op.group);
        if (at === -1) continue;
        out.splice(i, 0, ...out.splice(at, 1));
        i += 1;
    }
    return out;
}

/**
 * Applies a change set to an edit model without mutating it.
 *
 * opts: newId (required to create entities; ids are never chosen by clients), expected (id to loaded version),
 * checkVersions (default true; only internal callers such as the Lite import turn it off), rejectCycles (default true)
 * and widenRange (default true, D-25).
 *
 * The whole set is validated first: when any error exists, ok is false, resolved is empty and nothing else is
 * produced (D-03). On success every touched existing entity gets exactly +1 version per set and created entities
 * start at 1, so versions and inverse.expected can be predicted without a database.
 * @param {ApplyModel} model
 * @param {unknown} ops
 * @param {ApplyOptions} [opts]
 */
export function applyOps(model, ops, opts) {
    const options = opts || {};
    const body = options.expected === undefined ? { ops } : { ops, expected: options.expected };
    const shapeErrors = validateOps(body);
    if (shapeErrors.length > 0) return failure(model, shapeErrors);
    const list = /** @type {Op[]} */ (ops);

    if (options.checkVersions !== false) {
        const versionErrors = checkExpectedVersions(model, list, options.expected || {});
        if (versionErrors.length > 0) return failure(model, versionErrors);
    }

    /** @type {Ctx} */
    const ctx = {
        opts: {
            newId: options.newId,
            checkVersions: options.checkVersions !== false,
            rejectCycles: options.rejectCycles !== false,
            widenRange: options.widenRange !== false,
        },
        original: model,
        workflowKeys: model.workspace.workflow.filter(item => item.type === 'milestone').map(item => item.key),
        settings: model.workspace.settings,
        settingsPatch: null,
        groups: new Map(model.groups),
        projects: new Map(model.projects),
        dependencies: [...model.dependencies],
        addedEdges: [],
        refs: new Map(),
        touchedProjects: new Set(),
        touchedGroups: new Set(),
        changedProjects: new Set(),
        createdProjects: new Set(),
        deletedProjects: new Set(),
        createdGroups: new Set(),
        deletedGroups: new Set(),
        groupRestoreRefs: new Map(),
        restoreCounter: 0,
        restoreRefs: new Map(),
        inverseByOp: [],
        milestoneRows: new Map(),
        errors: [],
        warnings: [],
    };

    list.forEach((op, index) => {
        const handler = Object.hasOwn(HANDLERS, op.op) ? HANDLERS[op.op] : null;
        if (!handler) {
            addError(ctx, ERROR_CODES.INVALID_OP, index, 'The op "' + op.op + '" is not supported yet.');
            return;
        }
        const inverse = handler(ctx, op, index);
        if (inverse) ctx.inverseByOp[index] = inverse;
    });
    checkNewLoops(ctx);
    if (ctx.errors.length > 0) return failure(model, ctx.errors);

    // Versions: +1 once per touched existing entity, created entities (added by later handlers) start at 1.
    /** @type {Record<string, number>} */
    const versions = {};
    const nextProjects = new Map();
    for (const [id, row] of ctx.projects) {
        if (ctx.createdProjects.has(id)) {
            versions[id] = 1;
            nextProjects.set(id, row);
        } else if (ctx.touchedProjects.has(id)) {
            const version = row.version + 1;
            versions[id] = version;
            nextProjects.set(id, { ...row, version });
        } else {
            nextProjects.set(id, row);
        }
    }
    const nextGroups = new Map();
    for (const [id, row] of ctx.groups) {
        if (ctx.createdGroups.has(id)) {
            versions[id] = 1;
            nextGroups.set(id, row);
        } else if (ctx.touchedGroups.has(id)) {
            const version = row.version + 1;
            versions[id] = version;
            nextGroups.set(id, { ...row, version });
        } else {
            nextGroups.set(id, row);
        }
    }

    // An edge captured when one deliverable was deleted may name another that is deleted later in the same set. The undo
    // restores the later one first, so such ids are replaced by that restore ref. The same holds for a group deleted
    // after an op that names it: the undo puts it back through its restore ref.
    /** @param {unknown} group */
    const groupRef = group => (typeof group === 'string' && ctx.groupRestoreRefs.has(group) ? ctx.groupRestoreRefs.get(group) : group);
    const inverseOps = hoistGroupRestores(ctx.inverseByOp.filter(Boolean).reverse().flat().map(inverseOp => {
        if (inverseOp.op === 'dependency.add') {
            return {
                ...inverseOp,
                task: ctx.restoreRefs.get(inverseOp.task) || inverseOp.task,
                dependsOn: ctx.restoreRefs.get(inverseOp.dependsOn) || inverseOp.dependsOn,
            };
        }
        if (inverseOp.op === 'group.rename' || inverseOp.op === 'group.move') return { ...inverseOp, id: groupRef(inverseOp.id) };
        if (inverseOp.op === 'task.create') return { ...inverseOp, group: groupRef(inverseOp.group) };
        if (inverseOp.op === 'task.update' && Object.hasOwn(inverseOp.patch, 'group')) {
            return { ...inverseOp, patch: { ...inverseOp.patch, group: groupRef(inverseOp.patch.group) } };
        }
        return inverseOp;
    }));
    /** @type {Record<string, number>} */
    const inverseExpected = {};
    for (const inverseOp of inverseOps) {
        for (const target of directTargets(inverseOp)) {
            if (Object.hasOwn(versions, target.id)) inverseExpected[target.id] = versions[target.id];
        }
    }

    // An edge that was in the starting model and is back (removed and re-added in one set) is the original edge again.
    const finalDependencies = ctx.dependencies.map(edge => ctx.original.dependencies.find(other => sameEdge(other, edge)) || edge);
    const resolved = emptyResolved();
    resolved.dependencies.insert = finalDependencies
        .filter(edge => !isOriginalEdge(ctx, edge))
        .map(edge => ({ taskId: edge.taskId, dependsOnId: edge.dependsOnId, fromMilestone: edge.fromMilestone, toMilestone: edge.toMilestone, position: edge.position }));
    // Edges of a deleted deliverable go with it through the database cascade, so only edges between survivors are rows.
    resolved.dependencies.delete = ctx.original.dependencies
        .filter(edge => ctx.projects.has(edge.taskId) && ctx.projects.has(edge.dependsOnId) && !finalDependencies.some(other => sameEdge(other, edge)))
        .map(edge => ({ taskId: edge.taskId, dependsOnId: edge.dependsOnId, fromMilestone: edge.fromMilestone, toMilestone: edge.toMilestone }));
    resolved.groups.insert = [...ctx.createdGroups].map(id => groupRow(/** @type {ApplyGroup} */ (ctx.groups.get(id))));
    // Every surviving group whose name or position differs from the starting model; a position-only change is no version bump.
    resolved.groups.update = [...ctx.groups.values()]
        .filter(group => {
            const before = model.groups.get(group.id);
            return before !== undefined && (before.name !== group.name || before.position !== group.position);
        })
        .map(groupRow);
    resolved.groups.delete = [...ctx.deletedGroups];
    resolved.projects.insert = [...ctx.createdProjects].map(id => projectRow(/** @type {ApplyProject} */ (ctx.projects.get(id))));
    resolved.projects.update = [...ctx.changedProjects].map(id => projectRow(/** @type {ApplyProject} */ (ctx.projects.get(id))));
    resolved.projects.delete = [...ctx.deletedProjects];
    resolved.milestones.upsert = [...ctx.milestoneRows.values()];
    resolved.settings = ctx.settingsPatch;

    return {
        ok: true,
        model: {
            workspace: { ...model.workspace, settings: ctx.settings },
            groups: nextGroups,
            projects: nextProjects,
            dependencies: finalDependencies,
        },
        resolved,
        touched: { projects: [...ctx.touchedProjects], groups: [...ctx.touchedGroups] },
        versions,
        created: Object.fromEntries([...ctx.refs]
            .filter(([, entry]) => entry.id !== null && (ctx.projects.has(entry.id) || ctx.groups.has(entry.id)))
            .map(([ref, entry]) => [ref, /** @type {string} */ (entry.id)])),
        inverse: { ops: inverseOps, expected: inverseExpected },
        warnings: ctx.warnings,
        errors: /** @type {ApplyError[]} */ ([]),
    };
}
