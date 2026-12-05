/**
 * IMP-01, T-03-21: hostile config.js uploads are read as data and never run. Every source below would do something
 * observable if it were executed; the cases assert that each one is refused with an error and that nothing happened:
 * no sentinel file, no global set, the process still alive.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseConfigSource } from '../src/services/liteImport/evaluate.js';

const sentinel = join(tmpdir(), `roadmapsnap-import-pwned-${process.pid}-${Date.now()}`);
const quoted = JSON.stringify(sentinel);

const HOSTILE = {
  'process.exit(1)': 'process.exit(1);\nconst CONFIG = {};',
  'require fs writeFileSync': `require('fs').writeFileSync(${quoted}, 'x');\nconst CONFIG = {};`,
  'an IIFE that writes the sentinel': `(function () { require('fs').writeFileSync(${quoted}, 'x'); })();\nconst CONFIG = {};`,
  'an arrow IIFE': `(() => { globalThis.__pwned = 1; })();\nconst CONFIG = {};`,
  'globalThis.__pwned = 1': 'globalThis.__pwned = 1;\nconst CONFIG = {};',
  'a dynamic import': `import('node:fs').then((fs) => fs.writeFileSync(${quoted}, 'x'));\nconst CONFIG = {};`,
  'new Function(...)()': `new Function("require('fs').writeFileSync(${quoted}, 'x')")();\nconst CONFIG = {};`,
  'eval(...)': `eval("globalThis.__pwned = 1");\nconst CONFIG = {};`,
  'eval as a value': 'const CONFIG = { A: eval("globalThis.__pwned = 1") };',
  'a getter property': 'const CONFIG = { get A() { globalThis.__pwned = 1; return 1; } };',
  'a setter property': 'const CONFIG = { set A(v) { globalThis.__pwned = 1; } };',
  'a method property': 'const CONFIG = { A() { globalThis.__pwned = 1; } };',
  'a computed key': 'const CONFIG = { [globalThis.__pwned = 1]: 1 };',
  'a spread': 'const CONFIG = { ...{ A: 1 } };',
  'a list spread': 'const CONFIG = { A: [...[1, 2]] };',
  'a template literal with an expression': 'const CONFIG = { A: `${globalThis.__pwned = 1}` };',
  'a tagged template': 'const CONFIG = { A: String.raw`x` };',
  'a __proto__ key': 'const CONFIG = { __proto__: { polluted: true } };',
  'a quoted __proto__ key': 'const CONFIG = { "__proto__": { polluted: true } };',
  'a constructor key': 'const CONFIG = { constructor: { prototype: { polluted: true } } };',
  'a regex literal': 'const CONFIG = { A: /x/g };',
  'a BigInt literal': 'const CONFIG = { A: 10n };',
  'a module.exports footer': 'const CONFIG = {};\nmodule.exports = CONFIG;',
  'a trailing CONFIG.DELIVERABLES.push': 'const CONFIG = { DELIVERABLES: [] };\nCONFIG.DELIVERABLES.push({ name: "x" });',
  'a function declaration': 'function evil() { globalThis.__pwned = 1; }\nconst CONFIG = {};',
  'a class expression value': 'const CONFIG = { A: class { static x = (globalThis.__pwned = 1); } };',
  'an identifier reference': 'const CONFIG = { A: process.env };',
  'a call expression': 'const CONFIG = { A: Date.now() };',
  'a member expression': 'const CONFIG = { A: globalThis.__pwned };',
  'a binary expression': 'const CONFIG = { A: 1 + 2 };',
  'a conditional expression': 'const CONFIG = { A: true ? 1 : 2 };',
  'a second CONFIG declaration': 'const CONFIG = {};\nconst CONFIG2 = {};',
};

after(() => {
  rmSync(sentinel, { force: true });
  delete globalThis.__pwned;
});

for (const [label, source] of Object.entries(HOSTILE)) {
  test(`${label} is refused with an error and runs nothing`, () => {
    const result = parseConfigSource(source);
    assert.ok(result.errors.length >= 1, `expected at least one error for: ${label}`);
    assert.equal(result.config, null, 'a refused file yields no config');
    assert.equal(existsSync(sentinel), false, 'the sentinel file must not exist');
    assert.equal(globalThis.__pwned, undefined, 'globalThis.__pwned must stay undefined');
    assert.equal(Object.prototype.polluted, undefined, 'Object.prototype must stay clean');
  });
}

test('after every hostile source the sentinel is absent, the global is unset and the process is alive', () => {
  for (const source of Object.values(HOSTILE)) parseConfigSource(source);
  assert.equal(existsSync(sentinel), false);
  assert.equal(globalThis.__pwned, undefined);
  assert.equal(typeof process.pid, 'number');
});
