// IMP-01, T-03-21: the API reads an uploaded config.js as data. This guard keeps every code-execution primitive out of
// packages/api/src: eval, new Function, the vm module and any dynamic import whose argument is not a string literal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const apiSrc = path.join(repoRoot, 'packages', 'api', 'src');

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

// Same stripper as packages/core/tests/purity.test.js.
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

const FORBIDDEN = [
  { label: 'eval(', re: /\beval\s*\(/ },
  { label: 'new Function', re: /\bnew\s+Function\b/ },
  { label: 'Function(', re: /\bFunction\s*\(/ },
  { label: 'a vm import', re: /\bfrom\s*['"](?:node:)?vm['"]/ },
  { label: 'a vm dynamic import', re: /\bimport\s*\(\s*['"](?:node:)?vm['"]\s*\)/ },
  { label: 'require(vm)', re: /\brequire\s*\(\s*['"](?:node:)?vm['"]\s*\)/ },
  // import( followed by anything but a quote: a computed specifier can load any module.
  { label: 'a dynamic import with a non-literal argument', re: /\bimport\s*\(\s*(?!['"])/ },
];

export function findViolations(files) {
  const found = [];
  for (const file of files) {
    const code = stripComments(fs.readFileSync(file, 'utf8'));
    for (const { label, re } of FORBIDDEN) {
      if (re.test(code)) found.push(`${path.relative(repoRoot, file)} contains ${label}`);
    }
  }
  return found;
}

test('no-exec guard: there are API source files to scan', () => {
  assert.ok(walk(apiSrc).length > 8);
});

test('no-exec guard: packages/api/src has no eval, new Function, vm or computed dynamic import', () => {
  assert.deepEqual(findViolations(walk(apiSrc)), []);
});

test('no-exec guard: the detector flags each forbidden construct and allows literal dynamic imports', () => {
  const tmp = fs.mkdtempSync(path.join(repoRoot, 'node_modules', '.no-exec-guard-'));
  try {
    const cases = {
      'eval.js': ['eval("1")', true],
      'fn.js': ['const f = new Function("return 1");', true],
      'vm.js': ["import vm from 'node:vm';", true],
      'vm2.js': ["const vm = await import('vm');", true],
      'computed.js': ['const m = await import(name);', true],
      'literal.js': ["const m = (await import('../routes/auth.js')).default;", false],
      'comment.js': ['// eval("x") is never used\n/* new Function */ export const a = 1;', false],
    };
    for (const [name, [code, bad]] of Object.entries(cases)) {
      const file = path.join(tmp, name);
      fs.writeFileSync(file, code);
      assert.equal(findViolations([file]).length > 0, bad, `${name}: ${code}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
