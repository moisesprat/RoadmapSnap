/**
 * RoadmapSnap core: Lite config validation.
 * validateConfig(config, { root }) returns { errors, warnings } as lists of messages. Errors block rendering and import,
 * warnings never do. The root names the object in messages ("CONFIG" in Lite and in an uploaded file), so the source
 * holds no uppercase config identifier and Lite keeps its messages byte for byte. The date and name helpers below are
 * private on purpose: core already exports parseMonthYear, parseDDMMYYYY and getDependencyTaskName with other rules.
 * Pure: no DOM, no storage, no clock.
 */

const LITE_DATE = /^(0?[1-9]|[12][0-9]|3[01])\/(0?[1-9]|1[0-2])\/\d{4}$/;

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isLiteDate(value) {
    return typeof value === 'string' && LITE_DATE.test(value.trim());
}

/**
 * MM/YYYY as the first day of that month, or null.
 * @param {unknown} text
 * @returns {Date | null}
 */
function monthStart(text) {
    if (!text || typeof text !== 'string') return null;
    const parts = text.trim().split('/');
    if (parts.length !== 2) return null;
    const month = parseInt(parts[0], 10);
    const year = parseInt(parts[1], 10);
    if (isNaN(month) || isNaN(year) || month < 1 || month > 12) return null;
    return new Date(year, month - 1, 1);
}

/**
 * Strict DD/MM/YYYY as a Date, or null. A day past the month end is null here (31/04/2026), unlike core's
 * parseDDMMYYYY that rolls it over.
 * @param {unknown} text
 * @returns {Date | null}
 */
function strictDate(text) {
    if (!text || typeof text !== 'string') return null;
    const parts = text.trim().split('/');
    if (parts.length !== 3) return null;
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10);
    const year = parseInt(parts[2], 10);
    if (isNaN(day) || isNaN(month) || isNaN(year)) return null;
    if (month < 1 || month > 12) return null;
    const date = new Date(year, month - 1, day);
    if (date.getDate() !== day || date.getMonth() !== month - 1 || date.getFullYear() !== year) return null;
    return date;
}

/**
 * The task name of a dependency entry (a string or an object with a task).
 * @param {any} dep
 * @returns {any}
 */
function dependencyName(dep) {
    return typeof dep === 'string' ? dep : (dep && dep.task);
}

/**
 * Structural and semantic checks of a Lite config. Errors block, warnings are reported and rendering continues.
 * @param {any} config
 * @param {{ root?: string }} [options] root names the config in messages (default "config")
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function validateConfig(config, { root = 'config' } = {}) {
    /** @type {string[]} */
    const errors = [];
    /** @type {string[]} */
    const warnings = [];

    if (!config) {
        errors.push(root + ' is missing.');
        return { errors, warnings };
    }

    // --- TIMELINE ---
    if (!config.TIMELINE || typeof config.TIMELINE !== 'object') {
        errors.push(root + '.TIMELINE must exist and be an object.');
    } else {
        if (config.TIMELINE.START_MONTH === undefined || config.TIMELINE.START_MONTH === null || config.TIMELINE.START_MONTH === '') {
            errors.push(root + '.TIMELINE must have START_MONTH.');
        }
        if (config.TIMELINE.END_MONTH === undefined || config.TIMELINE.END_MONTH === null || config.TIMELINE.END_MONTH === '') {
            errors.push(root + '.TIMELINE must have END_MONTH.');
        }
        if (config.TIMELINE.TODAY != null && config.TIMELINE.TODAY !== '' && !isLiteDate(config.TIMELINE.TODAY)) {
            warnings.push('TIMELINE.TODAY must match DD/MM/YYYY format when set.');
        }
        const first = monthStart(config.TIMELINE.START_MONTH);
        const last = monthStart(config.TIMELINE.END_MONTH);
        if (first && last && first > last) {
            warnings.push('TIMELINE.START_MONTH is after TIMELINE.END_MONTH.');
        }
    }

    // --- WORKFLOW ---
    if (!Array.isArray(config.WORKFLOW)) {
        errors.push(root + '.WORKFLOW must be an array.');
    } else {
        if (config.WORKFLOW.length < 3) {
            errors.push(root + '.WORKFLOW must have at least 3 items.');
        }
        for (let i = 0; i < config.WORKFLOW.length; i++) {
            const item = config.WORKFLOW[i];
            const expectedType = (i % 2 === 0) ? 'state' : 'milestone';
            if (!item || item.type !== expectedType) {
                errors.push(root + '.WORKFLOW must alternate state/milestone: index ' + i + ' should be type "' + expectedType + '".');
            } else if (typeof item.key !== 'string' || !item.key.trim()) {
                errors.push(root + '.WORKFLOW item at index ' + i + ' must have a non-empty "key" property.');
            }
        }
        if (config.WORKFLOW.length >= 3) {
            const lastItem = config.WORKFLOW[config.WORKFLOW.length - 1];
            if (!lastItem || lastItem.type !== 'state') {
                errors.push(root + '.WORKFLOW must end with a state item.');
            }
        }
    }

    // First milestone key, for the per-deliverable check below.
    let firstMilestoneKey = null;
    if (Array.isArray(config.WORKFLOW)) {
        for (let j = 0; j < config.WORKFLOW.length; j++) {
            if (config.WORKFLOW[j] && config.WORKFLOW[j].type === 'milestone') {
                firstMilestoneKey = config.WORKFLOW[j].key;
                break;
            }
        }
    }

    // --- DELIVERABLES ---
    if (!Array.isArray(config.DELIVERABLES)) {
        errors.push(root + '.DELIVERABLES must be an array.');
    } else {
        if (config.DELIVERABLES.length === 0) {
            errors.push(root + '.DELIVERABLES must be a non-empty array.');
        }
        const allDeliverableNames = config.DELIVERABLES
            .map((/** @type {any} */ d) => (d && typeof d.name === 'string' && d.name ? d.name.trim() : ''))
            .filter(Boolean);
        /** @type {string[]} */
        const names = [];
        for (let d = 0; d < config.DELIVERABLES.length; d++) {
            const del = config.DELIVERABLES[d];
            if (!del || typeof del !== 'object') {
                errors.push('Deliverable at index ' + d + ' must be an object.');
                continue;
            }
            if (typeof del.name !== 'string' || !del.name.trim()) {
                errors.push('Each deliverable must have a non-empty "name" string (index ' + d + ').');
            } else {
                if (names.indexOf(del.name) !== -1) {
                    errors.push('Duplicate deliverable name: "' + del.name + '".');
                }
                names.push(del.name);
            }
            if (!del.milestones || typeof del.milestones !== 'object' || Array.isArray(del.milestones)) {
                errors.push('Each deliverable must have a "milestones" object (deliverable: "' + (del.name || 'index ' + d) + '").');
            } else if (firstMilestoneKey != null && del.milestones[firstMilestoneKey] === undefined) {
                errors.push('The first milestone key "' + firstMilestoneKey + '" must appear in every deliverable\'s milestones (deliverable: "' + (del.name || 'index ' + d) + '").');
            }

            // Warnings: milestone date format
            if (del.milestones && typeof del.milestones === 'object') {
                for (const mk in del.milestones) {
                    if (Object.prototype.hasOwnProperty.call(del.milestones, mk)) {
                        const val = del.milestones[mk];
                        if (val != null && val !== '' && !isLiteDate(val)) {
                            warnings.push('Milestone date for "' + (del.name || '?') + '".' + mk + ' does not match DD/MM/YYYY: ' + val);
                        }
                    }
                }
            }

            // Warnings: dependencies reference an unknown task
            if (Array.isArray(del.dependencies)) {
                for (let x = 0; x < del.dependencies.length; x++) {
                    const taskName = dependencyName(del.dependencies[x]);
                    if (taskName && allDeliverableNames.indexOf(taskName) === -1) {
                        warnings.push('Dependency references task "' + taskName + '" not found in DELIVERABLES (deliverable: "' + (del.name || '?') + '").');
                    }
                }
            }
        }

        // Warnings: GROUP_ORDER names a group no deliverable belongs to
        if (Array.isArray(config.GROUP_ORDER) && config.GROUP_ORDER.length > 0) {
            const deliverableGroups = new Set();
            for (let g = 0; g < config.DELIVERABLES.length; g++) {
                const grp = config.DELIVERABLES[g] && config.DELIVERABLES[g].group;
                if (typeof grp === 'string' && grp.trim()) deliverableGroups.add(grp.trim());
            }
            for (let o = 0; o < config.GROUP_ORDER.length; o++) {
                const orderName = config.GROUP_ORDER[o];
                if (typeof orderName === 'string' && orderName.trim() && !deliverableGroups.has(orderName.trim())) {
                    warnings.push('GROUP_ORDER contains group "' + orderName + '" not present in any deliverable.');
                }
            }
        }

        // Warnings: a showInTimeline deliverable with milestone dates outside the range
        if (config.TIMELINE && config.TIMELINE.START_MONTH != null && config.TIMELINE.END_MONTH != null) {
            const rangeStart = monthStart(config.TIMELINE.START_MONTH);
            let rangeEnd = monthStart(config.TIMELINE.END_MONTH);
            if (rangeStart && rangeEnd) {
                rangeEnd = new Date(rangeEnd.getFullYear(), rangeEnd.getMonth() + 1, 0);
                for (let idx = 0; idx < config.DELIVERABLES.length; idx++) {
                    const d2 = config.DELIVERABLES[idx];
                    if (!d2 || !d2.showInTimeline || !d2.milestones) continue;
                    for (const mkey in d2.milestones) {
                        if (!Object.prototype.hasOwnProperty.call(d2.milestones, mkey)) continue;
                        const dateStr = d2.milestones[mkey];
                        if (dateStr == null || dateStr === '') continue;
                        const md = strictDate(dateStr);
                        if (!md) continue;
                        if (md < rangeStart || md > rangeEnd) {
                            warnings.push('Deliverable "' + (d2.name || '?') + '" (showInTimeline: true) has milestone "' + mkey + '" date ' + dateStr + ' outside TIMELINE range ' + config.TIMELINE.START_MONTH + ' to ' + config.TIMELINE.END_MONTH + '.');
                            break;
                        }
                    }
                }
            }
        }
    }

    return { errors, warnings };
}
