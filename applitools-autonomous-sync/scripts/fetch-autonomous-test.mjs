#!/usr/bin/env node
// Fetch an Applitools Autonomous test definition (steps, checkpoints, parameters,
// variables) and print it as a numbered step table. No dependencies.
//
//   node fetch-autonomous-test.mjs <editor-url | test-id> [--out def.json] [--env .env]
//
// Key: $APPLITOOLS_API_KEY, else read from ./.env (or --env FILE). The API only takes the
// key as a query string, and error bodies echo the full URL -- so every response is
// redacted before it is written or printed.
import fs from 'node:fs';
import { renderHeader, renderSteps } from './steps-table.mjs';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const out = opt('--out');
const envFile = opt('--env') ?? '.env';
const target = args[0];
if (!target) {
  console.error('usage: fetch-autonomous-test.mjs <editor-url | test-id> [--out def.json] [--env .env]');
  process.exit(2);
}

// Editor URLs look like .../applications/<appId>/tests/edit/<testId>?accountId=...
const testId = target.match(/tests\/edit\/([0-9a-f-]{36})/i)?.[1] ?? target.match(/^[0-9a-f-]{36}$/i)?.[0];
if (!testId) { console.error(`no test id in: ${target}`); process.exit(2); }

let key = process.env.APPLITOOLS_API_KEY;
if (!key && fs.existsSync(envFile)) {
  key = fs.readFileSync(envFile, 'utf8').match(/^\s*APPLITOOLS_API_KEY\s*=\s*["']?([^"'\s#]+)/m)?.[1];
}
if (!key) { console.error(`APPLITOOLS_API_KEY not set and not found in ${envFile}`); process.exit(2); }

const server = process.env.AUTONOMOUS_SERVER_URL ?? 'https://autonomous.applitools.com';
const res = await fetch(`${server}/api/testsuite-defs/${testId}?apiKey=${encodeURIComponent(key)}`);
const body = (await res.text()).split(key).join('REDACTED').replace(/apiKey=[^&"\s]*/g, 'apiKey=REDACTED');
if (!res.ok) {
  console.error(`HTTP ${res.status} for test ${testId}: ${body.slice(0, 300)}`);
  process.exit(1);
}
if (out) fs.writeFileSync(out, body);

const def = JSON.parse(body);
console.log(renderHeader(def, server).join('\n'));
console.log('');
let lines;
try { lines = renderSteps(def); } catch (e) {
  console.error(`test type ${def.resource.type}: no step table (${e.message}); inspect the --out JSON by hand`);
  process.exit(1);
}
console.log(lines.join('\n'));
