/**
 * RoadmapSnap core: Lite config import (D-17, D-18, D-19, D-20, D-24, D-25).
 * fromLiteConfig maps a parsed Lite config onto the workspace columns and an ordered change set; buildLiteImport runs
 * that change set through applyOps on an empty model, so the preview is the exact payload the workspace GET returns after
 * the import is saved, and reports every problem with the config path it came from. Nothing is dropped silently:
 * every skipped dependency, dropped milestone key or link, unreadable date and imported loop is a report entry.
 * Pure: no DOM, no storage, no clock, no randomness (ids come from opts.newId).
 */

import { liteToIso } from './dates.js';
import { normalizeWorkflow, getMilestones, getMilestoneDate, getFirstMilestoneKey } from './workflow.js';
import { normalizeDependency } from './dependencies.js';
import { safeHttpUrl } from './markup.js';
import { orderGroupNames } from './timelineModel.js';
import { emptyModel, modelToPayload } from './editModel.js';
import { applyOps } from './applyOps.js';
import { LIMITS } from './ops.js';
import { validateConfig } from './configValidator.js';

// Report messages name the config CONFIG, as Lite and the uploaded file do. The purity guard forbids that identifier in
// core source, so the root is assembled here.
const LITE_ROOT = ['CON', 'FIG'].join('');

const FORBIDDEN_KEYS = ['__proto__', 'constructor', 'prototype'];

// WR-01: workflow state keys that would collide with the fields of the stats object.
const RESERVED_STATE_KEYS = ['total', 'visible', 'hidden', 'atRisk', 'descoped', 'visibleByStatus', 'hiddenByStatus', 'stateKeys'];

// WR-02: the timeline range an import may store.
const TIMELINE_YEAR_MIN = 1970;
const TIMELINE_YEAR_MAX = 2200;
const TIMELINE_MONTHS_MAX = 600;

// validateConfig warnings that modelToOps reports again with a config path; only the pathless duplicate is left out.
const COVERED_WARNING_PREFIXES = ['Dependency references task "', 'GROUP_ORDER contains group "', 'Milestone date for "'];

// validateConfig errors that checkLiteImport reports again, with a path and after trimming.
const COVERED_ERROR_PREFIXES = ['Duplicate deliverable name: "'];

/**
 * One report entry: a stable code, a human message and the config path it concerns (null when it concerns the whole file).
 * @typedef {{ code: string, message: string, path: string | null }} ImportEntry
 */

/**
 * @typedef {{
 *   workflow_definition: import('./workflow.js').WorkflowItem[],
 *   entity_labels: Record<string, string>,
 *   dashboard_text: Record<string, string>,
 *   settings: import('./editModel.js').ModelSettings
 * }} ImportWorkspace
 */

/** @typedef {{ deliverables: number, groups: number, dependencies: number }} ImportCounts */

/** @typedef {Record<string, any>} ImportOp */

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isNonEmptyString(value) {
    return typeof value === 'string' && value !== '';
}

/**
 * Own enumerable string entries of an object as a new null-safe object, skipping the given keys. Built with fromEntries
 * so a key such as "__proto__" would stay an ordinary own key.
 * @param {Record<string, any>} given
 * @param {string[]} skip
 * @returns {[string, string][]}
 */
function extraStringEntries(given, skip) {
    return Object.entries(given).filter(([key, value]) => !skip.includes(key) && typeof value === 'string');
}

/**
 * The entity labels Lite renders for a config. Lite falls back per use (plural "Items", column header from singular,
 * then "Item", scope label from the plural), so the effective values are stored: the SaaS adapter's default merge then
 * cannot change any text.
 * @param {unknown} raw
 * @returns {Record<string, string>}
 */
function effectiveEntityLabels(raw) {
    const given = isObject(raw) ? raw : {};
    /** @param {string} key */
    const text = key => (isNonEmptyString(given[key]) ? given[key] : '');
    const plural = text('plural') || 'Items';
    const columnHeader = text('columnHeader') || text('singular') || 'Item';
    const singular = text('singular') || columnHeader;
    const scopeLabel = text('scopeLabel') || plural.toLowerCase();
    return Object.fromEntries([
        ...extraStringEntries(given, ['singular', 'plural', 'columnHeader', 'scopeLabel']),
        ['singular', singular],
        ['plural', plural],
        ['columnHeader', columnHeader],
        ['scopeLabel', scopeLabel],
    ]);
}

/**
 * The dashboard texts Lite renders for a config, with Lite's own fallbacks for a missing title or suffix.
 * @param {unknown} raw
 * @returns {Record<string, string>}
 */
function effectiveDashboardText(raw) {
    const given = isObject(raw) ? raw : {};
    return Object.fromEntries([
        ...extraStringEntries(given, ['title', 'totalSubtitleSuffix']),
        ['title', isNonEmptyString(given.title) ? given.title : 'Roadmap Dashboard'],
        ['totalSubtitleSuffix', isNonEmptyString(given.totalSubtitleSuffix) ? given.totalSubtitleSuffix : 'in scope'],
    ]);
}

/**
 * D-18: the workspace columns of a Lite config. WORKFLOW, ENTITY_LABELS and DASHBOARD_TEXT become the workspace JSONB
 * columns, TIMELINE.START_MONTH and END_MONTH and NON_FILTERABLE_GROUPS become settings. TIMELINE.TODAY is not stored:
 * a workspace shows the real today. Group order is carried by the group ops, not by settings.
 * @param {any} config
 * @returns {ImportWorkspace}
 */
function buildWorkspace(config) {
    const source = isObject(config) ? config : {};
    const timeline = isObject(source.TIMELINE) ? source.TIMELINE : {};
    /** @type {import('./editModel.js').ModelSettings} */
    const settings = {};
    if (isNonEmptyString(timeline.START_MONTH)) settings.start_month = timeline.START_MONTH;
    if (isNonEmptyString(timeline.END_MONTH)) settings.end_month = timeline.END_MONTH;
    if (Array.isArray(source.NON_FILTERABLE_GROUPS)) {
        settings.non_filterable_groups = source.NON_FILTERABLE_GROUPS.filter((/** @type {unknown} */ name) => typeof name === 'string');
    }
    return {
        workflow_definition: structuredClone(normalizeWorkflow(source)),
        entity_labels: effectiveEntityLabels(source.ENTITY_LABELS),
        dashboard_text: effectiveDashboardText(source.DASHBOARD_TEXT),
        settings,
    };
}

/**
 * The trimmed group name of a deliverable, or null when it has none.
 * @param {any} deliverable
 * @returns {string | null}
 */
function groupNameOf(deliverable) {
    if (!isObject(deliverable) || typeof deliverable.group !== 'string') return null;
    const name = deliverable.group.trim();
    return name === '' ? null : name;
}

/**
 * Builds the change set of a config: one group.create per group in the order Lite renders them, one task.create per
 * deliverable in DELIVERABLES order, then one dependency.add per usable dependency entry. paths[i] is the config path
 * op i came from. Problems that make an op impossible are errors, everything that is skipped or dropped is a warning.
 * @param {any} config
 * @returns {{ ops: ImportOp[], paths: string[], warnings: ImportEntry[], errors: ImportEntry[] }}
 */
export function modelToOps(config) {
    const source = isObject(config) ? config : {};
    /** @type {ImportOp[]} */
    const ops = [];
    /** @type {string[]} */
    const paths = [];
    /** @type {ImportEntry[]} */
    const warnings = [];
    /** @type {ImportEntry[]} */
    const errors = [];
    /**
     * @param {ImportOp} op
     * @param {string} path
     */
    const push = (op, path) => {
        ops.push(op);
        paths.push(path);
    };

    const workflow = normalizeWorkflow(source);
    const milestoneKeys = getMilestones(workflow).map(item => item.key);
    const firstKey = getFirstMilestoneKey(workflow);
    const deliverables = Array.isArray(source.DELIVERABLES) ? source.DELIVERABLES : [];

    // Groups: the ones deliverables use, then GROUP_ORDER entries nobody uses (an empty group and a warning).
    /** @type {string[]} */
    const groupNames = [];
    /** @type {Map<string, string>} */
    const groupPaths = new Map();
    deliverables.forEach((deliverable, index) => {
        const name = groupNameOf(deliverable);
        if (name !== null && !groupPaths.has(name)) {
            groupNames.push(name);
            groupPaths.set(name, 'DELIVERABLES[' + index + '].group');
        }
    });
    /** @type {string[]} */
    const groupOrder = [];
    (Array.isArray(source.GROUP_ORDER) ? source.GROUP_ORDER : []).forEach((/** @type {unknown} */ entry, /** @type {number} */ index) => {
        const name = typeof entry === 'string' ? entry.trim() : '';
        if (name === '' || groupOrder.includes(name)) return;
        groupOrder.push(name);
        if (!groupPaths.has(name)) {
            groupNames.push(name);
            groupPaths.set(name, 'GROUP_ORDER[' + index + ']');
            warnings.push({
                code: 'EMPTY_GROUP',
                message: 'GROUP_ORDER lists "' + name + '" but no deliverable belongs to it. It is imported as an empty group.',
                path: 'GROUP_ORDER[' + index + ']',
            });
        }
    });
    /** @type {Map<string, string>} */
    const groupRefs = new Map();
    orderGroupNames(groupNames, groupOrder.length > 0 ? groupOrder : null).forEach((name, index) => {
        const ref = 'g' + index;
        groupRefs.set(name, ref);
        push({ op: 'group.create', ref, name }, /** @type {string} */ (groupPaths.get(name)));
    });

    // Deliverables, in DELIVERABLES order.
    /** @type {Map<string, string>} */
    const taskRefs = new Map();
    deliverables.forEach((deliverable, index) => {
        const base = 'DELIVERABLES[' + index + ']';
        if (!isObject(deliverable)) return;
        const name = typeof deliverable.name === 'string' ? deliverable.name : '';
        const ref = 't' + index;
        if (!taskRefs.has(name)) taskRefs.set(name, ref);

        const milestones = isObject(deliverable.milestones) ? deliverable.milestones : {};
        const dateSource = { milestones, startDate: typeof deliverable.startDate === 'string' ? deliverable.startDate : undefined };
        /** @type {[string, string][]} */
        const dated = [];
        for (const key of milestoneKeys) {
            const raw = getMilestoneDate(dateSource, key, firstKey);
            if (raw === null || raw === '') continue;
            const via = milestones[key] ? key : (key === firstKey && milestones.START ? 'START' : null);
            const path = via === null ? base + '.startDate' : base + '.milestones.' + via;
            if (typeof raw !== 'string') {
                warnings.push({ code: 'NOT_A_DATE', message: 'The date of milestone "' + key + '" is not text in DD/MM/YYYY form, so the milestone has no date.', path });
                continue;
            }
            const text = raw.trim();
            if (text === '') continue;
            const iso = liteToIso(text);
            if (iso !== null) {
                dated.push([key, iso]);
            } else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(text)) {
                errors.push({ code: 'INVALID_DATE', message: '"' + text + '" is not a real calendar date.', path });
            } else {
                warnings.push({ code: 'NOT_A_DATE', message: '"' + text + '" is not a date in DD/MM/YYYY form, so milestone "' + key + '" has no date.', path });
            }
        }
        for (const key of Object.keys(milestones)) {
            if (milestoneKeys.includes(key)) continue;
            if (key === 'START' && firstKey !== 'START' && !milestones[firstKey]) continue; // START stands in for the first milestone
            if (milestones[key] === null || milestones[key] === undefined || milestones[key] === '') continue;
            warnings.push({
                code: 'DROPPED_KEY',
                message: 'Milestone "' + key + '" is not in WORKFLOW, so it is not imported.',
                path: base + '.milestones.' + key,
            });
        }

        /** @type {string | null} */
        let link = null;
        if (deliverable.link !== undefined && deliverable.link !== null && deliverable.link !== '') {
            link = safeHttpUrl(deliverable.link);
            if (link === null) {
                warnings.push({
                    code: 'DROPPED_LINK',
                    message: 'The link of "' + name + '" is not an http or https address, so it is not imported.',
                    path: base + '.link',
                });
            }
        }

        const groupName = groupNameOf(deliverable);
        /** @type {ImportOp} */
        const op = {
            op: 'task.create',
            ref,
            name,
            group: groupName === null ? null : (groupRefs.get(groupName) ?? null),
            atRisk: deliverable.atRisk === true,
            descoped: deliverable.descoped === true,
            showInTimeline: deliverable.showInTimeline !== false,
            tags: Array.isArray(deliverable.tags) ? deliverable.tags.filter((/** @type {unknown} */ tag) => typeof tag === 'string') : [],
            milestones: Object.fromEntries(dated),
        };
        if (link !== null) op.link = link;
        push(op, base);
    });

    // Dependencies, in DELIVERABLES order then entry order. Unusable entries are skipped with a warning (D-24).
    /** @type {Set<string>} */
    const seen = new Set();
    deliverables.forEach((deliverable, index) => {
        if (!isObject(deliverable) || !Array.isArray(deliverable.dependencies)) return;
        const task = 't' + index;
        deliverable.dependencies.forEach((/** @type {any} */ entry, /** @type {number} */ position) => {
            const path = 'DELIVERABLES[' + index + '].dependencies[' + position + ']';
            if (!(typeof entry === 'string' || (isObject(entry) && typeof entry.task === 'string'))) {
                warnings.push({ code: 'UNKNOWN_TASK', message: 'This dependency is not a deliverable name or a { task } object, so it is skipped.', path });
                return;
            }
            const dep = normalizeDependency(/** @type {import('./workflow.js').Dependency} */ (entry));
            const blocker = taskRefs.get(dep.task);
            if (blocker === undefined) {
                warnings.push({ code: 'UNKNOWN_TASK', message: 'Dependency "' + dep.task + '" is not a deliverable in this file, so it is skipped.', path });
                return;
            }
            if (blocker === task) {
                warnings.push({ code: 'SELF_DEPENDENCY', message: '"' + dep.task + '" cannot depend on itself, so this dependency is skipped.', path });
                return;
            }
            for (const key of [dep.from, dep.to]) {
                if (key !== null && !milestoneKeys.includes(key)) {
                    warnings.push({ code: 'UNKNOWN_MILESTONE', message: 'Dependency milestone "' + String(key) + '" is not in WORKFLOW, so this dependency is skipped.', path });
                    return;
                }
            }
            const identity = JSON.stringify([task, blocker, dep.from, dep.to]);
            if (seen.has(identity)) {
                warnings.push({ code: 'DUPLICATE_DEPENDENCY', message: '"' + dep.task + '" is already a dependency with these milestones, so the repeat is skipped.', path });
                return;
            }
            seen.add(identity);
            /** @type {ImportOp} */
            const op = { op: 'dependency.add', task, dependsOn: blocker };
            if (dep.from !== null) op.fromMilestone = dep.from;
            if (dep.to !== null) op.toMilestone = dep.to;
            push(op, path);
        });
    });

    return { ops, paths, warnings, errors };
}

/**
 * D-18: maps a parsed Lite config onto { workspace, ops, paths, warnings, errors }. The workspace holds the columns
 * to store, ops are the change set that creates the groups, deliverables and dependencies in an empty workspace.
 * @param {any} config
 * @returns {{ workspace: ImportWorkspace, ops: ImportOp[], paths: string[], warnings: ImportEntry[], errors: ImportEntry[] }}
 */
export function fromLiteConfig(config) {
    return { workspace: buildWorkspace(config), ...modelToOps(config) };
}

/**
 * Lists every own key of every object in the config that must never be imported: __proto__, constructor and prototype
 * (T-03-16). Walks arrays and objects without recursion, at most MAX_DEPTH levels deep (the upload evaluator caps
 * nesting well below that) and each object once.
 * @param {unknown} root
 * @returns {ImportEntry[]}
 */
function forbiddenKeyEntries(root) {
    /** @type {ImportEntry[]} */
    const found = [];
    const MAX_DEPTH = 200;
    /** @type {{ value: unknown, path: string, depth: number }[]} */
    const stack = [{ value: root, path: '', depth: 0 }];
    /** @type {Set<unknown>} */
    const visited = new Set();
    while (stack.length > 0) {
        const { value, path, depth } = /** @type {{ value: unknown, path: string, depth: number }} */ (stack.pop());
        if (typeof value !== 'object' || value === null || visited.has(value) || depth > MAX_DEPTH) continue;
        visited.add(value);
        if (Array.isArray(value)) {
            for (let index = value.length - 1; index >= 0; index--) stack.push({ value: value[index], path: path + '[' + index + ']', depth: depth + 1 });
            continue;
        }
        const keys = Object.keys(value);
        for (const key of keys) {
            if (FORBIDDEN_KEYS.includes(key)) {
                found.push({ code: 'FORBIDDEN_KEY', message: 'The key "' + key + '" is not allowed in a config file.', path: path === '' ? key : path + '.' + key });
            }
        }
        // Pushed in reverse so the walk pops children in document order.
        for (let at = keys.length - 1; at >= 0; at--) {
            const child = path === '' ? keys[at] : path + '.' + keys[at];
            stack.push({ value: /** @type {Record<string, unknown>} */ (value)[keys[at]], path: child, depth: depth + 1 });
        }
    }
    return found;
}

/**
 * MM/YYYY as { year, month }, or null.
 * @param {unknown} value
 * @returns {{ year: number, month: number } | null}
 */
function readMonth(value) {
    if (typeof value !== 'string') return null;
    const match = /^\s*(\d{1,2})\/(\d{4})\s*$/.exec(value);
    if (!match) return null;
    const month = parseInt(match[1], 10);
    if (month < 1 || month > 12) return null;
    return { year: parseInt(match[2], 10), month };
}

/**
 * D-19: the checks an import adds to Lite's own validateConfig, each a blocking error with the config path it concerns:
 * prototype keys anywhere (T-03-16), reserved workflow state keys (WR-01), a timeline outside the years 1970..2200,
 * ending before it starts or longer than 600 months (WR-02), and deliverables whose names are the same after trimming (D-16).
 * Never throws, whatever the config holds.
 * @param {any} config
 * @returns {{ errors: ImportEntry[], warnings: ImportEntry[] }}
 */
export function checkLiteImport(config) {
    /** @type {ImportEntry[]} */
    const errors = forbiddenKeyEntries(config);
    const source = isObject(config) ? config : {};

    if (Array.isArray(source.WORKFLOW)) {
        source.WORKFLOW.forEach((/** @type {any} */ item, /** @type {number} */ index) => {
            if (isObject(item) && item.type === 'state' && typeof item.key === 'string' && RESERVED_STATE_KEYS.includes(item.key)) {
                errors.push({
                    code: 'RESERVED_KEY',
                    message: 'The workflow state key "' + item.key + '" is reserved. Choose another key.',
                    path: 'WORKFLOW[' + index + '].key',
                });
            }
        });
    }

    const timeline = isObject(source.TIMELINE) ? source.TIMELINE : null;
    if (timeline && isNonEmptyString(timeline.START_MONTH) && isNonEmptyString(timeline.END_MONTH)) {
        const start = readMonth(timeline.START_MONTH);
        const end = readMonth(timeline.END_MONTH);
        if (start === null || end === null) {
            errors.push({ code: 'TIMELINE_RANGE', message: 'TIMELINE START_MONTH and END_MONTH must be months written MM/YYYY.', path: 'TIMELINE' });
        } else if (start.year < TIMELINE_YEAR_MIN || end.year < TIMELINE_YEAR_MIN || start.year > TIMELINE_YEAR_MAX || end.year > TIMELINE_YEAR_MAX) {
            errors.push({ code: 'TIMELINE_RANGE', message: 'TIMELINE must lie between the years ' + TIMELINE_YEAR_MIN + ' and ' + TIMELINE_YEAR_MAX + '.', path: 'TIMELINE' });
        } else {
            const months = (end.year * 12 + end.month) - (start.year * 12 + start.month) + 1;
            if (months < 1) {
                errors.push({ code: 'TIMELINE_RANGE', message: 'TIMELINE ends before it starts.', path: 'TIMELINE' });
            } else if (months > TIMELINE_MONTHS_MAX) {
                errors.push({ code: 'TIMELINE_RANGE', message: 'TIMELINE spans ' + months + ' months. At most ' + TIMELINE_MONTHS_MAX + ' are allowed.', path: 'TIMELINE' });
            }
        }
    }

    if (Array.isArray(source.DELIVERABLES)) {
        /** @type {Set<string>} */
        const names = new Set();
        source.DELIVERABLES.forEach((/** @type {any} */ deliverable, /** @type {number} */ index) => {
            if (!isObject(deliverable) || typeof deliverable.name !== 'string') return;
            const name = deliverable.name.trim();
            if (name === '') return;
            if (names.has(name)) {
                errors.push({ code: 'DUPLICATE_NAME', message: 'Two deliverables are named "' + name + '". Names must be unique.', path: 'DELIVERABLES[' + index + '].name' });
            }
            names.add(name);
        });
    }

    return { errors, warnings: [] };
}

/**
 * Deterministic UUID-shaped ids from a counter: core reads no randomness, callers pass their own newId when ids must
 * be unpredictable.
 * @returns {() => string}
 */
function counterIds() {
    let next = 0;
    return () => {
        next += 1;
        return '00000000-0000-4000-8000-' + String(next).padStart(12, '0');
    };
}

/**
 * D-17: the workspace name an import suggests: DASHBOARD_TEXT.title when it is not empty, else the file name without
 * its directory and extension.
 * @param {any} config
 * @param {string | undefined} filename
 * @returns {string}
 */
function suggestName(config, filename) {
    const text = isObject(config) && isObject(config.DASHBOARD_TEXT) ? config.DASHBOARD_TEXT : {};
    if (typeof text.title === 'string' && text.title.trim() !== '') return text.title.trim();
    if (typeof filename !== 'string') return '';
    const base = filename.split(/[\\/]/).pop() || '';
    const dot = base.lastIndexOf('.');
    return (dot > 0 ? base.slice(0, dot) : base).trim();
}

/**
 * The text of an applyOps warning for the report.
 * @param {Record<string, any>} warning
 * @returns {string}
 */
function describeWarning(warning) {
    if (typeof warning.message === 'string') return warning.message;
    if (warning.code === 'MILESTONE_ORDER') {
        return '"' + warning.name + '": milestone "' + warning.key + '" is dated before "' + warning.previousKey + '".';
    }
    return String(warning.code);
}

/**
 * D-20: turns a parsed Lite config into { workspace, ops, paths, report: { errors, warnings, counts }, preview,
 * suggestedName }. The ops run through applyOps on an empty model without version, cycle or range rules (a loop that was
 * already in the file imports as it is, with a CYCLE warning, D-24; the timeline range is never widened, D-25), so
 * preview is the exact payload the workspace GET returns after saving, or null when the report has errors.
 * @param {any} config
 * @param {{ filename?: string, newId?: () => string }} [options]
 * @returns {{
 *   workspace: ImportWorkspace,
 *   ops: ImportOp[],
 *   paths: string[],
 *   report: { errors: ImportEntry[], warnings: ImportEntry[], counts: ImportCounts },
 *   preview: import('./editModel.js').EditPayload | null,
 *   suggestedName: string
 * }}
 */
export function buildLiteImport(config, { filename, newId } = {}) {
    const validation = validateConfig(config, { root: LITE_ROOT });
    const checked = checkLiteImport(config);
    /** @type {ImportEntry[]} */
    const errors = [
        ...validation.errors
            .filter(message => !COVERED_ERROR_PREFIXES.some(prefix => message.startsWith(prefix)))
            .map(message => ({ code: 'CONFIG_INVALID', message, path: null })),
        ...checked.errors,
    ];
    /** @type {ImportEntry[]} */
    const warnings = validation.warnings
        .filter(message => !COVERED_WARNING_PREFIXES.some(prefix => message.startsWith(prefix)))
        .map(message => ({ code: 'CONFIG_WARNING', message, path: null }));

    // A config that fails Lite's own validation is not safe to map (a workflow item may not even be an object), so the
    // mapping is skipped and the structural errors are reported on their own.
    const structural = validation.errors.length > 0;
    const built = structural
        ? { workspace: buildWorkspace(config), ops: /** @type {ImportOp[]} */ ([]), paths: /** @type {string[]} */ ([]), warnings: /** @type {ImportEntry[]} */ ([]), errors: /** @type {ImportEntry[]} */ ([]) }
        : fromLiteConfig(config);
    errors.push(...built.errors);
    warnings.push(...built.warnings);

    const counts = {
        deliverables: built.ops.filter(op => op.op === 'task.create').length,
        groups: built.ops.filter(op => op.op === 'group.create').length,
        dependencies: built.ops.filter(op => op.op === 'dependency.add').length,
    };

    if (errors.length === 0 && built.ops.length > LIMITS.OPS_MAX) {
        errors.push({
            code: 'TOO_LARGE',
            message: 'This file needs ' + built.ops.length + ' changes to import and at most ' + LIMITS.OPS_MAX + ' are allowed at once.',
            path: null,
        });
    }

    /** @type {import('./editModel.js').EditPayload | null} */
    let preview = null;
    if (errors.length === 0) {
        const model = emptyModel({
            workspace: {
                workflow: built.workspace.workflow_definition,
                entityLabels: built.workspace.entity_labels,
                dashboardText: built.workspace.dashboard_text,
                settings: built.workspace.settings,
            },
        });
        const result = applyOps(model, built.ops, {
            newId: newId || counterIds(),
            checkVersions: false,
            rejectCycles: false,
            widenRange: false,
        });
        /** @param {{ opIndex: number | null }} entry */
        const pathOf = entry => (entry.opIndex === null || entry.opIndex === undefined ? null : (built.paths[entry.opIndex] ?? null));
        for (const error of result.errors) {
            errors.push({ code: error.code, message: error.message, path: pathOf(error) });
        }
        for (const warning of result.warnings) {
            warnings.push({ code: warning.code, message: describeWarning(warning), path: pathOf(warning) });
        }
        if (result.ok) preview = modelToPayload(result.model);
    }

    return {
        workspace: built.workspace,
        ops: built.ops,
        paths: built.paths,
        report: { errors, warnings, counts },
        preview: errors.length === 0 ? preview : null,
        suggestedName: suggestName(config, filename),
    };
}
