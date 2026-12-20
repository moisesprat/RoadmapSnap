/**
 * RoadmapSnap core: the v1 change-set contract (D-22, D-10).
 * A change set is { ops, expected }: an ordered list of ops plus a map from entity id to the version the client
 * loaded. This module fixes the op vocabulary, the limits, the error and warning codes, the JSON Schema handed to
 * Phase 5 and the API tests, and the strict shape check (validateOps). Later phases add ops, they never change these.
 * Pure: no DOM, no storage, no clock, no dependencies. validateOps does no coercion: a wrong type is an error.
 */

/** The ten v1 op names (D-22). */
export const OP_TYPES = Object.freeze([
    'group.create',
    'group.rename',
    'group.move',
    'group.delete',
    'task.create',
    'task.update',
    'task.delete',
    'milestone.set',
    'dependency.add',
    'dependency.remove',
]);

/** A client-chosen name for an entity created earlier in the same set. No hyphen, so it never looks like a UUID. */
export const REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,31}$/;

/** Ids are lowercase UUIDs, the form PostgreSQL returns. */
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Limits enforced identically in the browser and the API (flagged assumption A-03-01). */
export const LIMITS = Object.freeze({
    NAME_MAX: 200,
    TAG_MAX: 60,
    TAGS_MAX: 50,
    LINK_MAX: 2048,
    OPS_MAX: 500,
    DISPLAY_ORDER_MAX: 2000000000,
    YEAR_MIN: 2000,
    YEAR_MAX: 2100,
});

export const ERROR_CODES = Object.freeze({
    INVALID_OP: 'INVALID_OP',
    NOT_FOUND: 'NOT_FOUND',
    UNKNOWN_REF: 'UNKNOWN_REF',
    DUPLICATE_REF: 'DUPLICATE_REF',
    DUPLICATE_NAME: 'DUPLICATE_NAME',
    EMPTY_NAME: 'EMPTY_NAME',
    NAME_TOO_LONG: 'NAME_TOO_LONG',
    UNKNOWN_MILESTONE: 'UNKNOWN_MILESTONE',
    INVALID_DATE: 'INVALID_DATE',
    INVALID_LINK: 'INVALID_LINK',
    INVALID_TAG: 'INVALID_TAG',
    SELF_DEPENDENCY: 'SELF_DEPENDENCY',
    DUPLICATE_DEPENDENCY: 'DUPLICATE_DEPENDENCY',
    CYCLE: 'CYCLE',
    MISSING_VERSION: 'MISSING_VERSION',
    CONFLICT: 'CONFLICT',
});

export const WARNING_CODES = Object.freeze({
    MILESTONE_ORDER: 'MILESTONE_ORDER',
    CYCLE: 'CYCLE',
    RANGE_WIDENED: 'RANGE_WIDENED',
});

/**
 * @typedef {{ code: string, opIndex: number | null, message: string }} OpError
 */

/**
 * Field kinds. Each op below lists its required and optional fields by kind; validateOps and OPS_JSON_SCHEMA are both
 * generated from this one table so the two cannot drift.
 * - id: a UUID. ref: a REF_PATTERN name. reference: a UUID or a ref. group: a reference or null (never '').
 * - index: a non-negative integer. order: an integer 0..LIMITS.DISPLAY_ORDER_MAX. key: a non-empty string. keyOrNull and link: that or null. date: ISO text or null.
 * - tags: an array of strings. milestones: an object of key to ISO text or null. patch: a task.update patch.
 */
const PATCH_FIELDS = Object.freeze({
    name: 'string',
    group: 'group',
    atRisk: 'boolean',
    descoped: 'boolean',
    showInTimeline: 'boolean',
    tags: 'tags',
    link: 'link',
});

const OP_SPECS = Object.freeze({
    'group.create': { required: { name: 'string' }, optional: { ref: 'ref', position: 'index', nonFilterable: 'boolean' } },
    // rename and move also take the ref of a group created earlier in the set: the undo of a delete recreates the group
    // under a restore ref and re-points the rename and move ops of the same set at it.
    'group.rename': { required: { id: 'reference', name: 'string' }, optional: {} },
    'group.move': { required: { id: 'reference', toIndex: 'index' }, optional: {} },
    'group.delete': { required: { id: 'id' }, optional: {} },
    'task.create': {
        required: { name: 'string' },
        optional: {
            ref: 'ref', group: 'group', atRisk: 'boolean', descoped: 'boolean', showInTimeline: 'boolean',
            tags: 'tags', link: 'link', milestones: 'milestones',
            // Position among the deliverables (smaller first). Omitted, the new deliverable goes last. The undo of a
            // task.delete sets it so the restored deliverable returns to its old place.
            displayOrder: 'order',
        },
    },
    'task.update': { required: { id: 'id', patch: 'patch' }, optional: {} },
    'task.delete': { required: { id: 'id' }, optional: {} },
    'milestone.set': { required: { task: 'reference', key: 'key', date: 'date' }, optional: {} },
    'dependency.add': {
        required: { task: 'reference', dependsOn: 'reference' },
        optional: { fromMilestone: 'keyOrNull', toMilestone: 'keyOrNull' },
    },
    'dependency.remove': {
        required: { task: 'reference', dependsOn: 'reference' },
        optional: { fromMilestone: 'keyOrNull', toMilestone: 'keyOrNull' },
    },
});

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isReference(value) {
    return typeof value === 'string' && (UUID_PATTERN.test(value) || REF_PATTERN.test(value));
}

/**
 * The reason a value does not fit a field kind, or null when it fits.
 * @param {string} kind
 * @param {unknown} value
 * @returns {string | null}
 */
function kindProblem(kind, value) {
    switch (kind) {
        case 'string':
            return typeof value === 'string' ? null : 'must be a string';
        case 'boolean':
            return typeof value === 'boolean' ? null : 'must be true or false';
        case 'id':
            return typeof value === 'string' && UUID_PATTERN.test(value) ? null : 'must be an id';
        case 'ref':
            return typeof value === 'string' && REF_PATTERN.test(value) ? null : 'must be a ref (letters, digits and underscores, starting with a letter or underscore, up to 32 characters)';
        case 'reference':
            return isReference(value) ? null : 'must be an id or a ref created earlier in the set';
        case 'group':
            if (value === null || isReference(value)) return null;
            return value === '' ? 'must be an id, a ref or null, never an empty string' : 'must be an id, a ref or null';
        case 'index':
            return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? null : 'must be a non-negative integer';
        case 'order':
            return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= LIMITS.DISPLAY_ORDER_MAX
                ? null
                : 'must be an integer from 0 to ' + LIMITS.DISPLAY_ORDER_MAX;
        case 'key':
            return typeof value === 'string' && value !== '' ? null : 'must be a non-empty string';
        case 'keyOrNull':
            return value === null || (typeof value === 'string' && value !== '') ? null : 'must be a non-empty string or null';
        case 'link':
            return value === null || typeof value === 'string' ? null : 'must be a string or null';
        case 'date':
            return value === null || typeof value === 'string' ? null : 'must be a string or null';
        case 'tags':
            return Array.isArray(value) && value.every(item => typeof item === 'string') ? null : 'must be an array of strings';
        case 'milestones': {
            if (!isPlainObject(value)) return 'must be an object of milestone key to date';
            const ok = Object.keys(value).every(key => value[key] === null || typeof value[key] === 'string');
            return ok ? null : 'must map each milestone key to a date string or null';
        }
        default:
            return 'has an unknown kind';
    }
}

/**
 * Checks the fields of one object against a required/optional field table. Pushes one error per problem.
 * @param {Record<string, unknown>} value
 * @param {string} label op name or "task.update patch" for messages
 * @param {Record<string, string>} required
 * @param {Record<string, string>} optional
 * @param {number} opIndex
 * @param {OpError[]} errors
 */
function checkFields(value, label, required, optional, opIndex, errors) {
    for (const key of Object.keys(value)) {
        if (!Object.hasOwn(required, key) && !Object.hasOwn(optional, key)) {
            errors.push({ code: ERROR_CODES.INVALID_OP, opIndex, message: label + ' has an unknown field "' + key + '".' });
        }
    }
    for (const field of Object.keys(required)) {
        if (!Object.hasOwn(value, field) || value[field] === undefined) {
            errors.push({ code: ERROR_CODES.INVALID_OP, opIndex, message: label + ' needs the field "' + field + '".' });
        }
    }
    for (const field of [...Object.keys(required), ...Object.keys(optional)]) {
        if (!Object.hasOwn(value, field) || value[field] === undefined) continue;
        const kind = Object.hasOwn(required, field) ? required[field] : optional[field];
        if (kind === 'patch') continue;
        const problem = kindProblem(kind, value[field]);
        if (problem) {
            errors.push({ code: ERROR_CODES.INVALID_OP, opIndex, message: 'Field "' + field + '" of ' + label + ' ' + problem + '.' });
        }
    }
}

/**
 * Strict shape check of a change set body { ops, expected }. No coercion, no defaults. Returns every problem found
 * (an empty array means the body is well formed). Names, dates, links and tags are checked against their limits by
 * applyOps, not here.
 * @param {unknown} body
 * @returns {OpError[]}
 */
export function validateOps(body) {
    /** @type {OpError[]} */
    const errors = [];
    if (!isPlainObject(body)) {
        return [{ code: ERROR_CODES.INVALID_OP, opIndex: null, message: 'A change set must be an object with an "ops" array.' }];
    }
    for (const key of Object.keys(body)) {
        if (key !== 'ops' && key !== 'expected') {
            errors.push({ code: ERROR_CODES.INVALID_OP, opIndex: null, message: 'A change set has an unknown field "' + key + '".' });
        }
    }
    const ops = body.ops;
    if (!Array.isArray(ops)) {
        errors.push({ code: ERROR_CODES.INVALID_OP, opIndex: null, message: 'A change set needs an "ops" array.' });
    } else if (ops.length === 0) {
        errors.push({ code: ERROR_CODES.INVALID_OP, opIndex: null, message: 'A change set needs at least one op.' });
    } else if (ops.length > LIMITS.OPS_MAX) {
        errors.push({ code: ERROR_CODES.INVALID_OP, opIndex: null, message: 'A change set holds at most ' + LIMITS.OPS_MAX + ' ops.' });
    } else {
        ops.forEach((op, index) => validateOp(op, index, errors));
    }
    if (Object.hasOwn(body, 'expected') && body.expected !== undefined) {
        const expected = body.expected;
        if (!isPlainObject(expected)) {
            errors.push({ code: ERROR_CODES.INVALID_OP, opIndex: null, message: '"expected" must be an object of id to version.' });
        } else {
            for (const id of Object.keys(expected)) {
                const version = expected[id];
                if (!UUID_PATTERN.test(id) || typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
                    errors.push({ code: ERROR_CODES.INVALID_OP, opIndex: null, message: '"expected" must map each id to a positive integer version.' });
                    break;
                }
            }
        }
    }
    return errors;
}

/**
 * @param {unknown} op
 * @param {number} index
 * @param {OpError[]} errors
 */
function validateOp(op, index, errors) {
    if (!isPlainObject(op)) {
        errors.push({ code: ERROR_CODES.INVALID_OP, opIndex: index, message: 'Each op must be an object.' });
        return;
    }
    const name = op.op;
    if (typeof name !== 'string') {
        errors.push({ code: ERROR_CODES.INVALID_OP, opIndex: index, message: 'Each op needs an "op" name.' });
        return;
    }
    if (!Object.hasOwn(OP_SPECS, name)) {
        errors.push({ code: ERROR_CODES.INVALID_OP, opIndex: index, message: 'Unknown op "' + name + '".' });
        return;
    }
    const spec = /** @type {{ required: Record<string, string>, optional: Record<string, string> }} */ (
        /** @type {Record<string, unknown>} */ (OP_SPECS)[name]);
    /** @type {Record<string, unknown>} */
    const fields = {};
    for (const key of Object.keys(op)) {
        if (key !== 'op') fields[key] = op[key];
    }
    checkFields(fields, name, spec.required, spec.optional, index, errors);
    if (name === 'task.update' && Object.hasOwn(fields, 'patch')) {
        const patch = fields.patch;
        if (!isPlainObject(patch)) {
            errors.push({ code: ERROR_CODES.INVALID_OP, opIndex: index, message: 'Field "patch" of task.update must be an object.' });
        } else if (Object.keys(patch).length === 0) {
            errors.push({ code: ERROR_CODES.INVALID_OP, opIndex: index, message: 'Field "patch" of task.update needs at least one field.' });
        } else {
            checkFields(patch, 'task.update patch', {}, PATCH_FIELDS, index, errors);
        }
    }
}

/**
 * The JSON Schema fragment for one field kind, mirroring kindProblem.
 * @param {string} kind
 * @returns {Record<string, unknown>}
 */
function kindSchema(kind) {
    const uuid = UUID_PATTERN.source;
    const ref = REF_PATTERN.source;
    switch (kind) {
        case 'string': return { type: 'string' };
        case 'boolean': return { type: 'boolean' };
        case 'id': return { type: 'string', pattern: uuid };
        case 'ref': return { type: 'string', pattern: ref };
        case 'reference': return { type: 'string', pattern: '(' + uuid + ')|(' + ref + ')' };
        case 'group': return { type: ['string', 'null'], pattern: '(' + uuid + ')|(' + ref + ')' };
        case 'index': return { type: 'integer', minimum: 0 };
        case 'order': return { type: 'integer', minimum: 0, maximum: LIMITS.DISPLAY_ORDER_MAX };
        case 'key': return { type: 'string', minLength: 1 };
        case 'keyOrNull': return { type: ['string', 'null'], minLength: 1 };
        case 'link': return { type: ['string', 'null'] };
        case 'date': return { type: ['string', 'null'] };
        case 'tags': return { type: 'array', items: { type: 'string' } };
        case 'milestones': return { type: 'object', additionalProperties: { type: ['string', 'null'] } };
        default: return {};
    }
}

/**
 * @param {Record<string, string>} fields
 * @returns {Record<string, Record<string, unknown>>}
 */
function schemaProperties(fields) {
    /** @type {Record<string, Record<string, unknown>>} */
    const out = {};
    for (const key of Object.keys(fields)) {
        out[key] = fields[key] === 'patch'
            ? {
                type: 'object',
                minProperties: 1,
                additionalProperties: false,
                properties: schemaProperties(PATCH_FIELDS),
            }
            : kindSchema(fields[key]);
    }
    return out;
}

/**
 * The change set as a plain JSON Schema object, one oneOf branch per op, additionalProperties false everywhere.
 * Phase 5 hands this to the model; the API tests check it agrees with validateOps. Patterns that accept an id or a
 * ref join the two anchored sources with a parenthesized alternation.
 */
export const OPS_JSON_SCHEMA = Object.freeze({
    $schema: 'http://json-schema.org/draft-07/schema#',
    type: 'object',
    required: ['ops'],
    additionalProperties: false,
    properties: {
        ops: {
            type: 'array',
            minItems: 1,
            maxItems: LIMITS.OPS_MAX,
            items: {
                oneOf: Object.keys(OP_SPECS).map(name => {
                    const spec = /** @type {{ required: Record<string, string>, optional: Record<string, string> }} */ (
                        /** @type {Record<string, unknown>} */ (OP_SPECS)[name]);
                    return {
                        type: 'object',
                        required: ['op', ...Object.keys(spec.required)],
                        additionalProperties: false,
                        properties: {
                            op: { const: name },
                            ...schemaProperties(spec.required),
                            ...schemaProperties(spec.optional),
                        },
                    };
                }),
            },
        },
        expected: {
            type: 'object',
            propertyNames: { pattern: UUID_PATTERN.source },
            additionalProperties: { type: 'integer', minimum: 1 },
        },
    },
});
