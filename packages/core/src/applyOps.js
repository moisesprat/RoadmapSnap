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
 *   settingsPatch: { startMonth?: string, endMonth?: string } | null,
 *   groups: Map<string, ApplyGroup>,
 *   projects: Map<string, ApplyProject>,
 *   dependencies: ApplyDependency[],
 *   refs: Map<string, { kind: 'project' | 'group', id: string | null }>,
 *   touchedProjects: Set<string>,
 *   touchedGroups: Set<string>,
 *   changedProjects: Set<string>,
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
 * @param {ApplyProject} row the deliverable as it is before the date is applied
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
    ctx.touchedProjects.add(id);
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

/** @type {OpHandler} */
function opTaskUpdate(ctx, op, index) {
    const row = resolveProject(ctx, op.id, index);
    if (!row) return null;
    const patch = /** @type {Record<string, any>} */ (op.patch);
    const supported = ['name'];
    const unsupported = Object.keys(patch).filter(field => !supported.includes(field));
    if (unsupported.length > 0) {
        addError(ctx, ERROR_CODES.INVALID_OP, index, 'task.update does not support the field "' + unsupported[0] + '" yet.');
        return null;
    }
    const name = checkName(ctx, patch.name, row.id, index);
    if (name === null) return null;
    ctx.projects.set(row.id, { ...row, name });
    ctx.changedProjects.add(row.id);
    touchProject(ctx, row.id);
    return [{ op: 'task.update', id: row.id, patch: { name: row.name } }];
}

/** @type {Record<string, OpHandler>} */
const HANDLERS = {
    'milestone.set': opMilestoneSet,
    'task.update': opTaskUpdate,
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
        refs: new Map(),
        touchedProjects: new Set(),
        touchedGroups: new Set(),
        changedProjects: new Set(),
        milestoneRows: new Map(),
        errors: [],
        warnings: [],
    };

    /** @type {Op[][]} */
    const inverseByOp = [];
    list.forEach((op, index) => {
        const handler = Object.hasOwn(HANDLERS, op.op) ? HANDLERS[op.op] : null;
        if (!handler) {
            addError(ctx, ERROR_CODES.INVALID_OP, index, 'The op "' + op.op + '" is not supported yet.');
            return;
        }
        const inverse = handler(ctx, op, index);
        if (inverse) inverseByOp[index] = inverse;
    });
    if (ctx.errors.length > 0) return failure(model, ctx.errors);

    // Versions: +1 once per touched existing entity, created entities (added by later handlers) start at 1.
    /** @type {Record<string, number>} */
    const versions = {};
    const nextProjects = new Map();
    for (const [id, row] of ctx.projects) {
        if (ctx.touchedProjects.has(id)) {
            const version = row.version + 1;
            versions[id] = version;
            nextProjects.set(id, { ...row, version });
        } else {
            nextProjects.set(id, row);
        }
    }
    const nextGroups = new Map();
    for (const [id, row] of ctx.groups) {
        if (ctx.touchedGroups.has(id)) {
            const version = row.version + 1;
            versions[id] = version;
            nextGroups.set(id, { ...row, version });
        } else {
            nextGroups.set(id, row);
        }
    }

    const inverseOps = inverseByOp.filter(Boolean).reverse().flat();
    /** @type {Record<string, number>} */
    const inverseExpected = {};
    for (const inverseOp of inverseOps) {
        for (const target of directTargets(inverseOp)) {
            if (Object.hasOwn(versions, target.id)) inverseExpected[target.id] = versions[target.id];
        }
    }

    const resolved = emptyResolved();
    resolved.projects.update = [...ctx.changedProjects].map(id => projectRow(/** @type {ApplyProject} */ (ctx.projects.get(id))));
    resolved.milestones.upsert = [...ctx.milestoneRows.values()];
    resolved.settings = ctx.settingsPatch;

    return {
        ok: true,
        model: {
            workspace: { ...model.workspace, settings: ctx.settings },
            groups: nextGroups,
            projects: nextProjects,
            dependencies: ctx.dependencies,
        },
        resolved,
        touched: { projects: [...ctx.touchedProjects], groups: [...ctx.touchedGroups] },
        versions,
        created: /** @type {Record<string, string>} */ ({}),
        inverse: { ops: inverseOps, expected: inverseExpected },
        warnings: ctx.warnings,
        errors: /** @type {ApplyError[]} */ ([]),
    };
}
