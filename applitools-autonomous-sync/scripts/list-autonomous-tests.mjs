#!/usr/bin/env node
// List what there is to sync: the Autonomous ports already in this repo (from their
// "Imported from Applitools Autonomous test" headers) and every saved test in the account,
// with each port's header version against the saved version. Read-only. No dependencies.
//
//   node list-autonomous-tests.mjs [--filter TEXT] [--root DIR] [--env .env] [--json]
//
// --filter narrows the account rows by test name or application name (ports always show).
// The listing route (GET /api/testsuite-defs) is undocumented, like the single-test route.
// It takes the key only as ?apiKey= and error bodies echo the URL, so every response is
// redacted before it is printed.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? (args.splice(i, 1), true) : false; };
const filter = opt('--filter')?.toLowerCase();
const root = opt('--root') ?? '.';
const envFile = opt('--env') ?? '.env';
const asJson = flag('--json');

let key = process.env.APPLITOOLS_API_KEY;
if (!key && fs.existsSync(envFile)) {
  key = fs.readFileSync(envFile, 'utf8').match(/^\s*APPLITOOLS_API_KEY\s*=\s*["']?([^"'\s#]+)/m)?.[1];
}
if (!key) { console.error(`APPLITOOLS_API_KEY not set and not found in ${envFile}`); process.exit(2); }
const redact = (s) => s.split(key).join('REDACTED').replace(/apiKey=[^&"\s]*/g, 'apiKey=REDACTED');

// 1. Ports in the repo. A port header is two comment lines (indented when the port is one
// test inside a bigger spec):
//   // Imported from Applitools Autonomous test "Checkout" (custom_test, definition version 12):
//   //   id <test id>
const SKIP = new Set(['node_modules', '.git', 'logs', 'dist', 'build', 'coverage', 'test-results', 'playwright-report', '.claude', 'fixtures']);
// Probe/fixture copies of a port (e.g. the diff script's own probe suite) are not ports.
const FIXTURE_FILE = /\.(probe|fixture)\.|\/probes\//;
const HEADER = /Imported from Applitools Autonomous test "(.*)" \((\w+), definition version (\d+)\)/;
const ports = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(path.join(dir, e.name)); continue; }
    const file = path.join(dir, e.name);
    if (!/\.(m?js|cjs|ts)$/.test(e.name) || FIXTURE_FILE.test(file)) continue;
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const m = line.match(HEADER);
      if (!m) return;
      const id = lines.slice(i + 1, i + 4).join('\n').match(/id ([0-9a-f-]{36})/i)?.[1];
      // The test the header introduces: the first test(...) title below it.
      let title = '';
      for (const l of lines.slice(i, i + 80)) {
        const t = l.match(/\b(?:test|it)(?:\.\w+)?\(\s*([`'"])(.*?)\1/);
        if (t) { title = t[2]; break; }
      }
      ports.push({ file: path.relative(root, file), line: i + 1, name: m[1], type: m[2], version: Number(m[3]), id, title });
    });
  }
};
walk(root);

// 2. Saved tests in the account, every page (limit + cursor).
const server = process.env.AUTONOMOUS_SERVER_URL ?? 'https://autonomous.applitools.com';
const tests = [];
for (let cursor; ;) {
  const q = `limit=100${cursor ? `&cursor_dir=next&cursor_val=${encodeURIComponent(cursor)}` : ''}`;
  const res = await fetch(`${server}/api/testsuite-defs?${q}&apiKey=${encodeURIComponent(key)}`);
  const body = redact(await res.text());
  if (!res.ok) { console.error(`HTTP ${res.status} listing tests: ${body.slice(0, 300)}`); process.exit(1); }
  const page = JSON.parse(body);
  tests.push(...page.items);
  cursor = page.next?.cursor_val;
  if (!cursor || !page.items.length) break;
}
const byId = new Map(tests.map((t) => [t.metadata.id, t]));

ports.forEach((p, i) => {
  p.ref = `P${i + 1}`;
  const saved = byId.get(p.id);
  p.saved = saved?.metadata.version ?? null;
  p.status = !p.id ? 'no id line' : !saved ? 'not in this account' : p.version === p.saved ? 'current' : p.version < p.saved ? `${p.saved - p.version} behind` : 'ahead (?)';
});
const rows = tests
  .map((t, i) => ({
    ref: `A${i + 1}`,
    id: t.metadata.id,
    type: t.resource.type,
    version: t.metadata.version,
    updated: t.metadata.updated_at?.slice(0, 10),
    lastRun: t.resource.last_run_date?.slice(0, 10) ?? '-',
    name: t.resource.name,
    app: t.resource.application_def_name,
    editor: `${server}/applications/${t.resource.application_def_id}/tests/edit/${t.metadata.id}?accountId=${t.metadata.account_id}`,
    portedIn: ports.filter((p) => p.id === t.metadata.id).map((p) => p.ref),
  }))
  .filter((r) => !filter || `${r.name} ${r.app}`.toLowerCase().includes(filter));

if (asJson) { console.log(JSON.stringify({ ports, tests: rows }, null, 2)); process.exit(0); }

const pad = (s, n) => String(s ?? '').padEnd(n);
console.log(`# Ports in this repo (${ports.length})`);
if (!ports.length) console.log('  none (no "Imported from Applitools Autonomous test" header found)');
for (const p of ports) {
  console.log(` ${pad(p.ref, 4)}${pad(`${p.file}:${p.line}`, 40)} ${pad(p.id?.slice(0, 8), 9)} v${pad(p.version, 5)} saved v${pad(p.saved ?? '-', 5)} ${pad(p.status, 20)} ${p.title}`);
}
console.log('');
console.log(`# Autonomous tests in the account (${rows.length}${filter ? ` matching "${filter}"` : ''} of ${tests.length}, newest first)`);
for (const r of rows) {
  console.log(` ${pad(r.ref, 4)}${pad(r.id.slice(0, 8), 9)} ${pad(r.type, 14)} v${pad(r.version, 5)} upd ${r.updated}  run ${pad(r.lastRun, 10)}  ${r.name}  [${r.app}]${r.portedIn.length ? `  <- ${r.portedIn.join(' ')}` : ''}`);
}
console.log('');
console.log('Full ids and editor URLs: --json');
