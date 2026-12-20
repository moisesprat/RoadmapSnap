#!/usr/bin/env node
/**
 * roadmap:update — refresh docs/roadmap-onepager.html from live project data.
 *
 * Reads (no network, no dependencies):
 *   - docs/roadmap/phases.json        hand-edited content (risks, includes, estimates)
 *   - .planning/ROADMAP.md            phase checkboxes, plan counts and plan list
 *   - .planning/STATE.md              current phase and workflow status
 *   - .planning/REQUIREMENTS.md       per-requirement verification status
 *   - git log                         actual start/end of each phase (scope "(NN-...)")
 *   - Claude Code transcripts         real token usage per week and per phase
 *
 * Writes the merged data as JSON into the <script id="roadmap-data"> block of the HTML,
 * so the page stays a single file that works from file://.
 *
 * Usage: node scripts/roadmap-update.mjs [--check] [--no-tokens]
 *          [--transcripts <dir>]... [--html <path>] [--quiet]
 *   --check        print the summary, write nothing
 *   --no-tokens    skip transcript scanning (page falls back to estimates)
 *   --transcripts  extra transcript directory (default: ~/.claude/projects/<this repo>)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DAY = 864e5;

function parseArgs(argv) {
  const a = { check: false, tokens: true, transcripts: [], html: path.join(ROOT, 'docs/roadmap-onepager.html'), quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--check') a.check = true;
    else if (k === '--no-tokens') a.tokens = false;
    else if (k === '--quiet') a.quiet = true;
    else if (k === '--transcripts') a.transcripts.push(path.resolve(argv[++i] ?? ''));
    else if (k === '--html') a.html = path.resolve(argv[++i] ?? '');
    else throw new Error(`roadmap:update: unknown argument ${k}`);
  }
  return a;
}

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(ROOT, p));

// ---------- .planning parsers ----------

function parseRoadmap(text) {
  const phases = {};
  for (const m of text.matchAll(/^- \[( |x)\] \*\*Phase (\d+): (.+?)\*\* - (.*)$/gm)) {
    phases[+m[2]] = { number: +m[2], title: m[3], checked: m[1] === 'x', plans: [], plansDone: 0, plansTotal: null, tableStatus: null };
  }
  for (const line of text.split('\n')) {
    const m = line.match(/^\|\s*(\d+)\.\s[^|]*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/);
    if (!m || !phases[+m[1]]) continue;
    const p = phases[+m[1]];
    p.tableStatus = m[3];
    const frac = m[2].match(/^(\d+)\/(\d+)$/);
    if (frac) { p.plansDone = +frac[1]; p.plansTotal = +frac[2]; }
  }
  // per-phase plan lists, from the "### Phase N:" sections
  const sections = text.split(/^### Phase (\d+):/m);
  for (let i = 1; i < sections.length; i += 2) {
    const p = phases[+sections[i]];
    if (!p) continue;
    for (const m of sections[i + 1].matchAll(/^- \[( |x)\] (\d+-\d+)-PLAN\.md — (.*)$/gm)) {
      p.plans.push({ id: m[2], done: m[1] === 'x', text: m[3].trim() });
    }
  }
  for (const p of Object.values(phases)) {
    if (p.plans.length) {
      p.plansDone = p.plans.filter((x) => x.done).length;
      p.plansTotal = Math.max(p.plansTotal ?? 0, p.plans.length);
    }
  }
  return phases;
}

function parseState(text) {
  const fm = text.match(/^---\n([\s\S]*?)\n---/);
  const out = {};
  if (fm) for (const l of fm[1].split('\n')) {
    const m = l.match(/^([a-z_]+):\s*"?(.*?)"?\s*$/);
    if (m) out[m[1]] = m[2];
  }
  return { currentPhase: out.current_phase ? parseInt(out.current_phase, 10) : null, status: out.status || null, lastUpdated: out.last_updated || null, stoppedAt: out.stopped_at || null };
}

function classifyReq(status) {
  const s = status.toLowerCase();
  if (/^(complete|verified|done)/.test(s)) return 'verified';
  if (/pending re-?verification|gap fixed/.test(s)) return 'reverify';
  if (/gap/.test(s)) return 'gaps';
  return 'pending';
}

function parseRequirements(text) {
  const rows = [];
  for (const m of text.matchAll(/^\|\s*([A-Z]+-\d+)\s*\|\s*Phase (\d+)\s*\|\s*([^|]+?)\s*\|/gm)) {
    rows.push({ id: m[1], phase: +m[2], status: m[3], kind: classifyReq(m[3]) });
  }
  const byPhase = {};
  for (const r of rows) {
    const b = (byPhase[r.phase] ??= { total: 0, verified: 0, reverify: 0, gaps: 0, pending: 0 });
    b.total++; b[r.kind]++;
  }
  const sum = (k) => rows.filter((r) => r.kind === k).length;
  return { total: rows.length, verified: sum('verified'), reverify: sum('reverify'), gaps: sum('gaps'), byPhase };
}

// ---------- git: actual phase windows ----------

function gitPhaseWindows() {
  let out = '';
  try {
    out = execFileSync('git', ['log', '--all', '--format=%aI%x09%s'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch { return { windows: {}, firstPlanning: null }; }
  const windows = {};
  for (const line of out.split('\n')) {
    const [iso, subject] = line.split('\t');
    if (!subject) continue;
    const m = subject.match(/^\w+\((?:phase-)?(\d{1,2})(?:-\d+)?[^)]*\)/);
    if (!m) continue;
    const n = +m[1], t = new Date(iso).getTime();
    const w = (windows[n] ??= { first: t, last: t, commits: 0 });
    w.first = Math.min(w.first, t); w.last = Math.max(w.last, t); w.commits++;
  }
  let firstPlanning = null;
  try {
    const l = execFileSync('git', ['log', '--diff-filter=A', '--format=%aI', '--', '.planning/ROADMAP.md'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    if (l.length) firstPlanning = new Date(l[l.length - 1]).getTime();
  } catch { /* ignore */ }
  return { windows, firstPlanning };
}

// ---------- Claude Code transcripts: token usage ----------

function findJsonl(dir, acc = []) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) findJsonl(p, acc);
    else if (e.name.endsWith('.jsonl')) acc.push(p);
  }
  return acc;
}

function defaultTranscriptDir() {
  const slug = ROOT.replace(/[^a-zA-Z0-9]/g, '-');
  return path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects', slug);
}

/** Unique assistant messages with usage. Transcripts repeat a message while it streams, so dedupe by message id. */
function collectUsage(dirs) {
  const byId = new Map();
  let files = 0, records = 0;
  for (const d of dirs) {
    for (const f of findJsonl(d)) {
      files++;
      let text;
      try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
      for (const line of text.split('\n')) {
        if (!line.includes('"usage"')) continue;
        let o;
        try { o = JSON.parse(line); } catch { continue; }
        const m = o.message;
        if (o.type !== 'assistant' || !m || !m.usage || !o.timestamp) continue;
        const u = m.usage;
        const rec = {
          t: new Date(o.timestamp).getTime(),
          input: u.input_tokens || 0,
          create: u.cache_creation_input_tokens || 0,
          read: u.cache_read_input_tokens || 0,
          out: u.output_tokens || 0,
        };
        if (!Number.isFinite(rec.t)) continue;
        records++;
        const key = m.id || `${o.requestId || ''}:${o.uuid}`;
        const prev = byId.get(key);
        if (!prev || rec.out + rec.input + rec.create + rec.read >= prev.out + prev.input + prev.create + prev.read) byId.set(key, rec);
      }
    }
  }
  return { msgs: [...byId.values()], files, records };
}

const emptyBucket = () => ({ all: 0, fresh: 0, out: 0, cache: 0, msgs: 0 });
function add(b, r) {
  b.all += r.input + r.create + r.read + r.out;
  b.fresh += r.input + r.create + r.out;
  b.out += r.out;
  b.cache += r.read;
  b.msgs++;
}

function mondayOf(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Attribute each message to a phase by time. Phase N owns (end of the previous phase's commits, last commit of N];
 * messages before the first phase commit are "init" (project setup and research); messages after the last
 * phase commit are "after" (work since the last commit, for example this roadmap itself).
 */
function bucketUsage(msgs, windows, origin) {
  const nums = Object.keys(windows).map(Number).sort((a, b) => a - b);
  const ends = [];
  let cum = -Infinity;
  for (const n of nums) { cum = Math.max(cum, windows[n].last); ends.push([n, cum]); }
  const firstCommit = nums.length ? Math.min(...nums.map((n) => windows[n].first)) : Infinity;
  const phases = {}, weeksMap = new Map();
  const init = emptyBucket(), after = emptyBucket(), total = emptyBucket();
  for (const r of msgs) {
    add(total, r);
    let b;
    if (r.t < firstCommit) b = init;
    else {
      const hit = ends.find(([, end]) => r.t <= end);
      b = hit ? (phases[hit[0]] ??= emptyBucket()) : after;
    }
    add(b, r);
    const wi = Math.floor((r.t - origin.getTime()) / (7 * DAY));
    add(weeksMap.get(wi) ?? weeksMap.set(wi, emptyBucket()).get(wi), r);
  }
  const weeks = [...weeksMap.entries()].filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0]).map(([i, b]) => ({ week: i, start: ymd(new Date(origin.getTime() + i * 7 * DAY)), ...b }));
  return { phases, init, after, total, weeks };
}

// ---------- main ----------

function main() {
  const args = parseArgs(process.argv.slice(2));
  const content = JSON.parse(read('docs/roadmap/phases.json'));
  const roadmap = exists('.planning/ROADMAP.md') ? parseRoadmap(read('.planning/ROADMAP.md')) : {};
  const state = exists('.planning/STATE.md') ? parseState(read('.planning/STATE.md')) : {};
  const reqs = exists('.planning/REQUIREMENTS.md') ? parseRequirements(read('.planning/REQUIREMENTS.md')) : { total: 0, verified: 0, reverify: 0, gaps: 0, byPhase: {} };
  const { windows, firstPlanning } = gitPhaseWindows();

  const now = new Date();
  const earliest = Math.min(firstPlanning ?? Infinity, ...Object.values(windows).map((w) => w.first), now.getTime());
  const origin = mondayOf(earliest);

  let tokens = { available: false };
  if (args.tokens) {
    const dirs = args.transcripts.length ? args.transcripts : [defaultTranscriptDir()];
    const found = dirs.filter((d) => fs.existsSync(d));
    if (found.length) {
      const { msgs, files, records } = collectUsage(found);
      const b = bucketUsage(msgs, windows, origin);
      tokens = { available: true, files, records, uniqueMessages: msgs.length, ...b };
    }
  }

  const items = content.items.map((it) => {
    const out = { ...it, status: 'proposed' };
    if (it.phase == null) return out;
    const rp = roadmap[it.phase];
    const win = windows[it.phase];
    if (!rp) { out.status = 'planned'; return out; }
    const verified = rp.checked || /^complete/i.test(rp.tableStatus || '');
    const started = rp.plansDone > 0 || /progress/i.test(rp.tableStatus || '') || state.currentPhase === it.phase || !!win;
    out.status = verified ? 'done' : started ? 'active' : 'planned';
    out.stage = state.currentPhase === it.phase ? state.status : null;
    out.plans = rp.plans;
    out.plansDone = rp.plansDone;
    out.plansTotal = rp.plansTotal;
    out.roadmapTitle = rp.title;
    out.reqSummary = reqs.byPhase[it.phase] || null;
    if (win) { out.actualStart = new Date(win.first).toISOString(); out.actualEnd = new Date(win.last).toISOString(); out.commits = win.commits; }
    if (tokens.available) out.measured = tokens.phases[it.phase] || emptyBucket();
    return out;
  });

  const data = {
    generatedAt: now.toISOString(),
    asOf: ymd(now),
    origin: ymd(origin),
    config: content.config,
    lanes: content.lanes,
    baseline: content.baseline,
    milestones: content.milestones,
    risks: content.risks,
    state,
    reqs: { total: reqs.total, verified: reqs.verified, reverify: reqs.reverify, gaps: reqs.gaps },
    items,
    tokens,
  };

  // summary
  const M = (n) => (n / 1e6).toFixed(1) + 'M';
  if (!args.quiet) {
    console.log('roadmap:update');
    console.log(`  planning: ${items.filter((i) => i.phase != null && i.status === 'done').length}/${Object.keys(roadmap).length} phases done, current phase ${state.currentPhase ?? '?'} (${state.status ?? '?'})`);
    for (const i of items.filter((x) => x.phase != null)) {
      const m = i.measured ? `  ${M(i.measured.all)} all / ${M(i.measured.fresh)} fresh+out` : '';
      console.log(`  ${i.id}  ${i.status.padEnd(8)} plans ${i.plansDone ?? 0}/${i.plansTotal ?? '?'}  reqs ${i.reqSummary ? `${i.reqSummary.verified}/${i.reqSummary.total} verified` : '-'}${m}`);
    }
    console.log(`  requirements: ${reqs.verified} verified, ${reqs.reverify} awaiting re-verification, ${reqs.gaps} with gaps, of ${reqs.total}`);
    if (tokens.available) {
      console.log(`  tokens: ${tokens.files} transcript files, ${tokens.records} usage records -> ${tokens.uniqueMessages} unique messages`);
      console.log(`    total ${M(tokens.total.all)} processed (${M(tokens.total.cache)} cache reads, ${M(tokens.total.fresh)} fresh + output)`);
      console.log(`    init/research ${M(tokens.init.all)}, since last phase commit ${M(tokens.after.all)}`);
      for (const w of tokens.weeks) console.log(`    week of ${w.start}: ${M(w.all)} processed, ${M(w.fresh)} fresh + output`);
    } else {
      console.log('  tokens: no transcripts found (page uses estimates). Pass --transcripts <dir>.');
    }
  }
  if (args.check) return;

  const html = fs.readFileSync(args.html, 'utf8');
  const re = /(<script id="roadmap-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  if (!re.test(html)) throw new Error(`roadmap:update: no <script id="roadmap-data"> block in ${args.html}`);
  const json = JSON.stringify(data, null, 1).replace(/</g, '\\u003c');
  fs.writeFileSync(args.html, html.replace(re, (_, a, b) => `${a}\n${json}\n${b}`));
  if (!args.quiet) console.log(`  wrote ${path.relative(ROOT, args.html)}`);
}

try { main(); } catch (e) { console.error(e.message); process.exit(1); }
