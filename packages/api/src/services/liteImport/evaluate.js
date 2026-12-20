/**
 * Literal-only reading of an uploaded Lite config.js (IMP-01, T-03-21).
 *
 * The upload is arbitrary user JavaScript. It is parsed with acorn into an AST and that AST is walked by a whitelist:
 * objects, lists, text, numbers, true, false, null and a signed number. Nothing is ever run, so there is nothing to
 * sandbox: no eval, no Function, no vm, no dynamic import touches the text (tests/guards/no-exec-import.test.js keeps it
 * that way). Anything outside the whitelist is a reported error with its line, never a thrown exception.
 */

import * as acorn from 'acorn';

const MAX_DEPTH = 32;
const MAX_NODES = 200000;
const MAX_ERRORS = 100;
const SNIPPET_MAX = 60;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const NOT_A_CONFIG_MESSAGE = 'This file does not define CONFIG. Choose a Lite config.js.';

/**
 * @typedef {{ code: string, message: string, line: number | null, path: string | null }} ParseError
 */

/**
 * @param {string} text
 * @param {{ start: number, end: number }} node
 * @returns {string}
 */
function snippetOf(text, node) {
  const raw = text.slice(node.start, node.end).replace(/\s+/g, ' ').trim();
  return raw.length > SNIPPET_MAX ? `${raw.slice(0, SNIPPET_MAX)}...` : raw;
}

/**
 * The CONFIG object expression of a program, or an error entry. A program may hold 'use strict' directives and exactly
 * one statement: a const/let/var declaration of CONFIG, or window.CONFIG = { ... }.
 * @param {any} program
 * @param {string} text
 * @returns {{ root: any | null, errors: ParseError[] }}
 */
function findConfigNode(program, text) {
  /** @type {ParseError[]} */
  const errors = [];
  /** @type {any} */
  let root = null;
  let seen = 0;
  for (const statement of program.body) {
    if (statement.type === 'ExpressionStatement' && typeof statement.directive === 'string') {
      if (statement.directive === 'use strict') continue;
    }
    const candidate = configInitializer(statement);
    if (candidate !== null && root === null) {
      seen += 1;
      root = candidate;
      continue;
    }
    errors.push({
      code: 'NOT_PLAIN',
      message: `${snippetOf(text, statement)} is not a plain value. Import reads text, numbers, true or false, lists and objects only.`,
      line: statement.loc.start.line,
      path: null,
    });
  }
  if (seen === 0) errors.unshift({ code: 'NOT_A_CONFIG', message: NOT_A_CONFIG_MESSAGE, line: null, path: null });
  return { root, errors };
}

/**
 * The object literal a statement assigns to CONFIG, or null when the statement is anything else.
 * @param {any} statement
 * @returns {any | null}
 */
function configInitializer(statement) {
  if (statement.type === 'VariableDeclaration' && statement.declarations.length === 1) {
    const declarator = statement.declarations[0];
    if (declarator.id.type === 'Identifier' && declarator.id.name === 'CONFIG' && declarator.init?.type === 'ObjectExpression') {
      return declarator.init;
    }
    return null;
  }
  if (statement.type === 'ExpressionStatement' && statement.expression.type === 'AssignmentExpression') {
    const { operator, left, right } = statement.expression;
    const isWindowConfig =
      left.type === 'MemberExpression' &&
      !left.computed &&
      left.object.type === 'Identifier' &&
      left.object.name === 'window' &&
      left.property.type === 'Identifier' &&
      left.property.name === 'CONFIG';
    if (operator === '=' && isWindowConfig && right.type === 'ObjectExpression') return right;
  }
  return null;
}

/**
 * Reads the text of a Lite config file as data.
 * @param {string} source
 * @returns {{ config: Record<string, unknown> | null, locations: Map<string, number>, errors: ParseError[] }}
 */
export function parseConfigSource(source) {
  /** @type {Map<string, number>} */
  const locations = new Map();
  const text = typeof source === 'string' && source.charCodeAt(0) === 0xfeff ? source.slice(1) : String(source);

  /** @type {any} */
  let program;
  try {
    program = acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowHashBang: true });
  } catch (err) {
    const isSyntax = err instanceof SyntaxError;
    const message = isSyntax
      ? String(err.message).replace(/\s*\(\d+:\d+\)$/, '')
      : 'This file is nested too deeply to read.';
    return {
      config: null,
      locations,
      errors: [{ code: 'SYNTAX', message, line: isSyntax && /** @type {any} */ (err).loc ? /** @type {any} */ (err).loc.line : null, path: null }],
    };
  }

  const found = findConfigNode(program, text);
  /** @type {ParseError[]} */
  const errors = [...found.errors];
  if (found.root === null) return { config: null, locations, errors };

  let nodes = 0;
  let stopped = false;

  /**
   * @param {any} node
   * @param {string} message
   * @param {string} code
   * @param {string | null} path
   */
  const fail = (node, code, message, path) => {
    if (errors.length >= MAX_ERRORS) {
      stopped = true;
      return;
    }
    errors.push({ code, message, line: node.loc.start.line, path });
  };

  /**
   * @param {any} node
   * @param {string} path
   * @param {number} depth
   * @returns {unknown}
   */
  const evaluate = (node, path, depth) => {
    nodes += 1;
    if (nodes > MAX_NODES) {
      if (!stopped) fail(node, 'SIZE_LIMIT', 'This file holds more than ' + MAX_NODES + ' values. Choose a smaller file.', path || null);
      stopped = true;
      return null;
    }
    if (depth > MAX_DEPTH) {
      fail(node, 'DEPTH_LIMIT', 'Values are nested more than ' + MAX_DEPTH + ' levels deep.', path || null);
      return null;
    }
    if (path !== '' && !locations.has(path)) locations.set(path, node.loc.start.line);

    const notPlain = () => {
      fail(node, 'NOT_PLAIN', `${snippetOf(text, node)} is not a plain value. Import reads text, numbers, true or false, lists and objects only.`, path || null);
      return null;
    };

    switch (node.type) {
      case 'Literal': {
        if (node.regex || node.bigint !== undefined) return notPlain();
        return node.value;
      }
      case 'UnaryExpression': {
        const arg = node.argument;
        if ((node.operator === '-' || node.operator === '+') && arg.type === 'Literal' && typeof arg.value === 'number') {
          return node.operator === '-' ? -arg.value : arg.value;
        }
        return notPlain();
      }
      case 'TemplateLiteral': {
        if (node.expressions.length === 0 && node.quasis.length === 1) return node.quasis[0].value.cooked;
        return notPlain();
      }
      case 'ArrayExpression': {
        /** @type {unknown[]} */
        const list = [];
        node.elements.forEach((/** @type {any} */ element, /** @type {number} */ index) => {
          if (stopped) return;
          const child = `${path}[${index}]`;
          if (element === null) {
            fail(node, 'NOT_PLAIN', 'An empty slot in a list is not a plain value. Import reads text, numbers, true or false, lists and objects only.', child);
            return;
          }
          if (element.type === 'SpreadElement') {
            fail(element, 'NOT_PLAIN', `${snippetOf(text, element)} is not a plain value. Import reads text, numbers, true or false, lists and objects only.`, child);
            return;
          }
          list.push(evaluate(element, child, depth + 1));
        });
        return list;
      }
      case 'ObjectExpression': {
        /** @type {Record<string, unknown>} */
        const object = Object.create(null);
        for (const property of node.properties) {
          if (stopped) break;
          if (property.type !== 'Property') {
            // A spread element.
            fail(property, 'NOT_PLAIN', `${snippetOf(text, property)} is not a plain value. Import reads text, numbers, true or false, lists and objects only.`, path || null);
            continue;
          }
          if (property.kind !== 'init' || property.method || property.computed) {
            fail(property, 'NOT_PLAIN', `${snippetOf(text, property)} is not a plain value. Import reads text, numbers, true or false, lists and objects only.`, path || null);
            continue;
          }
          const keyNode = property.key;
          let key;
          if (keyNode.type === 'Identifier') key = keyNode.name;
          else if (keyNode.type === 'Literal' && (typeof keyNode.value === 'string' || typeof keyNode.value === 'number')) key = String(keyNode.value);
          else {
            fail(property, 'NOT_PLAIN', `${snippetOf(text, property)} is not a plain value. Import reads text, numbers, true or false, lists and objects only.`, path || null);
            continue;
          }
          const child = path === '' ? key : `${path}.${key}`;
          if (FORBIDDEN_KEYS.has(key)) {
            fail(property, 'FORBIDDEN_KEY', `The key "${key}" is not allowed in a config file.`, child);
            continue;
          }
          const value = evaluate(property.value, child, depth + 1);
          locations.set(child, property.loc.start.line);
          object[key] = value;
        }
        return object;
      }
      default:
        return notPlain();
    }
  };

  const config = /** @type {Record<string, unknown>} */ (evaluate(found.root, '', 0));
  return { config: errors.length === 0 ? config : null, locations, errors };
}
