#!/usr/bin/env node
// One loop round in one call: [reject the previous round] -> [apply this round's edits] -> write the
// round's diff -> run the Eyes test(s) -> read every session over REST -> print a compact digest ->
// save the undo snapshot for the next round. Run it from the repo root, WITHOUT sourcing the env file
// (the shell's APPLITOOLS_API_KEY is the read key; the env file's is the run key).
//
//   node round.mjs --records logs/reconcile --ts <ts> --run <suffix> --scope "v1/shared.css,v1/*.html" \
//        --cmd '<test command, {run} = <ts>-<suffix>>' [options]
//
//   --run r0|r<N>|ref<N>|ctl<N>|ovr<N>  r0 = before-run (no edit); r<N> = round N (needs an edit, made with
//                        --apply or with the Edit tool after the previous call; its undo copy already exists)
//   --apply <edits.json> [{"file","old","new"[,"all":true]}...]: exact replacements, each `old` found exactly
//                        once (or every time with "all"). All are checked first; one failure applies nothing.
//   --reject <K>         first undo round K (hash-checked: prints MISMATCH and stops if a file changed since
//                        round K), mark it rejected in the log, then go on with this round
//   --verdict "<text>"   verdict of the previous round (accepted ... / rejected ...), stored in the log
//   --note "<text>"      this round's tier and causes, stored in the log
//   --also <suffix>=<cmd> another run started in parallel (a reference run); repeatable
//   --frames "Quote=10:2,Sign in=10:153"  Figma frame per page (matched in the session name): with
//                        --figma-key, writes a text-pair size table per page (Figma TEXT box vs DOM text box)
//   --figma-key <key>    Figma file key (token from the env file or the shell; never printed)
//   --reference <name>   reference overlay whose reference.mjs reads the frames [figma]
//   --crops <n>          composite DIFF|BASELINE|CHECKPOINT crops of the first n areas per page [8]; 0 = none
//   --final              also record this run as the final batch and write final-copy/ + final-hashes.txt
//   --since <ISO time>   look for the batch from this time (default: 15 min before the run started)
//   --no-run             bookkeeping only (reject / apply / diff / snapshot), no Eyes run
//   --env .env  --eyes https://eyes.applitools.com  --allow-host <host>
//
// Writes (records = <records>/<ts>): <ts>-<suffix>.log (test output), <ts>.json (round log: edits from the
// diff, per-page status/areas/diffCount/size, verdicts), <ts>/r<N>.diff + r<N>.after-hashes, batches.json,
// images.json, digest-<suffix>.json (every area with its DOM elements), dom-<suffix>-<page>.tsv,
// figma-<page>.tsv, sizes-auto-<page>.md, crops-<suffix>-<page>[-k].png, <ts>-undo/r<N+1>/ (next round's undo).
// Exit 0 when the runs were read (whatever the Eyes status), 1 on a refused edit/undo, 2 on bad usage.
// Never commits, never restores from git, never resolves or accepts anything in Eyes.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { eyesHost, loadEnv, eyesClient, setCallLog } from './lib.mjs';

// ---------- args ----------
const A = { also: [] };
{ const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    if (!v[i].startsWith('--')) continue;
    const k = v[i].slice(2); const val = v[i + 1] === undefined || v[i + 1].startsWith('--') ? true : v[++i];
    if (k === 'also') A.also.push(val); else A[k] = val;
  } }
const die = (m, c = 2) => { console.log(m); process.exit(c); };
for (const k of ['records', 'ts', 'run', 'scope']) if (!A[k] || A[k] === true) die(`missing --${k} (see header)`);
if (!A['no-run'] && !A.cmd) die('missing --cmd (or --no-run)');
const R = A.records, TS = A.ts, RUN = A.run, DIR = `${R}/${TS}`;
setCallLog(`${DIR}/calls.jsonl`, `round ${RUN}`);
const N = /^r(\d+)$/.test(RUN) ? Number(RUN.slice(1)) : null;
// person-facing run names; the suffix stays in parentheses so the records stay traceable
const label = (suf, noEdit) => { const m = /^(r|ref)(\d+)$/.exec(suf) || [];
  const name = suf === 'r0' ? 'Before (measure only)' : m[1] === 'ref' ? `Reference check ${m[2] === '1' ? 'before' : 'after'}`
    : m[1] === 'r' ? (noEdit ? (A.final ? 'Confirm (no edits)' : 'Re-run (no edits)') : `Fix ${m[2]}`) : suf;
  return name === suf ? suf : `${name} (${suf})`; };
const eyes = eyesHost(A.eyes, A['allow-host']);
if (!eyes) die(`refusing --eyes ${A.eyes}: need https and a *.applitools.com host (or --allow-host)`);
const envFile = loadEnv(A.env || '.env');
const api = eyesClient(eyes, envFile);
const FIGMA_TOKEN = envFile.FIGMA_ACCESS_TOKEN || process.env.FIGMA_ACCESS_TOKEN || '';
const REF_NAME = A.reference && A.reference !== true ? A.reference : 'figma';
if (!/^[a-z0-9-]+$/.test(REF_NAME)) die(`refusing --reference ${REF_NAME}: a folder name under references/`);
const REF = await import(new URL(`../references/${REF_NAME}/reference.mjs`, import.meta.url));

// ---------- files ----------
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
const hash = f => git('hash-object', f).trim();
const cp = (s, d) => { fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(s, d); };
const scope = () => [...new Set(A.scope.split(',').flatMap(s => git('ls-files', '-co', '--exclude-standard', '--', ...s.trim().split(/\s+/)).split('\n').filter(Boolean)))];
const undoDir = n => `${R}/${TS}-undo/r${n}`;
const snapshot = n => { for (const f of scope()) cp(f, `${undoDir(n)}/${f}`); };
const logPath = `${R}/${TS}.json`;
const LOG = fs.existsSync(logPath) ? JSON.parse(fs.readFileSync(logPath, 'utf8')) : { ts: TS, runs: [] };
const saveLog = () => fs.writeFileSync(logPath, JSON.stringify(LOG, null, 1));
const jsonFile = (p, d) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : d);
fs.mkdirSync(DIR, { recursive: true });
const out = [];
const say = s => out.push(s);

// diff -U0 of an undo folder against the tree; returns { text, files, edits }
function roundDiff(n) {
  const root = undoDir(n); const files = []; let text = '';
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => (e.isDirectory() ? walk(`${d}/${e.name}`) : files.push(`${d}/${e.name}`.slice(root.length + 1))));
  if (fs.existsSync(root)) walk(root);
  const changed = []; const edits = [];
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    const d = spawnSync('diff', ['-U0', `--label=a/${f}`, `--label=b/${f}`, `${root}/${f}`, f], { encoding: 'utf8' }).stdout;
    if (!d) continue;
    changed.push(f); text += d;
    let cur = null;
    for (const l of d.split('\n')) {
      const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (h) { cur = { file: f, line: Number(h[1]), old: [], new: [] }; edits.push(cur); continue; }
      if (!cur || l.startsWith('---') || l.startsWith('+++')) continue;
      if (l.startsWith('-')) cur.old.push(l.slice(1).trim()); else if (l.startsWith('+')) cur.new.push(l.slice(1).trim());
    }
  }
  return { text, files: changed, edits: edits.map(e => ({ at: `${e.file}:${e.line}`, old: e.old.join(' / '), new: e.new.join(' / ') })) };
}
const lastR = () => [...LOG.runs].reverse().find(r => /^r\d+$/.test(r.run));

// ---------- 1. verdict / reject / apply / diff ----------
if (A.verdict && A.verdict !== true) { const p = lastR(); if (p) p.verdict = A.verdict; }
if (A.reject) {
  const k = String(A.reject);
  const ah = `${DIR}/r${k}.after-hashes`;
  if (!fs.existsSync(ah)) die(`no ${ah}: round ${k} has no recorded edit`, 1);
  const after = fs.readFileSync(ah, 'utf8').split('\n').filter(Boolean).map(l => l.split(/ (.+)/).slice(0, 2));
  const bad = after.filter(([h, f]) => !fs.existsSync(f) || hash(f) !== h).map(([, f]) => f);
  if (bad.length) die(`MISMATCH (changed since round ${k}; a later round or the person edited it; nothing restored): ${bad.join(', ')}`, 1);
  for (const [, f] of after) cp(`${undoDir(k)}/${f}`, f);
  const d = `${DIR}/r${k}.diff`; if (fs.existsSync(d) && !fs.readFileSync(d, 'utf8').startsWith('# rejected')) fs.writeFileSync(d, '# rejected\n' + fs.readFileSync(d, 'utf8'));
  const e = LOG.runs.find(r => r.run === `r${k}`); if (e) e.verdict = `rejected${A.verdict && A.verdict !== true ? ': ' + A.verdict.replace(/^rejected:?\s*/i, '') : ''}`;
  say(`undid ${label(`r${k}`)}: restored ${after.map(([, f]) => f).join(', ')}. A rejected round (also one the request said to undo up front) is not a stop reason: go on with the next cause (accept.md step 8)`);
  if (N !== null && N >= 1) snapshot(N); // the next round starts from the restored files
}
let roundEdits = [];
if (N !== null && N >= 1) {
  if (!fs.existsSync(undoDir(N))) die(`no undo copy ${undoDir(N)}: run the previous round (or r0) through round.mjs first`, 1);
  if (A.apply) {
    let list; try { list = JSON.parse(fs.readFileSync(A.apply, 'utf8')); } catch (e) { die(`--apply: cannot parse ${A.apply}: ${e.message}`, 1); }
    const inScope = new Set(scope()); const errs = []; const next = {};
    for (const [i, e] of list.entries()) {
      if (!inScope.has(e.file)) { errs.push(`#${i + 1} ${e.file}: outside the edit scope`); continue; }
      const src = next[e.file] ?? fs.readFileSync(e.file, 'utf8');
      const n = e.old ? src.split(e.old).length - 1 : 0;
      if (!e.old || n === 0) errs.push(`#${i + 1} ${e.file}: old text not found`);
      else if (n > 1 && !e.all) errs.push(`#${i + 1} ${e.file}: old text found ${n} times (make it unique or set "all": true)`);
      else next[e.file] = e.all ? src.split(e.old).join(e.new) : src.replace(e.old, () => e.new);
    }
    if (errs.length) die(`REFUSED, nothing applied:\n  ${errs.join('\n  ')}`, 1);
    for (const [f, s] of Object.entries(next)) fs.writeFileSync(f, s);
  }
  const d = roundDiff(N);
  if (!d.files.length && !A['no-edit'] && !A.final) die(`round r${N} has no edit against ${undoDir(N)} (pass --apply, or --no-edit for a void re-run)`, 1);
  fs.writeFileSync(`${DIR}/r${N}.diff`, d.text);
  fs.writeFileSync(`${DIR}/r${N}.after-hashes`, d.files.map(f => `${hash(f)} ${f}`).join('\n') + '\n');
  roundEdits = d.edits;
  const outside = git('diff', '--name-only').split('\n').filter(f => f && !new Set(scope()).has(f) && fs.existsSync(`${undoDir(N)}/${f}`));
  say(`${label(RUN, !d.edits.length)} edits (${d.edits.length} hunks in ${d.files.join(', ')}):`);
  for (const e of d.edits) say(`  ${e.at}  ${e.old.slice(0, 90) || '(none)'}  ->  ${e.new.slice(0, 90) || '(removed)'}`);
  if (outside.length) say(`  WARNING files outside scope changed: ${outside.join(', ')}`);
}
if (A['no-run']) {
  if (N !== null) snapshot(N + 1);
  if (N !== null && N >= 1) LOG.runs = LOG.runs.filter(r => r.run !== RUN).concat({ run: RUN, at: new Date().toISOString(), noRun: true, edits: roundEdits, ...(A.note && A.note !== true ? { note: A.note } : {}) });
  saveLog(); console.log(out.join('\n')); process.exit(0);
}

// ---------- 2. run ----------
const jobs = [{ suffix: RUN, cmd: A.cmd }, ...A.also.map(s => { const i = s.indexOf('='); return { suffix: s.slice(0, i), cmd: s.slice(i + 1) }; })];
const t0 = Date.now();
const settings = `${R}/${TS}-settings.txt`;
await Promise.all(jobs.map(j => new Promise(res => {
  j.name = `${TS}-${j.suffix}`; j.log = `${R}/${TS}-${j.suffix}.log`;
  const fd = fs.openSync(j.log, 'w');
  if (j.suffix === 'r0' && fs.existsSync(settings)) fs.writeSync(fd, fs.readFileSync(settings, 'utf8'));
  const p = spawn('bash', ['-c', j.cmd.replaceAll('{run}', j.name)], { stdio: ['ignore', fd, fd] });
  const s = Date.now();
  p.on('close', code => { j.exit = code; j.secs = Math.round((Date.now() - s) / 1000); fs.closeSync(fd); res(); });
})));

// ---------- 3. REST ----------
const rfc = d => d.toISOString().replace(/\.\d+Z$/, 'Z');
const slug = s => s.replace(/^.*?[—-]\s*/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// clustering of raw diff rects into areas (same parameters as the Eyes MCP's changed areas: pad 100x25,
// then a density grid when there are more than 20)
const inter = (a, b) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
const union = (a, b) => { const l = Math.min(a.left, b.left), t = Math.min(a.top, b.top); return { left: l, top: t, width: Math.max(a.left + a.width, b.left + b.width) - l, height: Math.max(a.top + a.height, b.top + b.height) - t }; };
function cluster(rects, hp = 100, vp = 25) {
  let res = rects.map(r => ({ ...r, diffCount: 1 }));
  for (let merged = true; merged;) {
    merged = false;
    const inf = res.map(r => { const w = Math.max(r.width, hp), h = Math.max(r.height, vp); return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h }; });
    outer: for (let i = 0; i < res.length; i++) for (let j = i + 1; j < res.length; j++) if (inter(inf[i], inf[j])) {
      const m = { ...union(res[i], res[j]), diffCount: res[i].diffCount + res[j].diffCount };
      res = [...res.slice(0, i), ...res.slice(i + 1, j), ...res.slice(j + 1), m]; merged = true; break outer;
    }
  }
  return res;
}
function condense(areas, threshold = 20) {
  if (areas.length <= threshold) return areas;
  const L = Math.min(...areas.map(a => a.left)), T = Math.min(...areas.map(a => a.top));
  const W = Math.max(...areas.map(a => a.left + a.width)) - L, H = Math.max(...areas.map(a => a.top + a.height)) - T;
  const nc = Math.max(1, Math.round(W / 200)), nr = Math.max(1, Math.round(H / 700)), cw = Math.max(1, W / nc), rh = Math.max(1, H / nr);
  const span = a => [Math.max(0, Math.floor((a.top - T) / rh)), Math.min(nr - 1, Math.ceil((a.top + a.height - T) / rh) - 1), Math.max(0, Math.floor((a.left - L) / cw)), Math.min(nc - 1, Math.ceil((a.left + a.width - L) / cw) - 1)];
  const cov = new Map();
  for (const a of areas) { const [r0, r1, c0, c1] = span(a); for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    const iw = Math.min(a.left + a.width, L + (c + 1) * cw) - Math.max(a.left, L + c * cw), ih = Math.min(a.top + a.height, T + (r + 1) * rh) - Math.max(a.top, T + r * rh);
    if (iw > 0 && ih > 0) cov.set(`${r},${c}`, (cov.get(`${r},${c}`) || 0) + iw * ih); } }
  const dense = new Set([...cov].filter(([, v]) => v / (cw * rh) >= 0.3).map(([k]) => k));
  const seen = new Set(); const comps = [];
  for (const s of dense) { if (seen.has(s)) continue; const comp = new Set(); const q = [s];
    while (q.length) { const k = q.pop(); if (seen.has(k)) continue; seen.add(k); comp.add(k); const [r, c] = k.split(',').map(Number);
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const n = `${r + dr},${c + dc}`; if (dense.has(n) && !seen.has(n)) q.push(n); } }
    comps.push(comp); }
  const claimed = new Set(); const containers = [];
  for (const comp of comps) {
    const idx = areas.map((a, i) => { const [r0, r1, c0, c1] = span(a); for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (comp.has(`${r},${c}`)) return i; return -1; }).filter(i => i >= 0);
    if (!idx.length) continue; idx.forEach(i => claimed.add(i));
    containers.push(idx.map(i => areas[i]).reduce((u, a) => ({ ...union(u, a), diffCount: u.diffCount + a.diffCount })));
  }
  return [...containers, ...areas.filter((_, i) => !claimed.has(i))];
}

// checkpoint DOM -> flat element list with own text and text box
function flatDom(root) {
  const els = [];
  const walk = (n, depth) => {
    if (!n || n.tagName === '#text') return;
    const at = n.attributes || {};
    const label = n.tagName.toLowerCase() + (at.id ? `#${at.id}` : '') + (at.class ? '.' + String(at.class).trim().split(/\s+/).slice(0, 2).join('.') : '') + (at['data-testid'] ? `[data-testid=${at['data-testid']}]` : '');
    const texts = (n.childNodes || []).filter(c => c.tagName === '#text' && c.text && c.text.trim());
    const tr = texts.flatMap(c => c.rects || []).filter(r => r.width > 0 && r.height > 0);
    const text = texts.map(c => c.text).join(' ').replace(/\s+/g, ' ').trim();
    const st = n.style || {};
    if (n.rect) els.push({ label, depth, rect: n.rect, text, textRect: tr.length ? tr.reduce(union) : null, lines: tr.length, font: `${st['font-size'] || ''}/${st['line-height'] || ''}` });
    (n.childNodes || []).forEach(c => walk(c, depth + 1));
  };
  walk(root, 0);
  return els;
}
const rr = r => `[${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}]`;
function areaElements(area, els) {
  const hits = els.filter(e => e.text && e.textRect && inter(e.textRect, area));
  const pick = hits.length ? hits : els.filter(e => e.rect.width > 0 && inter(e.rect, area)).sort((a, b) => b.depth - a.depth).slice(0, 2);
  return pick.slice(0, 3).map(e => `${e.label}${e.text ? ` "${e.text.slice(0, 28)}"` : ''} ${rr(e.textRect || e.rect)}`);
}

// reference frame -> flat node list (relative to the frame), cached per run: references/<reference>/reference.mjs
const figmaNodes = (page, id) => REF.referenceNodes({ page, id, dir: DIR, token: FIGMA_TOKEN, key: A['figma-key'] });
function sizeTable(page, fig, els) {
  const norm = s => s.toLowerCase().replace(/[^a-z0-9$%.]+/g, ' ').trim();
  const pool = els.filter(e => e.text && e.textRect).map(e => ({ ...e, k: norm(e.text) }));
  const used = new Set(); const rows = []; const unmatched = [];
  for (const n of fig.filter(n => n.type === 'TEXT' && n.text).sort((a, b) => a.rect.top - b.rect.top)) {
    const k = norm(n.text); const c = pool.filter((e, i) => e.k === k && !used.has(i)).sort((a, b) => Math.abs(a.textRect.top - n.rect.top) - Math.abs(b.textRect.top - n.rect.top))[0];
    if (!c) { unmatched.push(n); continue; }
    used.add(pool.indexOf(c)); const t = c.textRect;
    rows.push({ id: n.id, text: n.text.slice(0, 30), fig: n.rect, dom: t, dw: t.width - n.rect.width, dh: t.height - n.rect.height, dx: t.left - n.rect.left, dy: t.top - n.rect.top, el: c.label, font: c.font, flh: n.lh, lines: c.lines });
  }
  const f1 = v => (Math.abs(v) < 0.5 ? '0' : (v > 0 ? '+' : '') + Math.round(v * 10) / 10);
  const md = [`# Text-box size table: ${page} (auto: Figma TEXT box vs the DOM text box of the element with the same text)`, '',
    'Leaf rows: a delta in the row\'s own w or h is a leaf fault (font, letter-spacing, line-height); equal size with dx/dy off is placement. Only exact-text pairs; check a pair by position before trusting it.', '',
    '| Figma node | text | Figma w×h @x,y | DOM w×h @x,y | Δw | Δh | Δx | Δy | element | DOM font/lh (lines) | Figma font/lh |', '|---|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map(r => `| ${r.id} | ${r.text} | ${Math.round(r.fig.width)}×${Math.round(r.fig.height)} @${Math.round(r.fig.left)},${Math.round(r.fig.top)} | ${Math.round(r.dom.width * 10) / 10}×${Math.round(r.dom.height)} @${Math.round(r.dom.left)},${Math.round(r.dom.top)} | ${f1(r.dw)} | ${f1(r.dh)} | ${f1(r.dx)} | ${f1(r.dy)} | ${r.el} | ${r.font} (${r.lines}) | ${r.flh} |`),
    '', `Not matched (Figma TEXT with no DOM element of the same text): ${unmatched.map(n => `${n.id} "${n.text.slice(0, 24)}"`).join(', ') || 'none'}`, ''];
  fs.writeFileSync(`${DIR}/sizes-auto-${page}.md`, md.join('\n'));
  return { rows, unmatched };
}

let sharp = null;
for (const b of [path.join(process.cwd(), 'noop.js'), import.meta.url]) { try { sharp = createRequire(b)('sharp'); break; } catch {} }
async function crops(suffix, page, areas, imgs) {
  if (!sharp || !areas.length) return [];
  const meta = await Promise.all(imgs.map(b => sharp(b).metadata()));
  const pad = 8; const rows = [];
  for (const [i, a] of areas.entries()) {
    const panels = [];
    for (const [j, b] of imgs.entries()) {
      const W = meta[j].width, H = meta[j].height;
      const l = Math.max(0, Math.floor(a.left - pad)), t = Math.max(0, Math.floor(a.top - pad));
      const w = Math.min(W - l, Math.ceil(a.width + 2 * pad)), h = Math.min(H - t, Math.ceil(a.height + 2 * pad));
      if (w <= 0 || h <= 0) { panels.push(null); continue; }
      const s = w <= 160 && h <= 160 ? 3 : w <= 360 && h <= 300 ? 2 : 1;
      panels.push(await sharp(b).extract({ left: l, top: t, width: w, height: h }).resize(w * s, h * s, { kernel: 'nearest' }).png().toBuffer().then(async buf => ({ buf, w: w * s, h: h * s })));
    }
    const ok = panels.filter(Boolean); if (!ok.length) continue;
    const pw = Math.max(...ok.map(p => p.w)), ph = Math.max(...ok.map(p => p.h));
    const sideBy = pw * 3 + 20 <= 1500;
    rows.push({ i, a, panels, pw, ph, sideBy, w: sideBy ? pw * 3 + 20 : pw, h: 22 + (sideBy ? ph + 16 : (ph + 16) * 3) });
  }
  const files = []; let group = [];
  const flush = async () => {
    if (!group.length) return;
    const W = Math.max(...group.map(r => r.w)), H = group.reduce((s, r) => s + r.h + 6, 0);
    const comp = []; let y = 0;
    const lab = (t, w) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="16"><text x="2" y="12" font-family="Helvetica,Arial" font-size="12" fill="#c00">${t}</text></svg>`);
    for (const r of group) {
      const head = `#${r.i + 1} ${rr(r.a)} diff ${r.a.diffCount}`;
      comp.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.max(200, W)}" height="22"><rect width="100%" height="22" fill="#eee"/><text x="4" y="16" font-family="Helvetica,Arial" font-size="14" font-weight="bold">${head}</text></svg>`), top: y, left: 0 });
      let x = 0, yy = y + 22;
      for (const [j, p] of r.panels.entries()) {
        const name = ['DIFF', 'BASELINE (Figma)', 'CHECKPOINT (code)'][j];
        comp.push({ input: lab(name, Math.max(r.pw, 120)), top: yy, left: x });
        if (p) comp.push({ input: p.buf, top: yy + 16, left: x });
        if (r.sideBy) x += r.pw + 10; else yy += r.ph + 16;
      }
      y += r.h + 6;
    }
    const f = `${DIR}/crops-${suffix}-${page}${files.length ? '-' + (files.length + 1) : ''}.png`;
    await sharp({ create: { width: Math.max(200, W), height: H, channels: 3, background: '#ffffff' } }).composite(comp).png().toFile(f);
    files.push(f); group = [];
  };
  let gh = 0;
  for (const r of rows) { if (gh + r.h > 2400 && group.length) { await flush(); gh = 0; } group.push(r); gh += r.h + 6; }
  await flush();
  return files;
}

// ---------- 4. read each job's batch ----------
const frames = Object.fromEntries(String(A.frames && A.frames !== true ? A.frames : '').split(',').filter(Boolean).map(s => s.split('=').map(x => x.trim())));
const batches = jsonFile(`${DIR}/batches.json`, { batches: {} });
const images = jsonFile(`${DIR}/images.json`, {});
const nCrops = A.crops === undefined ? 8 : Number(A.crops);
for (const j of jobs) {
  const logText = fs.readFileSync(j.log, 'utf8');
  let acct = (logText.match(/accountId=([A-Za-z0-9_~-]+)/) || [])[1] || batches.accountId || null;
  const urlBatches = [...new Set([...logText.matchAll(/\/app\/(?:batches|test-results)\/(\d{8,})/g)].map(m => m[1]))];
  // The batch URL the runner printed in this run's own log is authoritative. A name lookup is the
  // fallback, and it must match the whole name as one word and be unique: another worktree on the same
  // account can run a batch whose name merely contains this one, or (same <ts>) equals it.
  let batchId = null; let ambiguous = [];
  for (let tries = 0; tries < 6 && !batchId && !ambiguous.length; tries++) {
    const named = () => api(`/api/v1/batches?start=${rfc(A.since && A.since !== true ? new Date(A.since) : new Date(t0 - 15 * 60e3))}&end=${rfc(new Date(Date.now() + 60e3))}&pageSize=100`)
      .then(l => (l?.batches || []).filter(b => String(b.name || '').split(/\s+/).includes(j.name)).map(b => b.id));
    let ids = urlBatches;
    if (ids.length > 1) { const n = await named(); ids = ids.filter(id => n.includes(id)); }
    else if (!ids.length) ids = await named();
    if (ids.length === 1) batchId = ids[0];
    else if (ids.length > 1) ambiguous = ids;
    else await new Promise(r => setTimeout(r, 3000));
  }
  const passedLine = (logText.match(/^\s*\d+ (passed|failed|flaky)[^\n]*/gm) || []).join('; ').trim();
  if (ambiguous.length) { say(`${j.suffix}: AMBIGUOUS BATCH: ${ambiguous.length} batches named ${j.name} (${ambiguous.join(', ')}); another run shares this <ts>. Void the run and start again under a new <ts> (preflight.mjs picks a unique one). See ${j.log}`); j.void = true; continue; }
  if (!batchId) { say(`${j.suffix}: NO BATCH named ${j.name} found (exit ${j.exit}, ${j.secs} s, runner: ${passedLine || 'no summary'}). Void run? See ${j.log}`); j.void = true; continue; }
  const list = await api(`/api/sessions/batches/${batchId}/?format=json`);
  const sess = Array.isArray(list) ? list : (list?.sessions || list?.results || []);
  if (!acct && sess[0]?.runningSessionId) acct = String(sess[0].runningSessionId).split('$')[0];
  const key = j.suffix === 'r0' ? 'before' : j.suffix;
  batches.batches[key] = batchId; if (A.final && j.suffix === RUN) batches.batches.final = batchId; if (acct) batches.accountId = acct;
  const entry = { run: j.suffix, at: new Date(t0).toISOString(), secs: j.secs, exit: j.exit, batch: batchId, batchName: j.name, cacheBypass: /CACHE_TTL=0\b/.test(j.cmd), pages: {} };
  if (j.suffix === RUN) { entry.edits = roundEdits; if (A.note && A.note !== true) entry.note = A.note; }
  say(`${label(j.suffix, j.suffix === RUN && !roundEdits.length)}: batch ${eyes}/app/test-results/${batchId}/?accountId=${acct} (${j.secs} s, exit ${j.exit}${passedLine ? `, runner: ${passedLine}` : ''})`);
  for (const s0 of sess) {
    const s = await api(`/api/sessions/batches/${batchId}/${s0.id}?format=json`, { acct }) || s0;
    const name = s.startInfo?.scenarioName || s.scenarioName || s0.id; const page = slug(name);
    const cpI = s.actualAppOutput?.[0]?.image || {}, blI = s.expectedAppOutput?.[0]?.image || {}, vp = s.env?.displaySize || s.startInfo?.environment?.displaySize || {};
    const ms = s.actualAppOutput?.[0]?.imageMatchSettings || s.startInfo?.defaultMatchSettings || {};
    const url = `${eyes}/app/test-results/${batchId}/${s.id}?accountId=${acct}`;
    let areas = []; let dc = 0; let els = [];
    if (s.status !== 'Passed' || s.isDifferent) {
      const d = await api(`/api/sessions/batches/${batchId}/${s.id}/0/diff`, { acct });
      const rects = [...(d?.image1 || []), ...(d?.image2 || [])];
      areas = condense(cluster(rects)).sort((a, b) => a.top - b.top || a.left - b.left);
      dc = areas.reduce((x, a) => x + a.diffCount, 0);
    }
    if (cpI.domId) { const dom = await api(`/api/images/dom/${encodeURIComponent(cpI.domId)}/pruned`, { acct }); if (dom) els = flatDom(dom); }
    if (els.length) fs.writeFileSync(`${DIR}/dom-${j.suffix}-${page}.tsv`, 'element\ttext\trect\ttext box (lines)\tfont/lh\n' + els.map(e => [e.label, e.text.slice(0, 60), rr(e.rect), e.textRect ? `${rr(e.textRect)} (${e.lines})` : '', e.font].join('\t')).join('\n') + '\n');
    const prev = [...LOG.runs].reverse().find(r => r.pages?.[name]);
    const pv = prev?.pages[name];
    const sz = o => (o?.width ? `${o.width}x${o.height}` : '?');
    const pg = { status: s.status, areas: areas.length, diffCount: dc, checkpoint: sz(cpI.size), baseline: sz(blI.size), viewport: sz(vp), baselineHasDom: !!blI.hasDom, match: ms.matchLevel, ignoreDisplacements: ms.ignoreDisplacements, session: url, areaList: areas.map(a => ({ rect: rr(a), diff: a.diffCount, dom: areaElements(a, els) })) };
    entry.pages[name] = { status: pg.status, areas: pg.areas, diffCount: dc, checkpoint: pg.checkpoint, session: url };
    images[name] = images[name] || {}; const im = images[name];
    im.figmaNode = Object.entries(frames).find(([k]) => name.includes(k))?.[1] || im.figmaNode;
    im.baseline = blI.id; im.session = s.id; im.batch = batchId;
    if (j.suffix === 'r0' || !im.beforeCheckpoint) { im.beforeCheckpoint = cpI.id; im.beforeSession = s.id; im.beforeBatch = batchId; }
    im.finalCheckpoint = cpI.id; im.finalSession = s.id; im.finalBatch = batchId;
    const was = pv ? ` (${prev.run}: ${pv.status}, ${pv.areas} areas, diff ${pv.diffCount}, ${pv.checkpoint})` : '';
    say(`${name}: ${s.status}, ${areas.length} areas, diff ${dc}, checkpoint ${pg.checkpoint}${was}; frame ${pg.baseline}, viewport ${pg.viewport}${pg.viewport !== pg.baseline ? ' (VIEWPORT != FRAME: harness, not CSS)' : ''}; baseline ${pg.baselineHasDom ? 'HAS A DOM: SUPERSEDED, not a Figma verdict' : 'no DOM (Figma)'}; ${pg.match}, displacements ${pg.ignoreDisplacements ? 'ignored' : 'reported'}`);
    say(`  session ${url}`);
    for (const [i, a] of pg.areaList.entries()) say(`  #${i + 1} ${a.rect} d${a.diff}: ${a.dom.join('; ') || '(no DOM element)'}`);
    const fid = Object.entries(frames).find(([k]) => name.includes(k))?.[1];
    if (fid && els.length) {
      const fig = await figmaNodes(page, fid);
      if (fig) { const t = sizeTable(page, fig, els); const off = t.rows.filter(r => Math.abs(r.dh) >= 1 || Math.abs(r.dw) >= 2 || Math.abs(r.dy) >= 1);
        say(`  sizes: ${t.rows.length} text pairs, ${off.length} off by >=1px (h/y) or >=2px (w), ${t.unmatched.length} unmatched -> ${DIR}/sizes-auto-${page}.md`);
        for (const r of off.sort((a, b) => a.fig.top - b.fig.top).slice(0, 14)) say(`    ${r.id} "${r.text.slice(0, 22)}" Δw ${Math.round(r.dw)} Δh ${Math.round(r.dh)} Δy ${Math.round(r.dy)}  ${r.el} ${r.font} vs ${r.flh}`);
        if (off.length > 14) say(`    ... ${off.length - 14} more in the file`); }
      else say(`  sizes: no Figma data (token missing/rejected or --figma-key not given)`);
    }
    if (nCrops > 0 && areas.length) {
      const imgs = await Promise.all([api(`/api/sessions/batches/${batchId}/${s.id}/steps/1/images/diff`, { raw: true, acct }), blI.id ? api(`/api/images/${encodeURIComponent(blI.id)}`, { raw: true, acct }) : null, api(`/api/sessions/batches/${batchId}/${s.id}/steps/1/images/checkpoint`, { raw: true, acct })]);
      const good = imgs.every(b => b && b.length > 500 && b[0] === 0x89);
      if (good) { const f = await crops(j.suffix, page, areas.slice(0, nCrops), imgs); if (f.length) say(`  crops (${Math.min(nCrops, areas.length)} of ${areas.length} areas): ${f.join(' ')}`); }
      else say(`  crops: image fetch failed (${imgs.map(b => (b ? b.length : 'none')).join('/')})`);
    }
    fs.writeFileSync(`${DIR}/digest-${j.suffix}.json`, JSON.stringify({ ...jsonFile(`${DIR}/digest-${j.suffix}.json`, {}), [name]: pg }, null, 1));
  }
  LOG.runs = LOG.runs.filter(r => r.run !== j.suffix).concat(entry);
}
fs.writeFileSync(`${DIR}/batches.json`, JSON.stringify(batches, null, 1));
fs.writeFileSync(`${DIR}/images.json`, JSON.stringify(images, null, 1));

// ---------- 5. next round's undo copy, final copy ----------
if (N !== null && !jobs[0].void) snapshot(N + 1);
if (A.final) {
  const start = Object.fromEntries((fs.existsSync(`${DIR}/start-hashes.txt`) ? fs.readFileSync(`${DIR}/start-hashes.txt`, 'utf8') : '').split('\n').filter(l => /^[0-9a-f]{40} /.test(l)).map(l => l.split(/ (.+)/).slice(0, 2).reverse()));
  const changed = scope().filter(f => start[f] !== hash(f));
  for (const f of changed) cp(f, `${DIR}/final-copy/${f}`);
  fs.writeFileSync(`${DIR}/final-hashes.txt`, changed.map(f => `${hash(f)} ${f}`).join('\n') + '\n');
  say(`final: copied ${changed.length} changed file(s) to ${DIR}/final-copy/ (${changed.join(', ') || 'none'})`);
}
saveLog();
console.log(out.join('\n'));
