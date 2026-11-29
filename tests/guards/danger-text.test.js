// Guard for --color-danger-text (03-UI-SPEC Color, planner note 3): danger-colored text and icons in the SaaS chrome
// must read at WCAG AA (4.5:1) on both surfaces of every one of the eight themes. --color-danger is a fill color
// (white on it is 4.83), so on the dark theme it fails as text (about 3.3:1); --color-danger-text is what text uses.
// The test reads the real stylesheets, applies them in the order the app imports them (tokens.css, then lite.css),
// resolves var() references and measures, so a future theme edit that regresses contrast fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { THEMES } from '../../packages/core/src/themes.js';
import { colors, darkColors, colorVarNames } from '../../packages/tokens/tokens.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file) => fs.readFileSync(path.join(repoRoot, 'packages', 'tokens', file), 'utf8');

const MIN_CONTRAST = 4.5;

/**
 * The top-level rules of a stylesheet whose selector is exactly `:root` or `[data-theme="<name>"]`, in file order, as
 * { selector, props } with props a plain object of custom property to raw value. Descendant selectors and every other
 * rule are ignored: only these blocks define a theme's token values.
 */
function themeBlocks(css) {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import[^;]*;/g, '');
  const blocks = [];
  for (const [, selector, body] of stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const name = selector.trim();
    if (name !== ':root' && !/^\[data-theme="[a-z-]+"\]$/.test(name)) continue;
    const props = {};
    for (const [, prop, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) props[prop] = value.trim();
    blocks.push({ selector: name, props });
  }
  return blocks;
}

const BLOCKS = [...themeBlocks(read('tokens.css')), ...themeBlocks(read('lite.css'))];

/**
 * The custom properties an element with data-theme=<theme> on <html> computes: every :root block and every block of
 * that theme, in file order, later declarations winning (equal specificity), then var() references resolved.
 */
function computedTokens(theme) {
  const own = `[data-theme="${theme}"]`;
  const raw = {};
  for (const block of BLOCKS) {
    if (block.selector === ':root' || block.selector === own) Object.assign(raw, block.props);
  }
  const resolve = (value, trail = []) =>
    value.replace(/var\((--[\w-]+)\)/g, (_, name) => {
      assert.ok(!trail.includes(name), `circular var(${name}) in theme ${theme}`);
      assert.ok(Object.hasOwn(raw, name), `${name} is not defined for theme ${theme}`);
      return resolve(raw[name], [...trail, name]);
    });
  return Object.fromEntries(Object.entries(raw).map(([name, value]) => [name, resolve(value, [name])]));
}

function channels(hex) {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
  assert.ok(match, `expected a hex color, got "${hex}"`);
  const full = match[1].length === 3 ? [...match[1]].map((c) => c + c).join('') : match[1];
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
}

/** WCAG 2.x relative luminance. */
function luminance(hex) {
  const [r, g, b] = channels(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground, background) {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

test('the guard covers the eight core themes', () => {
  assert.equal(THEMES.length, 8);
});

for (const theme of THEMES) {
  test(`--color-danger-text reads at ${MIN_CONTRAST}:1 on both surfaces of the ${theme} theme`, () => {
    const tokens = computedTokens(theme);
    const text = tokens['--color-danger-text'];
    assert.ok(text, `--color-danger-text is not defined for the ${theme} theme`);
    for (const surface of ['--color-bg-white', '--color-bg-secondary']) {
      assert.ok(tokens[surface], `${surface} is not defined for the ${theme} theme`);
      const ratio = contrast(text, tokens[surface]);
      assert.ok(
        ratio >= MIN_CONTRAST,
        `${theme}: --color-danger-text ${text} on ${surface} ${tokens[surface]} is ${ratio.toFixed(2)}:1, below ${MIN_CONTRAST}:1`,
      );
    }
  });
}

test('dark overrides --color-danger-text because its --color-danger fill fails as text', () => {
  const tokens = computedTokens('dark');
  assert.notEqual(tokens['--color-danger-text'], tokens['--color-danger'], 'dark must not reuse its danger fill as text');
  assert.ok(contrast(tokens['--color-danger'], tokens['--color-bg-white']) < MIN_CONTRAST, 'the dark fill color is expected to fail as text');
});

test('tokens.js exposes dangerText so Tailwind generates text-danger-text', () => {
  assert.ok(Object.hasOwn(colors, 'dangerText'), 'colors.dangerText is missing');
  assert.ok(Object.hasOwn(darkColors, 'dangerText'), 'darkColors.dangerText is missing');
  assert.ok(colorVarNames.includes('color-danger-text'), 'colorVarNames must list color-danger-text');
  assert.equal(darkColors.dangerText, computedTokens('dark')['--color-danger-text'], 'tokens.js dark value must match tokens.css');
  assert.equal(colors.dangerText, computedTokens('light')['--color-danger-text'], 'tokens.js light value must match tokens.css');
});
