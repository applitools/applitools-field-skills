#!/usr/bin/env node
// Deterministic start-of-run work, so the model spends no tokens on it.
//
//   node preflight.mjs --records logs/reconcile --scope "v1/shared.css,v1/*.html" \
//        --env .env --base http://localhost:3000/ \
//        --batch-pages "^Figma Pages" --batch-components "^Figma Components" [--days 3]
//
// Does, in one call: picks a unique <ts> (<date>-<HHMM>-<3 random chars>, or --ts), writes <records>/<ts>/start-hashes.txt, validates the run key
// (--env file), the read key (the shell's APPLITOOLS_API_KEY) and the Figma token, probes the base
// URL, and looks up the latest status per test from the newest matching batch of each surface.
// Prints one JSON digest. Never prints key material (sha1 prefixes only). Exit 0 always: read the
// "ok" fields. Run it from the repo root, and WITHOUT sourcing the env file in your shell (the
// shell's key is the read key).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { loggedFetch, setCallLog } from './lib.mjs';

const a = Object.fromEntries(process.argv.slice(2).reduce((r, v, i, all) => (v.startsWith('--') ? [...r, [v.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]] : r), []));
const records = a.records || 'logs/reconcile';
const days = Number(a.days || 3);
const eyes = (a.eyes || 'https://eyes.applitools.com').replace(/\/+$/, '');
// The API key is sent to this origin: require https, and a *.applitools.com host unless the caller
// names the host with --allow-host (private-cloud / on-prem servers).
{
  let u; try { u = new URL(eyes); } catch { u = null; }
  const okHost = u && (u.hostname === 'applitools.com' || u.hostname.endsWith('.applitools.com') || (a['allow-host'] && u.hostname === a['allow-host']));
  if (!u || u.protocol !== 'https:' || !okHost) {
    console.log(JSON.stringify({ error: `refusing --eyes ${a.eyes}: need https and a *.applitools.com host (or --allow-host <that host>)`, credentials: { runKey: { ok: false }, readKey: { ok: false }, figma: { ok: false } } }));
    process.exit(2);
  }
}
const rfc = d => d.toISOString().replace(/\.\d+Z$/, 'Z');
const p2 = n => String(n).padStart(2, '0');
const now = new Date();
// <date>-<HHMM>-<3 random chars>: two runs started in the same minute (parallel worktrees, one Eyes
// account) must not share a batch name, so the suffix is random, and re-drawn if the records exist
const stamp = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}`;
let ts = a.ts;
while (!ts || (!a.ts && fs.existsSync(`${records}/${ts}`))) ts = `${stamp}-${crypto.randomBytes(4).readUInt32BE().toString(36).padStart(3, '0').slice(-3)}`;
const pre = k => (k ? crypto.createHash('sha1').update(k).digest('hex').slice(0, 8) : null);

// .env parse (no dependency): KEY=value lines
const envFile = {};
if (a.env && path.resolve(a.env).startsWith(process.cwd() + path.sep) && fs.existsSync(a.env)) {
  for (const l of fs.readFileSync(a.env, 'utf8').split('\n')) {
    const m = l.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) envFile[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}
const runKey = envFile.APPLITOOLS_API_KEY || '';
const readKey = process.env.APPLITOOLS_API_KEY || '';
const figmaTok = envFile.FIGMA_ACCESS_TOKEN || process.env.FIGMA_ACCESS_TOKEN || '';

const get = async (url, headers) => {
  try { const r = await loggedFetch(/figma\.com/.test(new URL(url).hostname) ? 'Figma' : 'Applitools Eyes', url, { headers, redirect: 'error' }); return { code: r.status, body: r.ok ? await r.json().catch(() => null) : null }; }
  catch (e) { return { code: 0, body: null, err: e.code || e.message }; }
};
const batches = (key, from, to) => get(`${eyes}/api/v1/batches?start=${rfc(from)}&end=${rfc(to)}&pageSize=100`, { 'X-Eyes-Api-Key': key });

// 1. start hashes (per file, so names cannot be mispaired)
const out = { ts, records: `${records}/${ts}` };
if (a.scope) setCallLog(`${out.records}/calls.jsonl`, 'preflight');
if (a.scope) {
  const files = a.scope.split(',').flatMap(s => execFileSync('git', ['ls-files', '--', ...s.trim().split(/\s+/)], { encoding: 'utf8' }).split('\n').filter(Boolean));
  fs.mkdirSync(out.records, { recursive: true });
  const lines = files.map(f => `${execFileSync('git', ['hash-object', f], { encoding: 'utf8' }).trim()} ${f}`);
  const st = execFileSync('git', ['status', '--short', '--', ...a.scope.split(',').map(s => s.trim())], { encoding: 'utf8' }).replace(/\n+$/, ''); // trimEnd only: a leading space is the XY status column
  fs.writeFileSync(`${out.records}/start-hashes.txt`, lines.join('\n') + '\n' + (st ? st + '\n' : ''));
  out.hashes = { files: files.length, dirty: st ? st.split('\n') : [] };
}

// 2. credentials
const cred = {};
const t = Date.now();
const runList = runKey ? await batches(runKey, new Date(t - 30 * 864e5), new Date(t)) : { code: 'missing' };
cred.runKey = { ok: runList.code === 200, http: runList.code, sha1: pre(runKey), note: runList.code === 400 ? 'request error, not a bad key' : undefined };
const readList = readKey ? await batches(readKey, new Date(t - 30 * 864e5), new Date(t)) : { code: 'missing' };
const bid = (readList.body?.batches || []).map(b => b.id).find(Boolean);
const readSess = bid ? await get(`${eyes}/api/sessions/batches/${bid}/?format=json`, { 'X-Eyes-Api-Key': readKey }) : { code: 'no-batch' };
cred.readKey = { ok: readSess.code === 200, http: readSess.code, sha1: pre(readKey), differsFromRunKey: pre(readKey) !== pre(runKey) };
const fg = figmaTok ? await get('https://api.figma.com/v1/me', { 'X-Figma-Token': figmaTok }) : { code: 'missing' };
cred.figma = { ok: fg.code === 200, http: fg.code };
out.credentials = cred;

// 3. server
if (a.base) { try { const r = await fetch(a.base); out.server = { url: a.base, http: r.status }; } catch (e) { out.server = { url: a.base, http: 0, err: e.code || e.message }; } }

// 4. latest status per test, newest matching batch per surface, one day-window at a time
const surfaces = { pages: a['batch-pages'], components: a['batch-components'] };
out.status = {};
if (readKey) {
  for (const [name, re] of Object.entries(surfaces)) {
    if (!re) continue;
    const rx = new RegExp(re);
    // newest status per test: walk matching batches newest first (a reference batch holds only some tests)
    // a batch whose name carries another server's URL (a worktree run on its own port) is not this tree's
    const origin = (() => { try { return new URL(a.base).origin; } catch { return null; } })();
    const foreign = n => /https?:\/\//.test(n) && !(origin && n.includes(origin));
    const tests = {}; const used = []; let skipped = 0;
    for (let d = 0; d < days && used.length < 8; d++) {
      const l = await batches(readKey, new Date(t - (d + 1) * 864e5), new Date(t - d * 864e5));
      for (const b of (l.body?.batches || []).filter(b => rx.test(b.name) && !(foreign(b.name) && ++skipped))) {
        if (used.length >= 8) break;
        const s = await get(`${eyes}/api/sessions/batches/${b.id}/?format=json`, { 'X-Eyes-Api-Key': readKey });
        const rows = Array.isArray(s.body) ? s.body : (s.body?.sessions || s.body?.results || []);
        used.push(b.name);
        for (const r of rows) { const n = r.startInfo?.scenarioName || r.scenarioName || r.name; if (!(n in tests)) tests[n] = { status: r.status || r.result, batch: b.name }; }
      }
    }
    out.status[name] = used.length ? { batchesRead: used.length, otherServerSkipped: skipped, tests } : { note: `no batch matching ${re} in the last ${days} days` };
  }
}
if (out.records && fs.existsSync(out.records)) fs.writeFileSync(`${out.records}/preflight.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
