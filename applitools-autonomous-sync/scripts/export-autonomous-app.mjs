#!/usr/bin/env node
// Export every saved test in one Applitools Autonomous application into a folder that
// commits cleanly: run churn stripped, secrets as "***", stable JSON, a readable step table
// per test. Read-only against Autonomous; never runs git. No dependencies.
//
//   node export-autonomous-app.mjs "<application URL | app id | test editor URL>" \
//     [--out DIR] [--env .env] [--history] [--check]
//
//   --out      export root (default ./autonomous); the app goes in <out>/<app-slug>/
//   --history  also write <test>.history.jsonl from the audit log (needs the user key from .env)
//   --check    write nothing; exit 1 if the export would add, change or move any file
//
// Layout: app.json, tests/<slug>.{json,steps.txt[,history.jsonl]}, flows/<slug>.* (tests other
// tests call), _deleted/... (files of tests no longer in the app: moved, never removed).
// Exit: 0 ok / no drift, 1 drift (--check) / empty app / API failure, 2 usage.
// Key: $APPLITOOLS_API_KEY, else ./.env (or --env FILE). Every response is redacted.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderHeader, renderSteps } from './steps-table.mjs';
import { normalizeDef, redactSecrets, stableJson, slugify, assignPaths, ownerOf, planChanges, routeHistory } from './export-lib.mjs';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? (args.splice(i, 1), true) : false; };
const outRoot = opt('--out') ?? 'autonomous';
const envFile = opt('--env') ?? '.env';
const withHistory = flag('--history');
const check = flag('--check');
const target = args[0];
const USAGE = 'usage: export-autonomous-app.mjs "<application URL | app id | test editor URL>" [--out DIR] [--env .env] [--history] [--check]';
if (!target) { console.error(USAGE); process.exit(2); }

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const fromUrl = target.match(new RegExp(`applications/(${UUID.source})`, 'i'))?.[1];
const bare = target.match(new RegExp(`^${UUID.source}$`, 'i'))?.[0];
if (!fromUrl && !bare) { console.error(`no application id in: ${target}\n${USAGE}`); process.exit(2); }

let key = process.env.APPLITOOLS_API_KEY;
if (!key && fs.existsSync(envFile)) {
  key = fs.readFileSync(envFile, 'utf8').match(/^\s*APPLITOOLS_API_KEY\s*=\s*["']?([^"'\s#]+)/m)?.[1];
}
if (!key) { console.error(`APPLITOOLS_API_KEY not set and not found in ${envFile}`); process.exit(2); }
const redact = (s) => s.split(key).join('REDACTED').replace(/apiKey=[^&"\s]*/g, 'apiKey=REDACTED');
const server = process.env.AUTONOMOUS_SERVER_URL ?? 'https://autonomous.applitools.com';
const cacheDir = process.env.AUTONOMOUS_SYNC_CACHE ?? path.join(os.homedir(), '.cache', 'applitools-autonomous-sync');
const backoff = Number(process.env.EXPORT_BACKOFF_MS ?? 500);
const fail = (msg) => { console.error(msg); process.exit(1); };

// GET with up to 3 retries on 429/5xx or a network error. Returns { status, body } (redacted).
async function get(route, query = '') {
  const url = `${server}${route}?${query}${query ? '&' : ''}apiKey=${encodeURIComponent(key)}`;
  for (let attempt = 0; ; attempt++) {
    let status, body;
    try {
      const res = await fetch(url);
      status = res.status;
      body = redact(await res.text());
    } catch (e) {
      status = 0;
      body = redact(String(e?.message ?? e));
    }
    const retry = status === 0 || status === 429 || status >= 500;
    if (!retry || attempt >= 3) return { status, body };
    await new Promise((r) => setTimeout(r, backoff * 2 ** attempt));
  }
}

// 1. Every saved test in the account (summaries, no steps), then this app's.
const summaries = [];
let listComplete = false;
for (let cursor; ;) {
  const r = await get('/api/testsuite-defs', `limit=100${cursor ? `&cursor_dir=next&cursor_val=${encodeURIComponent(cursor)}` : ''}`);
  if (r.status !== 200) fail(`HTTP ${r.status} listing tests: ${r.body.slice(0, 300)}`);
  const page = JSON.parse(r.body);
  summaries.push(...page.items);
  cursor = page.next?.cursor_val;
  if (!cursor) { listComplete = true; break; }
  if (!page.items.length) break;
}
let appId = fromUrl;
if (!appId) {
  // A bare id is an app id, or a test id standing for its app.
  appId = summaries.some((t) => t.resource.application_def_id === bare) ? bare
    : summaries.find((t) => t.metadata.id === bare)?.resource.application_def_id ?? bare;
}
const mine = summaries.filter((t) => t.resource.application_def_id === appId);
if (!mine.length) fail(`no saved tests in application ${appId}; nothing exported`);
const appName = mine[0].resource.application_def_name;
const appDir = path.join(outRoot, slugify(appName) || `app-${appId.slice(0, 8)}`);

// 2. Full definitions, all or nothing.
const defs = [];
for (const t of mine) {
  const r = await get(`/api/testsuite-defs/${t.metadata.id}`);
  if (r.status !== 200) fail(`HTTP ${r.status} fetching test ${t.metadata.id} ("${t.resource.name}"): ${r.body.slice(0, 300)}\nnothing written`);
  defs.push({ def: JSON.parse(r.body), raw: r.body });
}

// 3. History (optional).
let historyById = new Map();
if (withHistory) {
  const events = [];
  let ok = true;
  for (const type of ['testsuite_created', 'testsuite_updated']) {
    for (let cursor; ;) {
      const r = await get('/api/audit-logs', `event_type=${type}&application_def_id=${appId}&order=asc&limit=100${cursor ? `&cursor_dir=next&cursor_val=${encodeURIComponent(cursor)}` : ''}`);
      if (r.status === 403) { ok = false; break; }
      if (r.status !== 200) fail(`HTTP ${r.status} reading the audit log: ${r.body.slice(0, 300)}\nnothing written`);
      const page = JSON.parse(r.body);
      events.push(...page.items);
      cursor = page.next?.cursor_val;
      if (!cursor || !page.items.length) break;
    }
    if (!ok) break;
  }
  if (ok) {
    const ciphertexts = defs.flatMap(({ def }) => redactSecrets(def).ciphertexts);
    historyById = routeHistory(events.filter((e) => e.data?.application_def_id === appId || e.application_def_id === appId), ciphertexts);
  } else {
    console.error('warning: the audit log answered 403 (it needs the user key from .env, not the shell key); history skipped');
  }
}

// 4. What the folder should hold.
const paths = assignPaths(defs.map(({ def }) => ({ id: def.metadata.id, name: def.resource.name, isFlow: (def.resource.parent_testsuites ?? []).length > 0 })));
const nameById = new Map(summaries.map((t) => [t.metadata.id, t.resource.name]));
const desired = new Map();
const index = {};
for (const { def } of defs) {
  const id = def.metadata.id;
  const { dir, base } = paths.get(id);
  const rel = `${dir}/${base}`;
  const norm = normalizeDef(def, nameById);
  let table;
  try { table = renderSteps(norm, { indentBranches: true }); } catch (e) {
    console.error(`warning: test ${id} ("${def.resource.name}", type ${def.resource.type}): no step table (${e.message}); the .json is complete`);
    table = [`(no step table: ${e.message})`];
  }
  const header = renderHeader(norm, server).slice(2);
  desired.set(`${rel}.json`, stableJson(norm));
  desired.set(`${rel}.steps.txt`, [`# ${def.resource.name}  [${id}]`, `type ${def.resource.type}, app "${def.resource.application_def_name}"`, ...header, '', ...table].join('\n') + '\n');
  if (historyById.has(id)) desired.set(`${rel}.history.jsonl`, historyById.get(id));
  index[id] = { path: rel, type: def.resource.type, name: def.resource.name };
}
desired.set('app.json', stableJson({ app_id: appId, app_name: appName, tests: index }));

// 5. What it holds now, and which missing ids are really gone.
const existing = new Map();
const walk = (d) => {
  if (!fs.existsSync(d)) return;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== '.git') walk(p); } else existing.set(path.relative(appDir, p).split(path.sep).join('/'), fs.readFileSync(p, 'utf8'));
  }
};
walk(appDir);
const liveIds = new Set(defs.map(({ def }) => def.metadata.id));
const missing = new Set([...existing].filter(([p]) => !p.startsWith('_deleted/')).map(([p, c]) => ownerOf(p, c)).filter((id) => id && !liveIds.has(id)));
const confirmedDeleted = new Set();
for (const id of missing) {
  const r = await get(`/api/testsuite-defs/${id}`);
  if (r.status === 404) confirmedDeleted.add(id);
}
const plan = planChanges({ desired, existing, liveIds, confirmedDeleted, listComplete });

if (fs.existsSync(outRoot)) {
  for (const e of fs.readdirSync(outRoot, { withFileTypes: true })) {
    const other = path.join(outRoot, e.name, 'app.json');
    if (!e.isDirectory() || path.join(outRoot, e.name) === appDir || !fs.existsSync(other)) continue;
    try { if (JSON.parse(fs.readFileSync(other, 'utf8')).app_id === appId) console.error(`warning: ${path.join(outRoot, e.name)} holds an earlier export of this app (renamed?); it was left as is`); } catch {}
  }
}

// 6. Report, then apply unless --check.
for (const w of plan.warnings) console.error(`warning: ${w}`);
for (const p of plan.historyShrunk) console.error(`warning: history shrank: ${p} (server pruned events)`);
for (const m of plan.moves) console.log(`move ${m.from} -> ${m.to} (${m.reason})`);
for (const p of plan.writes) console.log(`write ${p}`);
const flows = [...paths.values()].filter((p) => p.dir === 'flows').length;
const summary = `${appName}: ${defs.length - flows} tests, ${flows} flows; ${plan.writes.length} to write, ${plan.moves.length} to move, ${plan.unchanged.length} unchanged`;
if (check) {
  console.log(`${plan.drift ? 'DRIFT' : 'clean'} - ${summary} (${appDir})`);
  process.exit(plan.drift ? 1 : 0);
}

// Moves: every source is already in memory (existing), so write all destinations first, then
// unlink the sources no destination reuses. A swap of two names is safe; a crash midway
// leaves a duplicate, never a loss.
const targets = new Set(plan.moves.map((m) => m.to));
for (const m of plan.moves) {
  const to = path.join(appDir, m.to);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, existing.get(m.from));
}
for (const m of plan.moves) if (!targets.has(m.from)) fs.unlinkSync(path.join(appDir, m.from));
for (const p of plan.writes) {
  const to = path.join(appDir, p);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, desired.get(p));
}
// Snapshot cache: the raw (redacted-key) definition, so later pushes can rebase.
fs.mkdirSync(cacheDir, { recursive: true });
for (const { def, raw } of defs) {
  const f = path.join(cacheDir, `${def.metadata.id}.v${def.metadata.version}.json`);
  if (!fs.existsSync(f)) fs.writeFileSync(f, raw);
}
console.log(`exported ${summary} to ${appDir} at ${new Date().toISOString()}`);
