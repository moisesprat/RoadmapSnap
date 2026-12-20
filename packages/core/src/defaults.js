/**
 * RoadmapSnap core: display defaults equal to js/config_base.js.
 * A SaaS workspace stores only the labels and texts its owner changed; the adapter merges them over these
 * values so the page reads the same as a Lite config that omits them (D-04).
 * Pure: no DOM, no storage, no clock.
 */

/** @type {Readonly<{ singular: string, plural: string, columnHeader: string, scopeLabel: string }>} */
export const DEFAULT_ENTITY_LABELS = Object.freeze({
    singular: 'Deliverable',
    plural: 'Deliverables',
    columnHeader: 'Deliverable',
    scopeLabel: 'deliverables',
});

/** @type {Readonly<{ title: string, totalSubtitleSuffix: string }>} */
export const DEFAULT_DASHBOARD_TEXT = Object.freeze({
    title: 'Project Roadmap Dashboard',
    totalSubtitleSuffix: 'in roadmap scope',
});

/**
 * The entity nouns chrome copy uses ("Add deliverable", "No deliverables yet"), read from a workspace's
 * entity_labels with the core defaults filling a missing or empty label. The lowercase forms are for
 * mid-sentence copy. Pure: callers pass the workspace and never read the label themselves.
 * @param {{ entity_labels?: Record<string, unknown> | null } | null | undefined} workspace
 * @returns {{ singular: string, plural: string, singularLower: string, pluralLower: string }}
 */
export function entityNouns(workspace) {
    const labels = (workspace && workspace.entity_labels) || {};
    const pick = (/** @type {unknown} */ value, /** @type {string} */ fallback) =>
        typeof value === 'string' && value.trim() !== '' ? value : fallback;
    const singular = pick(labels.singular, DEFAULT_ENTITY_LABELS.singular);
    const plural = pick(labels.plural, DEFAULT_ENTITY_LABELS.plural);
    return { singular, plural, singularLower: singular.toLowerCase(), pluralLower: plural.toLowerCase() };
}
