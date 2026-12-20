/**
 * IMP-01: what the literal-only reader accepts and the exact errors it reports, plus the upload size limits.
 * parseConfigSource is called directly; the 413 cases go through the real route with a signed editor token.
 */

import { build } from '../src/server.js';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseConfigSource } from '../src/services/liteImport/evaluate.js';
import { initTestAuth, signToken, bearer } from './helpers/auth.js';
import { requireDbEnv, uniq, createUser, createOrg, addMember, cleanup, closePools } from './helpers/db.js';

const PLAIN = 'Import reads text, numbers, true or false, lists and objects only.';

test('plain objects, lists, text, numbers, signed numbers, booleans, null and quasi-free templates are read as data', () => {
  const { config, errors } = parseConfigSource(
    "'use strict';\nconst CONFIG = { A: 'x', 'B-b': 2, 3: true, C: [1, -2, +3, null, false], D: `plain`, E: { F: {} }, };\n"
  );
  assert.deepEqual(errors, []);
  assert.equal(Object.getPrototypeOf(config), null, 'objects are built without a prototype');
  assert.deepEqual({ ...config.E }, { F: Object.create(null) });
  assert.equal(config.A, 'x');
  assert.equal(config['B-b'], 2);
  assert.equal(config['3'], true);
  assert.deepEqual(config.C, [1, -2, 3, null, false]);
  assert.equal(config.D, 'plain');
});

test('window.CONFIG = { ... } is accepted', () => {
  const { config, errors } = parseConfigSource('window.CONFIG = { A: 1 };');
  assert.deepEqual(errors, []);
  assert.equal(config.A, 1);
});

test('let and var declarations are accepted', () => {
  assert.deepEqual(parseConfigSource('let CONFIG = { A: 1 };').errors, []);
  assert.deepEqual(parseConfigSource('var CONFIG = { A: 1 };').errors, []);
});

test('a byte order mark and a hashbang are accepted', () => {
  assert.deepEqual(parseConfigSource('﻿const CONFIG = { A: 1 };').errors, []);
  assert.deepEqual(parseConfigSource('#!/usr/bin/env node\nconst CONFIG = { A: 1 };').errors, []);
});

test('comments and a trailing semicolon-free file are accepted', () => {
  const { config, errors } = parseConfigSource('// header\n/* block */\nconst CONFIG = {\n  // inside\n  A: 1,\n}');
  assert.deepEqual(errors, []);
  assert.equal(config.A, 1);
});

test('a non-literal value reports NOT_PLAIN with its line, its path and its snippet', () => {
  const { errors, config } = parseConfigSource('const CONFIG = {\n  A: 1,\n  B: Date.now(),\n};');
  assert.equal(config, null);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, 'NOT_PLAIN');
  assert.equal(errors[0].line, 3);
  assert.equal(errors[0].path, 'B');
  assert.equal(errors[0].message, `Date.now() is not a plain value. ${PLAIN}`);
});

test('the snippet is cut at 60 characters', () => {
  const long = 'x'.repeat(100);
  const { errors } = parseConfigSource(`const CONFIG = { A: f(${long}) };`);
  assert.equal(errors[0].code, 'NOT_PLAIN');
  const snippet = errors[0].message.split(' is not a plain value.')[0];
  assert.ok(snippet.length <= 63, `snippet was ${snippet.length} characters`);
  assert.ok(snippet.endsWith('...'));
});

test('an error inside a nested list carries its config path', () => {
  const { errors } = parseConfigSource('const CONFIG = {\n  DELIVERABLES: [\n    { name: "a" },\n    { name: foo },\n  ],\n};');
  assert.equal(errors[0].path, 'DELIVERABLES[1].name');
  assert.equal(errors[0].line, 4);
});

test('a prototype key reports FORBIDDEN_KEY at its line', () => {
  const { errors } = parseConfigSource('const CONFIG = {\n  A: { __proto__: {} },\n};');
  assert.equal(errors[0].code, 'FORBIDDEN_KEY');
  assert.equal(errors[0].line, 2);
});

test('a file with no CONFIG reports NOT_A_CONFIG with the interface text', () => {
  for (const source of ['', '// nothing here', 'const OTHER = {};', 'const CONFIG = [];', 'const CONFIG = 1;']) {
    const { errors, config } = parseConfigSource(source);
    assert.equal(config, null, source);
    assert.equal(errors[0].code, 'NOT_A_CONFIG', source);
    assert.equal(errors[0].message, 'This file does not define CONFIG. Choose a Lite config.js.', source);
  }
});

test('a syntax error reports SYNTAX with its line and no position suffix', () => {
  const { errors, config } = parseConfigSource('const CONFIG = {\n  A: ,\n};');
  assert.equal(config, null);
  assert.equal(errors[0].code, 'SYNTAX');
  assert.equal(errors[0].line, 2);
  assert.ok(!/\(\d+:\d+\)$/.test(errors[0].message), errors[0].message);
});

test('500 levels of nesting fail cleanly as DEPTH_LIMIT or SYNTAX and never crash', () => {
  const nested = `const CONFIG = ${'['.repeat(500)}${']'.repeat(500)};`;
  const { errors, config } = parseConfigSource(nested);
  assert.equal(config, null);
  assert.ok(['DEPTH_LIMIT', 'SYNTAX', 'NOT_A_CONFIG'].includes(errors[0].code), errors[0].code);
  const objects = `const CONFIG = ${'{ A: '.repeat(500)}1${' }'.repeat(500)};`;
  const second = parseConfigSource(objects);
  assert.equal(second.config, null);
  assert.ok(['DEPTH_LIMIT', 'SYNTAX'].includes(second.errors[0].code), second.errors[0].code);
});

test('100000 levels of nesting exhaust the parser stack and still come back as an error entry', () => {
  const { errors, config } = parseConfigSource(`const CONFIG = { A: ${'['.repeat(100000)}${']'.repeat(100000)} };`);
  assert.equal(config, null);
  assert.equal(errors[0].code, 'SYNTAX');
});

test('a very wide file stops at the node cap with SIZE_LIMIT', () => {
  const items = Array.from({ length: 210000 }, () => '1').join(',');
  const { errors, config } = parseConfigSource(`const CONFIG = { A: [${items}] };`);
  assert.equal(config, null);
  assert.ok(errors.some((e) => e.code === 'SIZE_LIMIT'), JSON.stringify(errors.slice(0, 2)));
});

test('the number of reported errors is capped', () => {
  const entries = Array.from({ length: 400 }, (_, i) => `K${i}: f()`).join(',');
  const { errors } = parseConfigSource(`const CONFIG = { ${entries} };`);
  assert.ok(errors.length <= 100, `${errors.length} errors`);
});

test('locations map config paths to lines', () => {
  const { locations } = parseConfigSource('const CONFIG = {\n  A: {\n    B: [\n      1,\n      2,\n    ],\n  },\n};');
  assert.equal(locations.get('A'), 2);
  assert.equal(locations.get('A.B'), 3);
  assert.equal(locations.get('A.B[1]'), 5);
});

// --- Upload limits through the route -------------------------------------------------------------

let app;
const fx = {};
const editor = { sub: uniq('parse-editor') };
editor.email = `${editor.sub}@example.com`;

before(async () => {
  requireDbEnv();
  await initTestAuth();
  Object.assign(editor, await createUser({ sub: editor.sub, email: editor.email, name: 'Parse Editor' }));
  fx.org = await createOrg({ name: 'Parse Org', slug: uniq('parse-org') });
  await addMember(fx.org.id, editor.id, 'editor');
  app = await build();
  await app.ready();
});

after(async () => {
  if (app) await app.close();
  await cleanup({ orgIds: [fx.org?.id].filter(Boolean), userIds: [editor.id].filter(Boolean) });
  await closePools();
});

async function preview(body) {
  const token = await signToken({ sub: editor.sub, email: editor.email });
  return app.inject({
    method: 'POST',
    url: '/api/v1/imports/lite/preview',
    headers: { ...bearer(token), 'x-org-id': fx.org.id },
    payload: body,
  });
}

test('a preview body over the route limit answers 413', async () => {
  const res = await preview({ filename: 'config.js', source: `const CONFIG = { A: "${'x'.repeat(700 * 1024)}" };` });
  assert.equal(res.statusCode, 413);
});

test('a source over 512 KiB but under the route limit answers 413 with the size message', async () => {
  const res = await preview({ filename: 'config.js', source: `const CONFIG = { A: "${'x'.repeat(530 * 1024)}" };` });
  assert.equal(res.statusCode, 413);
  assert.equal(res.json().code, 'FILE_TOO_LARGE');
  assert.match(res.json().message, /larger than 512 KiB/);
});

test('a source just under 512 KiB is read (200)', async () => {
  const res = await preview({ filename: 'config.js', source: `const CONFIG = { A: "${'x'.repeat(500 * 1024)}" };` });
  assert.equal(res.statusCode, 200);
});

test('a non-.js filename is a WRONG_TYPE report error and the file is not read', async () => {
  const res = await preview({ filename: 'config.json', source: 'const CONFIG = {};' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().report.errors[0].code, 'WRONG_TYPE');
  assert.equal(res.json().report.errors[0].message, 'Choose a .js file.');
  assert.equal(res.json().preview, null);
});

test('hostile source through the route is a report error and the server keeps answering', async () => {
  const res = await preview({ filename: 'config.js', source: 'process.exit(1);\nconst CONFIG = {};' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().report.errors[0].code, 'NOT_PLAIN');
  assert.equal(res.json().report.errors[0].line, 1);
  assert.equal(res.json().preview, null);
  const again = await preview({ filename: 'config.js', source: 'const CONFIG = {};' });
  assert.equal(again.statusCode, 200);
});

test('a missing source answers 400', async () => {
  const res = await preview({ filename: 'config.js' });
  assert.equal(res.statusCode, 400);
});
