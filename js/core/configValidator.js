/**
 * RoadmapSnap — config validation (Lite binding)
 * validateConfig(config) returns { errors: [], warnings: [] }.
 * Errors block rendering; warnings are logged but rendering continues.
 * The rules live in packages/core/src/configValidator.js; this binding names the object CONFIG in messages.
 */

import * as core from '@roadmapsnap/core';

var DDMMYYYY = /^(0?[1-9]|[12][0-9]|3[01])\/(0?[1-9]|1[0-2])\/\d{4}$/;

function isDDMMYYYY(s) {
    return typeof s === 'string' && DDMMYYYY.test(s.trim());
}

/** Parse MM/YYYY to a Date (first day of month). */
function parseMonthYear(monthYearStr) {
    if (!monthYearStr || typeof monthYearStr !== 'string') return null;
    var parts = monthYearStr.trim().split('/');
    if (parts.length !== 2) return null;
    var month = parseInt(parts[0], 10);
    var year = parseInt(parts[1], 10);
    if (isNaN(month) || isNaN(year) || month < 1 || month > 12) return null;
    return new Date(year, month - 1, 1);
}

/** Parse DD/MM/YYYY to a Date. */
function parseDDMMYYYY(s) {
    if (!s || typeof s !== 'string') return null;
    var parts = s.trim().split('/');
    if (parts.length !== 3) return null;
    var day = parseInt(parts[0], 10);
    var month = parseInt(parts[1], 10);
    var year = parseInt(parts[2], 10);
    if (isNaN(day) || isNaN(month) || isNaN(year)) return null;
    if (month < 1 || month > 12) return null;
    var d = new Date(year, month - 1, day);
    if (d.getDate() !== day || d.getMonth() !== month - 1 || d.getFullYear() !== year) return null;
    return d;
}

/** Get task name from a dependency (string or { task: "..." }). */
function getDependencyTaskName(dep) {
    return typeof dep === 'string' ? dep : (dep && dep.task);
}

function validateConfig(config) {
    return core.validateConfig(config, { root: 'CONFIG' });
}

if (typeof window !== 'undefined') {
    window.validateConfig = validateConfig;
}

export {
    isDDMMYYYY, parseMonthYear, parseDDMMYYYY, getDependencyTaskName, validateConfig
};
