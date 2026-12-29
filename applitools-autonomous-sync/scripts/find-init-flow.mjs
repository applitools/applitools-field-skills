#!/usr/bin/env node
// Find the reusable flow of an app that already loads the probe library, so a test calls that one instead of a new
// copy. Only reads from Autonomous. No dependencies.
//
//   node find-init-flow.mjs <application URL | app id> [--env FILE] [--json]
//   node find-init-flow.mjs <application URL | app id> --plan SPEC --name z_<app>_init_javascript [--open URL] [--env FILE]
//
// --plan, when the app has no such flow: adds the flow function (with the library) to SPEC and shows the plan to
// create it, a dry run. It prints the --apply command, to run only after the user agrees.
//
// Exit: 0 answered (one flow, several, or none), 1 cannot tell or --plan refused, 2 usage error.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { heldLibrary, jsStep, readCode, skillLibrary } from './library-check.mjs';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] ?? '' : undefined; };
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? (args.splice(i, 1), true) : false; };
const envArg = opt('--env'), spec = opt('--plan'), newName = opt('--name'), openUrl = opt('--open');
const asJson = flag('--json');
const usage = (why) => {
  if (why) console.error(why);
  console.error('usage: find-init-flow.mjs <application URL | app id> [--env FILE] [--json]');
  console.error('       find-init-flow.mjs <application URL | app id> --plan SPEC --name z_<app>_init_javascript [--open URL] [--env FILE]');
  process.exit(2);
};
const GUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const appId = args[0]?.match(new RegExp(`applications/(${GUID})`, 'i'))?.[1] ?? args[0]?.match(new RegExp(`^${GUID}$`, 'i'))?.[0];
if (!appId || args.length > 1) usage();
if (spec === undefined ? newName !== undefined || openUrl !== undefined : !spec || !newName) usage('--plan needs a spec file and --name; --name and --open need --plan');
if (spec && asJson) usage('--json does not go with --plan');
if (spec && !/^z_[a-z0-9]{2,4}_init_javascript$/.test(newName)) usage('--name must be z_<2-4 letter app code>_init_javascript, such as z_crm_init_javascript');

const envFile = envArg ?? '.env';
let key = process.env.APPLITOOLS_API_KEY;
if (!key && fs.existsSync(envFile)) key = fs.readFileSync(envFile, 'utf8').match(/^\s*APPLITOOLS_API_KEY\s*=\s*["']?([^"'\s#]+)/m)?.[1];
if (!key) { console.error(`APPLITOOLS_API_KEY not set and not found in ${envFile}`); process.exit(2); }
const redact = (s) => s.split(key).join('REDACTED').replace(/apiKey=[^&"\s]*/g, 'apiKey=REDACTED');
const server = process.env.AUTONOMOUS_SERVER_URL ?? 'https://autonomous.applitools.com';

// One read. Throws an Error whose message says why, with the key removed.
async function get(route) {
  let res, text;
  try {
    res = await fetch(`${server}/api/${route}${route.includes('?') ? '&' : '?'}apiKey=${encodeURIComponent(key)}`);
    text = redact(await res.text());
  } catch (e) { throw new Error(`network error: ${redact(String(e.cause?.code ?? e.message))}`); }
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  try { return JSON.parse(text); } catch { throw new Error('the reply is not JSON'); }
}

const { version: skillVersion } = skillLibrary();
const matches = [], others = [], unreadable = [];

// 1. Every test of the app, every page.
const tests = [];
let listed = true;
try {
  const seen = new Set();
  for (let cursor; ;) {
    const page = await get(`testsuite-defs?application_def_id=${appId}&limit=100${cursor ? `&cursor_dir=next&cursor_val=${encodeURIComponent(cursor)}` : ''}`);
    if (!Array.isArray(page.items)) throw new Error('the reply has no list of tests');
    tests.push(...page.items);
    cursor = page.next?.cursor_val;
    if (!cursor || !page.items.length) break;
    if (seen.has(cursor)) throw new Error('the list repeats a page');
    seen.add(cursor);
  }
} catch (e) { listed = false; unreadable.push({ name: 'the list of tests', id: null, reason: e.message }); }

// 2. The list has no steps, so read each definition, a few at a time.
const holds = (item, def) => {
  const steps = def.resource?.data?.steps;
  if (!Array.isArray(steps)) throw new Error('the definition has no steps');
  const held = steps.map((st) => { const js = st.type === 'nlp' && jsStep(st.instruction); const lib = js && heldLibrary(js.code); return lib && { ...js, ...lib }; });
  const at = held.findIndex(Boolean);
  if (at < 0) return;
  const { version, pre, code } = held[at];
  // the library ends at the first line that is only its closing brackets; anything after it is an overlay
  const end = code.match(/^\}\)\(\);?[ \t]*$/m);
  const callers = (def.resource.parent_testsuites ?? item.resource.parent_testsuites ?? []).length;
  const otherSteps = steps.filter((st, i) => i !== at && !(i === 0 && st.type === 'openpage')).length;
  (otherSteps && !callers ? others : matches).push({
    name: def.resource.name, id: item.metadata.id, version, preStep: pre, overlay: !!end && !!code.slice(end.index + end[0].length).trim(),
    callers, otherSteps, editor: `${server}/applications/${appId}/tests/edit/${item.metadata.id}${item.metadata.account_id ? `?accountId=${item.metadata.account_id}` : ''}`,
  });
};
const queue = tests.filter((t) => t.resource.type === 'custom_test');
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let item; (item = queue.shift());) {
    try { holds(item, await get(`testsuite-defs/${item.metadata.id}`)); } catch (e) {
      unreadable.push({ name: item.resource.name, id: item.metadata.id, reason: e.message });
    }
  }
}));
for (const l of [matches, others, unreadable]) l.sort((a, b) => a.name.localeCompare(b.name));

const decision = !listed ? 'unknown' : matches.length === 1 ? 'use' : matches.length ? 'ask' : unreadable.length ? 'unknown' : 'none';
const exit = decision === 'unknown' ? 1 : 0;
if (asJson) {
  await new Promise((ok) => process.stdout.write(`${JSON.stringify({ decision, matches, others, unreadable, skillVersion }, null, 2)}\n`, ok));
  process.exit(exit);
}

// ---- Report
const s = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const age = (v, callers) => v < skillVersion ? `v${v}, the skill has v${skillVersion}; ${callers ? 'other tests share this flow, so ' : ''}update it only after the user says yes`
  : v > skillVersion ? `v${v}, the skill has v${skillVersion}: the skill's copy is older` : `v${v}, same as the skill`;
const show = (m) => {
  console.log(`  ${m.name}  ${m.id}`);
  console.log(`    library ${age(m.version, m.callers)}`);
  console.log(`    ${m.preStep ? 'before each step' : 'plain step: call it again after each page load'}${m.overlay ? ', with an overlay' : ''}, ${s(m.callers, 'caller')}, ${s(m.otherSteps, 'other step')}`);
};
if (matches.length) {
  console.log(matches.length === 1 ? 'One flow loads the library; use it:' : `${matches.length} flows load the library; ask the user which one:`);
  matches.forEach(show);
}
if (others.length) {
  console.log('These also hold it, but are ordinary tests, not init flows:');
  for (const m of others) console.log(`  ${m.name}  ${m.id}  v${m.version}, a test with ${s(m.otherSteps, 'other step')} and no callers`);
}
if (unreadable.length) {
  console.log('Could not read:');
  for (const u of unreadable) console.log(`  ${u.name}${u.id ? `  ${u.id}` : ''}  ${u.reason}`);
}
if (decision === 'use') {
  const { name } = matches[0];
  const fn = /^[A-Za-z_$][\w$]*$/.test(name) ? name
    : name.replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ?? '').toUpperCase()).replace(/^\d/, '_$&').replace(/^./, (c) => c.toLowerCase()) || 'initFlow';
  console.log(`Call it once, right after login (its function goes in the spec, SKILL.md §6):\n  await ${fn}({ eyes }); // flow: ${name}`);
}
if (decision === 'unknown') console.log('So this cannot tell whether the app has an init flow. Do not create one yet.');
if (decision === 'none' && !spec) {
  console.log('No flow of this app loads the library. To plan one (writes the spec only, nothing in Autonomous):');
  console.log(`  node find-init-flow.mjs ${appId} --plan <spec> --name z_<app>_init_javascript --open <start URL>`);
}
if (!spec) process.exit(exit);

// ---- --plan
const refuse = (why) => { console.error(`\nnot planned: ${why}`); process.exit(1); };
if (decision === 'unknown') refuse('some tests could not be read, so a flow may exist already');
if (decision !== 'none') refuse(`the app already has ${matches.map((m) => `"${m.name}"`).join(', ')}; use ${matches.length === 1 ? 'that flow' : 'the one the user picks'}`);
if (tests.some((t) => t.resource.name === newName)) refuse(`the app already has a test named "${newName}", which does not hold the library; fill and push that one (SKILL.md §4a)`);

const here = path.dirname(fileURLToPath(import.meta.url)), probe = path.join(here, '../probe');
const before = fs.existsSync(spec) ? fs.readFileSync(spec, 'utf8') : '';
if (new RegExp(`\\bfunction\\s+${newName}\\s*\\(`).test(readCode(before).code)) console.log(`\n${spec} already has ${newName}; left as it is`);
else {
  // The template's init function with the comment above it, renamed and filled with the library.
  const lines = fs.readFileSync(path.join(probe, 'flow-template.mjs'), 'utf8').split('\n');
  let from = lines.findIndex((l) => l.startsWith('async function z_app_init_javascript('));
  const to = lines.indexOf('}', from);
  while (lines[from - 1].startsWith('//')) from--;
  const text = lines.slice(from, to + 1).join('\n').replaceAll('z_app_init_javascript', newName).replace(/ Rename it everywhere.*$/m, '');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'init-flow-'));
  try {
    const file = path.join(dir, 'flow.mjs');
    fs.writeFileSync(file, `${text}\n`);
    const r = spawnSync(process.execPath, [path.join(probe, 'embed.mjs'), file], { encoding: 'utf8' });
    if (r.status !== 0) refuse(`embed.mjs failed: ${r.stderr}`);
    const filled = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(spec, before ? `${before}${before.endsWith('\n') ? '' : '\n'}\n${filled}` : filled);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(`\nadded ${newName} with the library v${skillVersion} to ${spec}`);
}

const cmd = [path.join(here, 'diff-autonomous-test.mjs'), appId, spec, '--create', '--flow', newName, '--name', newName,
  ...(openUrl ? ['--open', openUrl] : []), ...(envArg ? ['--env', envArg] : [])];
// Its output goes to a file: a pipe would lose everything after the first 64 KB when the script exits.
const planDir = fs.mkdtempSync(path.join(os.tmpdir(), 'init-flow-')), planFile = path.join(planDir, 'plan.txt');
const fd = fs.openSync(planFile, 'w');
const plan = spawnSync(process.execPath, cmd, { stdio: ['ignore', fd, fd] });
fs.closeSync(fd);
const out = redact(fs.readFileSync(planFile, 'utf8'));
fs.rmSync(planDir, { recursive: true, force: true });
// The library is one step of thousands of lines: show its first line and its size.
console.log(out.split('\n').map((l) => {
  const m = l.length > 1000 && l.match(/^(.*?\bnlp\s+)(.*?)⏎/);
  return m ? `${m[1]}${m[2]} … (${l.length - m[1].length} characters)` : l;
}).join('\n'));
if (plan.status !== 0) refuse(`the plan above did not pass (exit ${plan.status})`);
if (!/window\.__ap = \{ v: \d+/.test(out)) refuse(`${newName} in ${spec} does not hold the library; run: node "${path.join(probe, 'embed.mjs')}" "${spec}"`);
const quote = (x) => (/^[\w./:@%+=-]+$/.test(x) ? x : `'${x.replace(/'/g, "'\\''")}'`);
console.log(`Show this plan to the user. Create the flow only after the user agrees:\nnode ${cmd.map(quote).join(' ')} --apply`);
