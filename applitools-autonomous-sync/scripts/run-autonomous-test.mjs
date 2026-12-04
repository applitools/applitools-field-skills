#!/usr/bin/env node
// Run a saved Applitools Autonomous test in Autonomous and report the result of THAT run, or read the
// result of a run that already exists. No dependencies.
//
//   node run-autonomous-test.mjs <editor-url | test-id> [--timeout SEC] [--no-wait] [--out result.json] [--env .env]
//   node run-autonomous-test.mjs --result <run-id | results-url> [--timeout SEC] [--no-wait] [--out result.json] [--env .env]
//
// Routes (undocumented, measured 2026-12-04): POST /api/test/<id>/execute starts a run and returns
// {result:{id,read_token}}; GET /api/result/<run id> reads it. Both take the key only as ?apiKey= (the
// read_token answers 401). A run reads "pending", then "running", then its final status (passed, failed,
// unresolved, ...), about 10-60 s for a short test.
//
// Exit: 0 the run passed; 1 it finished with any other status (or an API error); 2 usage or no key;
// 3 still running when the wait ended (re-read later with --result <run id>).
// Key: $APPLITOOLS_API_KEY, else ./.env (or --env FILE). Error bodies can echo the key, so every
// response is redacted before it is printed or written; the run's read_token is never printed.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const RUNNING = new Set(['pending', 'running', 'queued']);

// <editor url | test id>  ->  test id, or null
export function testIdOf(arg) {
  const s = String(arg ?? '');
  return s.match(/tests\/edit\/([0-9a-f-]{36})/i)?.[1] ?? (new RegExp(`^${ID.source}$`, 'i').test(s) ? s : null);
}
// <results url | run id>  ->  run id, or null. A results URL looks like .../applications/<app>/results/<run>/tests
export function runIdOf(arg) {
  const s = String(arg ?? '');
  return s.match(/results\/([0-9a-f-]{36})/i)?.[1] ?? (new RegExp(`^${ID.source}$`, 'i').test(s) ? s : null);
}
// a missing status counts as still running: the first reads of a new run can come back without one
export const isRunning = (status) => !status || RUNNING.has(String(status).toLowerCase());

// GET /api/result/<id> body -> report lines and exit code
export function summarize(body) {
  const r = body?.result ?? body ?? {};
  const t = r.totals ?? {};
  const v = r.results ?? {};
  const running = isRunning(r.status);
  const frac = (o) => (o && o.total != null ? `${o.passed ?? 0}/${o.total} passed` : 'n/a');
  const lines = [
    `Autonomous run ${r.id ?? '?'}: ${String(r.status ?? 'no status yet').toUpperCase()}${running ? ' (not finished)' : ''}`,
    `  test        ${JSON.stringify(r.tests?.[0]?.name ?? r.name ?? '?')}${r.application ? `  [${r.application}]` : ''}`,
  ];
  if (r.started_at) lines.push(`  started     ${r.started_at}${r.duration != null ? `, took ${Math.round(r.duration / 1000)} s` : ''}`);
  if (r.environments?.length) {
    lines.push(`  browsers    ${r.environments.map((e) => [e.browser ?? e.name, e.device && e.device !== 'Desktop' ? e.device : '', e.viewport].filter(Boolean).join(' ')).join(', ')}`);
  }
  if (t.nlp) lines.push(`  NLP steps   ${frac(t.nlp)}`);
  if (t.checkpoints) lines.push(`  checkpoints ${frac(t.checkpoints)}`);
  if (v.total != null) {
    const parts = ['passed', 'failed', 'unresolved', 'aborted', 'pending'].filter((k) => k === 'passed' || v[k]).map((k) => `${v[k] ?? 0} ${k}`);
    lines.push(`  visual      ${v.total} results across ${r.environments?.length ?? '?'} environments: ${parts.join(', ')}`);
  }
  const issues = r.issues ?? [];
  if (issues.length) {
    lines.push(`  issues (${issues.length}):`);
    for (const i of issues.slice(0, 10)) {
      const p = i.params ?? {};
      const where = Number.isInteger(p.step_index) ? `step ${p.step_index + 1}${(p.scope_path ?? []).length ? ' (inside a called flow)' : ''}: ` : '';
      lines.push(`    - ${where}${p.instruction ? `${JSON.stringify(p.instruction)} ` : ''}${i.code ?? ''}${p.error ? ` ${String(p.error).slice(0, 300)}` : ''}`);
    }
    if (issues.length > 10) lines.push(`    ... ${issues.length - 10} more (--out to save them all)`);
  }
  if (String(r.status).toLowerCase() === 'unresolved') lines.push('  unresolved = the steps ran, and a visual difference waits for review in the dashboard');
  const url = r.planResultsUrl ?? r.tests?.[0]?.testResultsUrl;
  if (url) lines.push(`  results     ${url}`);
  const code = running ? 3 : String(r.status).toLowerCase() === 'passed' ? 0 : 1;
  return { lines, code, running };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
  const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? (args.splice(i, 1), true) : false; };
  const envFile = opt('--env') ?? '.env';
  const out = opt('--out');
  const resultArg = opt('--result');
  const timeout = Number(opt('--timeout') ?? 900);
  const interval = Number(opt('--interval') ?? 5);
  const noWait = flag('--no-wait');
  const usage = 'usage: run-autonomous-test.mjs <editor-url | test-id> | --result <run-id | results-url>  [--timeout SEC] [--no-wait] [--out result.json] [--env .env]';

  let testId = null, runId = null;
  if (resultArg !== undefined) {
    runId = runIdOf(resultArg);
    if (!runId) { console.error(`no run id in: ${resultArg}\n${usage}`); process.exit(2); }
  } else {
    testId = testIdOf(args[0]);
    if (!testId) { console.error(args[0] ? `no test id in: ${args[0]}\n${usage}` : usage); process.exit(2); }
  }

  let key = process.env.APPLITOOLS_API_KEY;
  if (!key && fs.existsSync(envFile)) {
    key = fs.readFileSync(envFile, 'utf8').match(/^\s*APPLITOOLS_API_KEY\s*=\s*["']?([^"'\s#]+)/m)?.[1];
  }
  if (!key) { console.error(`APPLITOOLS_API_KEY not set and not found in ${envFile}`); process.exit(2); }
  const redact = (s) => String(s).split(key).join('REDACTED').replace(/apiKey=[^&"\s]*/g, 'apiKey=REDACTED').replace(/("read_token"\s*:\s*")[^"]*/g, '$1REDACTED');
  const server = process.env.AUTONOMOUS_SERVER_URL ?? 'https://autonomous.applitools.com';
  const api = async (method, route) => {
    const res = await fetch(`${server}/api/${route}?apiKey=${encodeURIComponent(key)}`, method === 'POST'
      ? { method, headers: { 'content-type': 'application/json' }, body: '{}' } : { method });
    return { ok: res.ok, status: res.status, text: redact(await res.text()) };
  };

  if (testId) {
    const r = await api('POST', `test/${testId}/execute`);
    if (!r.ok) { console.error(`HTTP ${r.status} starting a run of test ${testId}: ${r.text.slice(0, 300)}`); process.exit(1); }
    runId = JSON.parse(r.text)?.result?.id;
    if (!runId) { console.error(`run started but the response has no run id: ${r.text.slice(0, 300)}`); process.exit(1); }
    console.log(`# started Autonomous run ${runId} of test ${testId}`);
  }

  const deadline = Date.now() + timeout * 1000;
  let last, lastStatus, errors = 0;
  for (;;) {
    const r = await api('GET', `result/${runId}`);
    if (!r.ok) {
      // a run that was just started can fail a read for a moment; give up after a few in a row
      if (!testId || ++errors >= 4) { console.error(`HTTP ${r.status} reading run ${runId}: ${r.text.slice(0, 300)}`); process.exit(1); }
    } else {
      errors = 0;
      last = JSON.parse(r.text);
      const st = last?.result?.status ?? last?.status;
      if (!isRunning(st) || noWait) break;
      if (st !== lastStatus) console.error(`# ${st}...`);
      lastStatus = st;
    }
    if (Date.now() + interval * 1000 > deadline) break;
    await new Promise((s) => setTimeout(s, interval * 1000));
  }
  if (!last) { console.error(`could not read run ${runId}`); process.exit(1); }
  if (out) fs.writeFileSync(out, JSON.stringify(last, null, 2));
  const { lines, code, running } = summarize(last);
  console.log(lines.join('\n'));
  if (running) console.log(`# still running; read it later with: --result ${runId}`);
  process.exit(code);
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) await main();
