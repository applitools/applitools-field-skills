#!/usr/bin/env node
// Diff a saved Autonomous test against its Playwright port, step by step. It compares what
// exists right now on both sides. Each saved version it fetches is also kept as a snapshot
// (~/.cache/applitools-autonomous-sync, or $AUTONOMOUS_SYNC_CACHE): the API serves only the
// latest version, and a push needs the version the spec was synced to as its merge base.
// No dependencies.
//
//   node diff-autonomous-test.mjs <editor-url | test-id | def.json> <spec.js> [--test REGEX] [--env .env]
//   node diff-autonomous-test.mjs <editor-url | test-id> <spec.js> --push [--apply] [--delete] [--force]
//   node diff-autonomous-test.mjs <application URL | app id> <spec.js> --create --name "<name>" [--open URL] [--like <test-id>] [--apply]
//   any form + --flow FUNCTION: read `async function FUNCTION(…)` (a reusable flow) instead of a test
//   --push / --create + --no-library-check: skip the check below
//
// Before a push, library-check.mjs looks for steps that call a probe library function (find_element, …) with no
// earlier step or flow that loads the library. It stops the push, dry run included; with --flow it only warns.
//
// --push also goes the other way: it turns the spec's side of the diff into a PATCH of the
// saved test (dry run unless --apply). See "Push" below.
//
// Autonomous side: openpage / nlp / checkpoint steps (fetched via fetch-autonomous-test.mjs,
// so the same key handling and redaction apply; or a def.json saved with its --out).
// Spec side: the test whose title matches --test (default /eyes\.run/), reading, in order,
//   page.goto(`…${version}…`)          -> openpage  …{version}…
//   eyes.run('…')                       -> nlp       (template ${x} compares as {x})
//   eyes.run(js('<label>', `code`))      -> nlp       "execute javascript\n// <label>\n<code>" (autonomous-js.mjs)
//   eyes.check('name', {fully, matchLevel})  -> checkpoint
//   <call>  // flow: <saved name> [navigation,visual,assertions]  -> call-program step (run "<name>")
// Markers keep deliberate translations from showing as drift:
//   <any line>   // autonomous: <original instruction>   the line stands for that saved step
//   // autonomous: <original instruction>                 (alone) a saved step with no code
//   <any line>   // port-only                             not a saved step; ignored
//   // port-only                                          (alone) the next code line is ignored
// Everything else (expect, page.reload() without a marker, locators) is ignored.
//
// Exit: 0 in sync, 1 drift, 2 usage/fetch error.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { js } from './autonomous-js.mjs';
import { checkSteps, readCode } from './library-check.mjs';

// The plan can hold a 250 KB library step. Written to a pipe without blocking (macOS), process.exit() would drop the
// lines after it, warnings included.
process.stdout._handle?.setBlocking?.(true);

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const testRe = new RegExp(opt('--test') ?? 'eyes\\.run');
const flowFn = opt('--flow'); // read `async function <name>(…) {…}` (a reusable flow) instead of a test
const newName = opt('--name'), openUrl = opt('--open'), likeId = opt('--like');
const envFile = opt('--env');
const flag = (name) => { const i = args.indexOf(name); if (i >= 0) args.splice(i, 1); return i >= 0; };
const create = flag('--create');
const push = flag('--push') || create, apply = flag('--apply'), del = flag('--delete'), force = flag('--force');
const noLibraryCheck = flag('--no-library-check');
const [target, specPath] = args;
if (!target || !specPath || (create && !newName)) {
  console.error('usage: diff-autonomous-test.mjs <editor-url | test-id | def.json> <spec.js> [--test REGEX | --flow FUNCTION] [--env .env]');
  console.error('       diff-autonomous-test.mjs <application URL | app id> <spec.js> --create --name "<test name>" [--test REGEX | --flow FUNCTION] [--open URL] [--like <test-id>] [--apply]');
  console.error('       --push / --create also take --no-library-check (the function called is the page\'s own)');
  process.exit(2);
}

// Key + server for the REST calls this script makes itself (--create, --apply, flow lookup).
const server = process.env.AUTONOMOUS_SERVER_URL ?? 'https://autonomous.applitools.com';
function apiKey() {
  let k = process.env.APPLITOOLS_API_KEY;
  const ef = envFile ?? '.env';
  if (!k && fs.existsSync(ef)) k = fs.readFileSync(ef, 'utf8').match(/^\s*APPLITOOLS_API_KEY\s*=\s*["']?([^"'\s#]+)/m)?.[1];
  if (!k) { console.error(`APPLITOOLS_API_KEY not set and not found in ${ef}`); process.exit(2); }
  return k;
}
const redact = (text, k) => text.split(k).join('REDACTED').replace(/apiKey=[^&"\s]*/g, 'apiKey=REDACTED');
async function api(method, route, body, { soft = false } = {}) {
  const k = apiKey();
  const sep = route.includes('?') ? '&' : '?';
  const res = await fetch(`${server}/api/${route}${sep}apiKey=${encodeURIComponent(k)}`, {
    method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body),
  });
  const text = redact(await res.text(), k);
  if (!res.ok && soft) return { failed: res.status, text };
  if (!res.ok) { console.error(`${method} ${route.split('?')[0]} failed, HTTP ${res.status}: ${text.slice(0, 300)}`); process.exit(1); }
  return JSON.parse(text);
}
const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// ---- Autonomous side ------------------------------------------------------------------
let defPath = target;
let def;
if (create) {
  // A new test: diff against an empty one, so every spec step is an insert. The app comes from
  // an application URL (…/applications/<id>/…) or a bare app id.
  const appId = (target.match(/applications\/([0-9a-f-]{36})/i) ?? target.match(GUID))?.[0]?.replace(/^applications\//, '');
  if (!appId) { console.error('--create needs an application URL or app id'); process.exit(2); }
  const siblings = (await api('GET', `testsuite-defs?application_def_id=${appId}`)).items ?? [];
  if (siblings.some((s) => s.resource.name === newName)) {
    console.error(`refusing to create: the app already has a test named "${newName}". Push to it instead (--push with its id).`);
    process.exit(1);
  }
  // Environments: copied from --like, else from the app's most recently updated test.
  const like = likeId ?? [...siblings].sort((a, b) => (b.metadata.updated_at > a.metadata.updated_at ? 1 : -1))[0]?.metadata.id;
  const likeDef = like ? await api('GET', `testsuite-defs/${like}`) : null;
  const drs = likeDef?.resource.data.defaultRunSettings ?? { concurrency: 0, parameter_values: {}, environment_def_ids: [] };
  if (likeDef) console.log(`# run settings (environments) copied from "${likeDef.resource.name}" ${like}`);
  def = { metadata: { id: null, version: 0 }, resource: { name: newName, type: 'custom_test', application_def_id: appId,
    data: { steps: [], match_level: 'Strict', capture_type: 'FullPage', defaultRunSettings: { ...drs, parameter_values: {} } } } };
} else if (!/\.json$/i.test(target)) {
  defPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'autodiff-')), 'def.json');
  const fetcher = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fetch-autonomous-test.mjs');
  try {
    execFileSync('node', [fetcher, target, '--out', defPath, ...(envFile ? ['--env', envFile] : [])], { stdio: ['ignore', 'ignore', 'inherit'] });
  } catch { process.exit(2); }
}
def ??= JSON.parse(fs.readFileSync(defPath, 'utf8'));
const d = def.resource.data;

// Snapshots of saved versions, one file per test and version (a version's content never changes).
const snapDir = process.env.AUTONOMOUS_SYNC_CACHE ?? path.join(os.homedir(), '.cache', 'applitools-autonomous-sync');
const snapPath = (v) => path.join(snapDir, `${def.metadata.id}.v${v}.json`);
const keepSnapshot = (x) => {
  try { fs.mkdirSync(snapDir, { recursive: true }); fs.writeFileSync(path.join(snapDir, `${x.metadata.id}.v${x.metadata.version}.json`), JSON.stringify(x)); } catch { /* a cache, never fatal */ }
};
if (!create && !/\.json$/i.test(target)) keepSnapshot(def);
if (!Array.isArray(d.steps)) {
  console.error(`test type ${def.resource.type} has no steps[]; this diff only reads custom (step) tests. For a url_list_test see SKILL.md §5.`);
  process.exit(2);
}
const auto = d.steps.map((s, i) => {
  const at = `A${i + 1}`;
  if (s.type === 'checkpoint') {
    return { at, kind: 'check', text: s.name, match: s.match_level ?? d.match_level, fully: (s.capture_type ?? d.capture_type) === 'FullPage',
      region: s.capture_type === 'FullSelector' ? s.region_options?.selector : undefined };
  }
  if (s.type === 'openpage') return { at, kind: 'open', text: s.page };
  if (s.type !== 'nlp') return { at, kind: 'other', text: `${s.type}${s.instruction ? ' ' + s.instruction : ''}`, stepType: s.type };
  // A reusable flow call: nlp, subtype "call program", instruction `run "<flow name>"`,
  // props.testsuite_def_id = the called test, plus three run_* toggles (see flowOpts).
  if (s.subtype === 'call program') return { at, kind: 'flow', text: s.instruction.match(/^run\s+"(.*)"\s*$/)?.[1] ?? s.instruction, opts: flowOpts(s.props) };
  return { at, kind: 'nlp', text: s.instruction };
});
// The three toggles of a flow call, as the short words a `// flow:` tag uses.
function flowOpts(p = {}) {
  return ['navigation', 'visual', 'assertions'].filter((w, k) => p[['run_initial_navigation', 'run_visual_assertions', 'run_non_visual_assertions'][k]]).join(',');
}
// In a --flow (reusable flow) read, the saved flow test starts with its own openpage. A call
// skips it unless run_initial_navigation is on, and the spec function starts after it, so it is
// left out of the comparison and kept on a push.
const flowLead = flowFn && !create && d.steps[0]?.type === 'openpage' ? 1 : 0;
if (flowLead) auto.shift();
const unknownSteps = auto.filter((a) => a.kind === 'other');
// Saved conditionals are structured: the `if` step has subtype "condition", condition_type
// "if"; `else` has condition_type "else" and props.root_if_step_id; each branch step has
// props.parent_step_id. A push keeps those fields (it edits clones of the saved steps), never
// deletes a step inside a conditional, and refuses to insert a step inside one.
const condSpans = [];
d.steps.forEach((st, i) => {
  if (st.condition_type !== 'if') return;
  const ids = new Set([st.id]);
  d.steps.forEach((x) => { if (x.props?.root_if_step_id === st.id) ids.add(x.id); });
  let end = i;
  d.steps.forEach((x, k) => { if (ids.has(x.id) || ids.has(x.props?.parent_step_id)) end = Math.max(end, k); });
  condSpans.push({ start: i, end });
});
// Only subtype "condition" marks a conditional step: a call-program step also has a subtype.
const structured = (st) => st.subtype === 'condition' || st.condition_type || st.props?.parent_step_id || st.props?.root_if_step_id;
const inCond = (i) => structured(d.steps[i]) || condSpans.some((c) => i >= c.start && i <= c.end);

// ---- Spec side ------------------------------------------------------------------------
const src = fs.readFileSync(specPath, 'utf8');

// Read a JS string literal starting at src[i] (a quote char). Returns [value, endIndex, subs]:
// subs = the trimmed expressions of the template `${…}` it substituted (as {…}), in order.
function readString(s, i) {
  const q = s[i];
  let out = '';
  const subs = [];
  let j = i + 1;
  while (j < s.length && s[j] !== q) {
    if (s[j] === '\\') {
      // JS escapes, so '\n' in a spec reaches Autonomous as a newline, not the letter n.
      const c = s[j + 1];
      if (c === '\r' || c === '\n') { j += c === '\r' && s[j + 2] === '\n' ? 3 : 2; continue; } // line continuation
      if (c === 'u' && s[j + 2] === '{') { const k = s.indexOf('}', j); out += String.fromCodePoint(parseInt(s.slice(j + 3, k), 16)); j = k + 1; continue; }
      if (c === 'u') { out += String.fromCharCode(parseInt(s.slice(j + 2, j + 6), 16)); j += 6; continue; }
      if (c === 'x') { out += String.fromCharCode(parseInt(s.slice(j + 2, j + 4), 16)); j += 4; continue; }
      out += { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' }[c] ?? c;
      j += 2;
      continue;
    }
    if (q === '`' && s[j] === '$' && s[j + 1] === '{') {
      let depth = 1, k = j + 2;
      while (k < s.length && depth) { if (s[k] === '{') depth++; else if (s[k] === '}') depth--; k++; }
      subs.push(s.slice(j + 2, k - 1).trim());
      out += `{${subs[subs.length - 1]}}`;
      j = k;
      continue;
    }
    // A template literal reads CRLF and a lone CR as LF (JS semantics), so a CRLF checkout
    // diffs and pushes the same text as an LF one.
    if (q === '`' && s[j] === '\r') { out += '\n'; j += s[j + 1] === '\n' ? 2 : 1; continue; }
    out += s[j++];
  }
  return [out, j + 1, subs];
}

// Split a line into [code, trailing // comment], ignoring // inside string literals.
function splitComment(line) {
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'" || c === '"' || c === '`') { i = readString(line, i)[1] - 1; continue; }
    if (c === '/' && line[i + 1] === '/') return [line.slice(0, i), line.slice(i).trim()];
  }
  return [line, ''];
}

// Find the test body: test(`title`, async (...) => { ... }) with a matching title.
// With --flow NAME: the body of `[export] [async] function NAME(…) {…}` (a reusable flow).
function findTestBody(flowFn) {
  const re = flowFn ? new RegExp(`\\bfunction\\s+${flowFn}\\s*\\(`, 'g') : /\btest(?:\.only)?\(\s*(['"`])/g;
  let m;
  while ((m = re.exec(src))) {
    let title, i;
    if (flowFn) {
      // Skip the parameter list (it may hold `{ page, eyes }`) to reach the body's '{'.
      let depth = 0, k = m.index + m[0].length - 1;
      for (; k < src.length; k++) { if (src[k] === '(') depth++; else if (src[k] === ')' && --depth === 0) break; }
      title = `function ${flowFn}`;
      i = src.indexOf('{', k);
    } else {
      let after;
      [title, after] = readString(src, m.index + m[0].length - 1);
      if (!testRe.test(title)) continue;
      i = src.indexOf('=>', after);
      i = src.indexOf('{', i);
    }
    const start = i;
    let depth = 0;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "'" || c === '"' || c === '`') { i = readString(src, i)[1] - 1; continue; }
      if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); continue; }
      if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 1; continue; }
      if (c === '{') depth++;
      else if (c === '}' && --depth === 0) break;
    }
    return { title, startLine: src.slice(0, start).split('\n').length, declLine: src.slice(0, m.index).split('\n').length - 1, body: src.slice(start, i + 1) };
  }
  return null;
}

const t = findTestBody(flowFn);
if (!t) { console.error(flowFn ? `no function ${flowFn} in ${specPath}` : `no test title matching ${testRe} in ${specPath}`); process.exit(2); }

// ---- Read the test body: steps, plus constructs Autonomous cannot hold -----------------
// One scanner reads the whole body (not line by line), so a call wrapped over several lines
// (Prettier) reads the same as one on a single line. It yields:
//   spec[]         page.goto -> open, eyes.run -> nlp, eyes.check -> check, in order, plus
//                  own-line `// autonomous:` markers (a saved step with no code).
//   unsupported[]  calls Autonomous cannot hold. A saved test is a flat list of openpage /
//                  nlp / checkpoint steps (an if/else is saved as consecutive nlp sentences,
//                  written in the editor), so a step call inside if/else, a loop, switch, try,
//                  a callback or function, behind ?: && || ??, inside another call's arguments
//                  (Promise.all), or whose text is not one plain string literal, would be
//                  flattened or garbled by a push. --push is refused while any remain.
// A call tagged `// port-only` (on any line it spans, or an own-line tag before it) is not a
// saved step: skipped by both. `test.step(..., async () => { ... })` runs in order, so it is
// transparent. Only the test body is read: a helper function elsewhere that calls eyes.run is
// not seen (SKILL.md §4a says so).
const CONTROL = /^(?:if|else|for|while|do|switch|try|catch|finally)\b/;
// ${name} for a saved parameter (e.g. ${version}) is the same {name} Autonomous resolves.
// A parameter with no default value appears only in signature.parameters (names, or objects).
const PARAMS = new Set([...Object.keys(d.defaultRunSettings?.parameter_values ?? {}),
  ...(d.signature?.parameters ?? []).map((p) => (typeof p === 'string' ? p : p?.name)).filter(Boolean),
  ...(def.resource.parameter_defs ?? []).map((p) => p?.name).filter(Boolean)]);
const STEP_CALL = /^((?:[A-Za-z_$][\w$]*\??\.)*)(page\??\.goto|eyes\??\.run|eyes\??\.check)(?:\s|\/\*[\s\S]*?\*\/)*\(/;
const body = t.body;
const lines = body.split('\n');
const comments = lines.map((l) => splitComment(l));
const lineStarts = [0];
for (let i = 0; i < body.length; i++) if (body[i] === '\n') lineStarts.push(i + 1);
const lineOf = (pos) => { let lo = 0, hi = lineStarts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= pos) lo = mid; else hi = mid - 1; } return lo; };
const atOf = (ln) => `S${t.startLine + ln}`;
const isPortOnly = (c) => /^\/\/\s*port-only\b/.test(c);
const markerOf = (c) => c.match(/^\/\/\s*autonomous:\s*(.+?)\s*$/)?.[1];
// `// flow: <saved flow test name> [navigation,visual,assertions]` on the line that calls a
// reusable-flow function: that line is one call-program step. The [...] list names which run_*
// toggles are on (none = all off, the editor's default).
const flowTagOf = (c) => {
  const m = c.match(/^\/\/\s*flow:\s*(.+?)\s*(?:\[([^\]]*)\])?\s*$/);
  return m && { name: m[1], opts: (m[2] ?? '').split(',').map((x) => x.trim()).filter(Boolean).sort((a, b) => ['navigation', 'visual', 'assertions'].indexOf(a) - ['navigation', 'visual', 'assertions'].indexOf(b)).join(',') };
};

// A saved conditional is a real block in the spec: Playwright evaluates the condition, and the
// `{` line carries the saved if-step's wording, the way `// flow:` marks a call step:
//   if (await page.getByText('Out of Stock').isVisible()) { // condition: if the "Out of Stock" text is visible
//     await eyes.run('click the "Ship to Home" button');   <- branch step (props.parent_step_id)
//   } else {                                               <- else-step (props.root_if_step_id)
//     await eyes.run('click "Discard"');                   <- branch step of the else
//   }
const condTagOf = (c) => c.match(/^\/\/\s*condition:\s*(.+?)\s*$/)?.[1];
const spec = [], unsupported = [];
const skipLines = new Set(); // an own-line `// port-only` skips the calls on the next code line
lines.forEach((l, ln) => {
  const [code, comment] = comments[ln];
  const flow = flowTagOf(comment);
  if (flow) {
    if (!code.trim()) unsupported.push({ at: atOf(ln), why: '`// flow:` tag on a line with no call; put it on the line that calls the flow function', code: comment });
    else spec.push({ ln, at: atOf(ln), kind: 'flow', text: flow.name, opts: flow.opts });
    return;
  }
  if (code.trim()) return;
  if (isPortOnly(comment)) {
    let n = ln + 1;
    while (n < lines.length && !comments[n][0].trim()) n++;
    skipLines.add(n);
  } else if (markerOf(comment)) spec.push({ ln, at: atOf(ln), kind: 'nlp', text: markerOf(comment), marked: true, own: true });
});

// Skip a string, comment or regex at body[i]; returns the index after it, or -1 if none.
function skipToken(i, prevSig) {
  const c = body[i];
  if (c === "'" || c === '"' || c === '`') return readString(body, i)[1];
  if (c === '/' && body[i + 1] === '/') { const e = body.indexOf('\n', i); return e < 0 ? body.length : e; }
  if (c === '/' && body[i + 1] === '*') { const e = body.indexOf('*/', i + 2); return e < 0 ? body.length : e + 2; }
  if (c === '/' && (prevSig === '' || /[(,=:[!&|?{};+\-*%<>~^]$/.test(prevSig) || /\b(?:return|typeof|case)$/.test(prevSig))) {
    let j = i + 1, cls = false;
    for (; j < body.length && body[j] !== '\n'; j++) {
      if (body[j] === '\\') { j++; continue; }
      if (body[j] === '[') cls = true; else if (body[j] === ']') cls = false;
      else if (body[j] === '/' && !cls) break;
    }
    j++;
    while (/[a-z]/i.test(body[j] ?? '')) j++;
    return j;
  }
  return -1;
}

// Index of the ')' that closes the '(' at body[open].
function closeParen(open) {
  let depth = 0, sig = '(';
  for (let i = open; i < body.length; i++) {
    const e = skipToken(i, sig);
    if (e >= 0) { i = e - 1; sig = 'x'; continue; }
    const c = body[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if ((c === ')' || c === ']' || c === '}') && --depth === 0) return i;
    if (!/\s/.test(c)) sig = c;
  }
  return body.length;
}

// A control header still waiting for its body: `if (x)`, `} else`, `for (...)`, `do`.
function awaitingBody(s) {
  s = s.replace(/^\}\s*/, '').replace(/^[A-Za-z_$][\w$]*\s*:\s*(?=[a-z])/, '');
  if (/^(?:else|do|try|finally)$/.test(s)) return true;
  const m = s.match(/^(?:else\s+)?(?:if|for|while|switch|catch)\s*\(/);
  if (!m) return false;
  let depth = 0;
  for (let i = m[0].length - 1; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')' && --depth === 0) return i === s.length - 1;
  }
  return true; // header parens still open
}

const usedMarkerLines = new Set();
const blocks = []; // { kind, paren, stmt, expr, cond } per open '{'
let lastClosed = null;
const inBranch = () => blocks.some((b) => b.cond);
let paren = 0, stmt = '';
const prevSig = () => stmt.trimEnd();
for (let i = 0; i < body.length; i++) {
  const c = body[i];
  const e = skipToken(i, prevSig());
  if (e >= 0) {
    if (c === "'" || c === '"' || c === '`') stmt += '""';
    else if (c === '/' && body[i + 1] !== '/' && body[i + 1] !== '*') stmt += '/re/';
    i = e - 1;
    continue;
  }
  const call = /[\w$.]/.test(body[i - 1] ?? '') ? null : body.slice(i, i + 200).match(STEP_CALL);
  if (call) {
    const open = i + call[0].length - 1, close = closeParen(open);
    const ln = lineOf(i), lnEnd = lineOf(close);
    const spanned = comments.slice(ln, lnEnd + 1).map((x) => x[1]);
    if (skipLines.has(ln) || spanned.some(isPortOnly)) { stmt += 'CALL()'; i = close; continue; }
    // A marker belongs to one call: the first marker line in its span not already used by an
    // earlier call on the same line. An own-line marker inside a wrapped call is that call's.
    const mIdx = spanned.findIndex((c, k) => markerOf(c) && !usedMarkerLines.has(ln + k));
    const marker = mIdx >= 0 ? markerOf(spanned[mIdx]) : undefined;
    if (mIdx >= 0) usedMarkerLines.add(ln + mIdx);
    for (let k = spec.length - 1; k >= 0; k--) if (spec[k].own && spec[k].ln >= ln && spec[k].ln <= lnEnd) spec.splice(k, 1);
    const fn = call[2].replace('?', '');
    const kind = fn === 'eyes.check' ? 'check' : fn === 'page.goto' ? 'open' : 'nlp';
    const args = body.slice(open + 1, close);
    // First argument: one plain string literal, nothing else before the next top-level ',' or ')'.
    const a0 = args.search(/\S/);
    let text = null, rest = '', interpolated = false, jsWhy = null;
    if (a0 >= 0 && /['"`]/.test(args[a0])) {
      const [val, end, subs] = readString(args, a0);
      const tail = args.slice(end);
      if (/^\s*(?:,|$)/.test(tail)) { text = val; rest = tail.replace(/^\s*,/, ''); interpolated = subs.some((x) => !PARAMS.has(x)); }
    } else if (a0 >= 0 && /^js\s*\(/.test(args.slice(a0))) {
      // eyes.run(js('<label>', `code`)): a labelled JavaScript step. Both arguments must be one
      // plain string literal each; the text is what js() returns, the same string the spec sends.
      const jo = open + 1 + a0 + args.slice(a0).indexOf('('), jc = closeParen(jo);
      const inner = body.slice(jo + 1, jc), lits = [], subs = [];
      let p = 0, ok = true;
      const ws = () => { while (p < inner.length && /\s/.test(inner[p])) p++; };
      for (;;) {
        ws();
        if (p >= inner.length) break;
        if (!/['"`]/.test(inner[p])) { ok = false; break; }
        const [v, e, sb] = readString(inner, p);
        lits.push(v); subs.push(...sb); p = e; ws();
        if (p >= inner.length) break;
        if (inner[p] !== ',') { ok = false; break; }
        p++;
      }
      const tail = body.slice(jc + 1, close);
      if (/^\s*(?:,|$)/.test(tail)) {
        if (!ok || lits.length !== 2) jsWhy = 'js() arguments must be plain string literals';
        else {
          try { text = js(...lits); } catch (err) { jsWhy = err.message; }
          rest = tail.replace(/^\s*,/, '');
          interpolated = subs.some((x) => !PARAMS.has(x));
        }
      }
    }
    const why = [];
    const ctl = blocks.map((b) => b.kind).filter(Boolean).pop();
    if (ctl) why.push(ctl === 'callback' ? 'inside a callback or function' : `inside ${ctl}`);
    const pre = stmt.trim().replace(/^\}\s*/, '').replace(/^[A-Za-z_$][\w$]*\s*:\s*(?=[a-z])/, '');
    if (CONTROL.test(pre)) why.push(`braceless ${pre.split(/[\s(]/)[0]}`);
    else if (/\?(?![.?])|&&|\|\||\?\?/.test(pre) || /^[:?]/.test(pre)) why.push('conditional expression (?: && || ??)');
    else if (/=>\s*(?:await)?$/.test(pre)) why.push('inside an arrow callback');
    if (paren > 0) why.push("inside another call's arguments (e.g. Promise.all)");
    else if (/,/.test(pre)) why.push('inside a comma expression');
    if (text === null && !marker) why.push(jsWhy ?? 'step text is not one plain string literal');
    else if (interpolated && !marker) why.push('step text interpolates ${…} that is not a saved parameter; Autonomous would read it as one');
    if (why.length) unsupported.push({ at: atOf(ln), why: why.join(', '), code: lines[ln].trim().slice(0, 90) });
    let plain;
    if (kind === 'check') {
      // Options are read only from an inline object literal with no spread. A variable
      // (`eyes.check(name, FULL)`) or `...spread` is unknown: compared by name only, and a
      // push keeps the saved match level and capture type.
      const literal = !rest.trim() || (/^\s*\{/.test(rest) && !/\.\.\./.test(rest));
      const match = literal ? rest.match(/matchLevel:\s*['"`](\w+)/)?.[1] : undefined;
      const fl = literal ? rest.match(/\bfully:\s*(true|false)\b/)?.[1] : undefined;
      // fully / matchLevel given but not as literals: unknown, so a push keeps the saved value.
      // `region: '<css>'` (a literal string) is a region checkpoint: capture_type FullSelector + region_options.
      const region = literal ? rest.match(/\bregion:\s*(['"`])([^'"`]+)\1/)?.[2] : undefined;
      plain = { ln, at: atOf(ln), kind, text: text ?? '<not a literal>', match, fully: fl === 'true', region,
        fullyKnown: literal && (fl !== undefined || !/\bfully\b/.test(rest)), optsUnknown: !literal };
    } else plain = { ln, at: atOf(ln), kind, text: text ?? '<not a literal>', branch: inBranch() };
    if (marker) {
      // A tagged checkpoint is compared by name, but its literal `region:` / matchLevel still identify it
      // when the server has renamed it (the tag is then stale), so keep them for the region pairing.
      // `plain` is the step the code itself sends: --create has no saved step for the tag to stand
      // for, so it creates that one (e.g. a `type secret` step the server will store as ***).
      spec.push({ ln, at: atOf(ln), kind, text: marker, marked: true, plain: text === null ? undefined : plain,
        region: plain.region, match: plain.match });
    } else spec.push(plain);
    stmt += 'CALL()';
    i = close;
    continue;
  }
  if (c === '(' || c === '[') { paren++; stmt += c; continue; }
  if (c === ')' || c === ']') { paren = Math.max(0, paren - 1); stmt += c; continue; }
  if (c === '{') {
    const h = stmt.trim().replace(/^\}\s*/, '').replace(/^[A-Za-z_$][\w$]*\s*:\s*(?=[a-z])/, '');
    let kind = null, cond = null;
    if (blocks.length === 0) kind = null; // the test body itself
    else if (/^await\s+test\.step\(/.test(h) && /=>\s*$/.test(h)) kind = null; // awaited: runs in order
    else if (paren === 0 && /^if\s*\(/.test(h) && /\)\s*$/.test(h) && condTagOf(comments[lineOf(i)][1])) cond = 'if';
    else if (h === 'else' && lastClosed?.cond === 'if') cond = 'else';
    else if (CONTROL.test(h)) kind = h.split(/[\s({]/)[0];
    else if (/=>\s*$/.test(h) || /\bfunction\b/.test(h) || /\)\s*$/.test(h)) kind = 'callback';
    else kind = null; // object literal or bare block: inherits the enclosing context
    // An object literal or callback opened inside parentheses or after an operator is part of
    // an expression: closing it must give back the statement around it (e.g. an if header).
    const expr = paren > 0 || /(?:[(\[,?:=+\-*%&|!<>]|=>|\breturn)\s*$/.test(stmt.trim());
    if (cond === 'if') spec.push({ ln: lineOf(i), at: atOf(lineOf(i)), kind: 'nlp', text: condTagOf(comments[lineOf(i)][1]), cond, branch: inBranch() });
    if (cond === 'else') spec.push({ ln: lineOf(i), at: atOf(lineOf(i)), kind: 'nlp', text: 'else', cond, branch: inBranch() });
    blocks.push({ kind, paren, stmt, expr, cond });
    if (!(expr && kind === null && !/=>\s*$/.test(h))) paren = 0; // an object literal stays inside its call's arguments
    stmt = '';
    continue;
  }
  if (c === '}') { const b = blocks.pop(); lastClosed = b; paren = b ? b.paren : 0; stmt = b?.expr ? `${b.stmt}{}` : '}'; continue; }
  if (c === ';' && paren === 0) { stmt = ''; continue; }
  if (c === '\n' && paren === 0) {
    // No-semicolon style: a line ends the statement unless it ends mid-expression or is a
    // control header still waiting for its body.
    const s = stmt.trim();
    if (s && !/(?:[(\[,{?:=+\-*/%&|!<>.]|=>)$/.test(s) && !awaitingBody(s)) stmt = '';
    else stmt += ' ';
    continue;
  }
  stmt += c;
}
spec.sort((x, y) => x.ln - y.ln);

// ---- Align (LCS) ----------------------------------------------------------------------
const norm = (x) => x.replace(/\s+/g, ' ').trim();
// A JavaScript step compares with its line breaks and inner spacing (only its ends trimmed):
// `// label\ncode` and `// label code` are different programs. Other steps fold whitespace.
const isJs = (x) => /^\s*(?:execute javascript|evaluate js)\b/i.test(x);
const textKey = (s) => (s.kind === 'nlp' && isJs(s.text) ? s.text.trim() : norm(s.text));
const key = (s) => `${s.kind}|${textKey(s)}${s.kind === 'check' && !s.marked ? `|${s.match}|${s.fully}|${s.region ?? ''}` : ''}${s.kind === 'flow' ? `|${s.opts}` : ''}`;
const A = auto.map(key), S = spec.map(key);
// For a marked checkpoint the marker text is the name only, so compare names only.
// A marker is one comment line, so it cannot hold a JS step's line breaks: a marked JS step,
// and the saved JS step it stands for, compare with whitespace folded.
// The fold applies per pair inside the alignment, so a marked step claims one saved step only;
// an equal saved twin keeps its exact key for an unmarked spec step.
const F = spec.map((s) => (s.kind === 'check' && (s.marked || s.optsUnknown)) || (s.kind === 'nlp' && s.marked && isJs(s.text)));
spec.forEach((s, j) => { if (F[j]) S[j] = `${s.kind}|${norm(s.text)}`; });
const AF = auto.map((a, i) => (a.kind === 'check' || (a.kind === 'nlp' && isJs(a.text)) ? `${a.kind}|${norm(a.text)}` : A[i]));
// A "<test name> - Step <n>" name is only the checkpoint's step number at the last save: a step
// inserted in the editor renumbers every later one, so a stale tag can equal ANOTHER checkpoint's
// new name. Such names carry no identity, so a server-named tag matches any server-named saved
// checkpoint (it keeps its place among the other steps); an exact name only breaks ties.
const serverNamed = (name) => new RegExp(`^${String(def.resource.name ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} - Step \\d+$`).test(name.trim());
const anyStep = (k) => (k.startsWith('check|') && serverNamed(k.slice(6)) ? 'check|<server-named>' : k);
const eq = (i, j) => (F[j] ? (AF[i] === S[j] || anyStep(AF[i]) === anyStep(S[j])) : A[i] === S[j]);
const wt = (i, j) => (F[j] && AF[i] !== S[j] ? 1000 : 1001);

const n = A.length, m = S.length;
const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
  L[i][j] = Math.max(eq(i, j) ? L[i + 1][j + 1] + wt(i, j) : 0, L[i + 1][j], L[i][j + 1]);
}
const ops = [];
let i = 0, j = 0;
while (i < n || j < m) {
  if (i < n && j < m && eq(i, j) && L[i][j] === L[i + 1][j + 1] + wt(i, j)) {
    // Paired by place, not by name: report it as changed so the name-only retag below fixes the tag.
    ops.push({ op: (F[j] ? AF[i] : A[i]) === S[j] ? 'same' : 'changed', a: auto[i++], s: spec[j++] }); continue;
  }
  if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) ops.push({ op: 'spec', s: spec[j++] });
  else ops.push({ op: 'auto', a: auto[i++] });
}

// Inside each unmatched run, pair an Autonomous step with a similar spec step of the same
// kind as "changed" (keeps order); the rest stay only-in-Autonomous / only-in-spec.
const tokens = (x) => new Set(norm(x).toLowerCase().split(/[^a-z0-9{}]+/).filter(Boolean));
const sim = (x, y) => {
  const a = tokens(x), b = tokens(y);
  const inter = [...a].filter((w) => b.has(w)).length;
  return inter / (a.size + b.size - inter || 1);
};
const rows = [];
for (let k = 0; k < ops.length;) {
  if (ops[k].op === 'same' || ops[k].op === 'changed') { rows.push(ops[k++]); continue; }
  const run = [];
  while (k < ops.length && ops[k].op !== 'same' && ops[k].op !== 'changed') run.push(ops[k++]);
  const as = run.filter((o) => o.op === 'auto').map((o) => o.a);
  const ss = run.filter((o) => o.op === 'spec').map((o) => o.s);
  // Order-preserving alignment that maximises total similarity (pairs need >= 0.4).
  // A region checkpoint is identified by its selector, not its name (Autonomous renames every
  // checkpoint on save), so same selector + same match level pairs even with no name overlap.
  const sameRegion = (a, b) => a.kind === 'check' && b.kind === 'check' && a.region && a.region === b.region &&
    (b.match === undefined || b.match === a.match);
  // A saved checkpoint still carrying the server's "<test name> - Step <n>" name says nothing about
  // which spec checkpoint it is (a push inserts "Probe: x", the save renames it): pair it by
  // position with a spec checkpoint in the same unmatched run, so the next push updates or skips
  // it instead of inserting it again.
  const w = (x, y) => (as[x].kind !== ss[y].kind ? 0 : sameRegion(as[x], ss[y]) ? Math.max(1, sim(as[x].text, ss[y].text))
    : as[x].kind === 'check' && serverNamed(as[x].text) ? Math.max(0.5, sim(as[x].text, ss[y].text)) : sim(as[x].text, ss[y].text));
  const P = Array.from({ length: as.length + 1 }, () => new Array(ss.length + 1).fill(0));
  for (let x = as.length - 1; x >= 0; x--) for (let y = ss.length - 1; y >= 0; y--) {
    const pair = w(x, y) >= 0.4 ? w(x, y) + P[x + 1][y + 1] : -1;
    P[x][y] = Math.max(pair, P[x + 1][y], P[x][y + 1]);
  }
  let x = 0, y = 0;
  while (x < as.length || y < ss.length) {
    if (x < as.length && y < ss.length && w(x, y) >= 0.4 && P[x][y] === w(x, y) + P[x + 1][y + 1]) {
      rows.push({ op: 'changed', a: as[x++], s: ss[y++] });
    } else if (x < as.length && (y === ss.length || P[x][y] === P[x + 1][y])) rows.push({ op: 'auto', a: as[x++] });
    else rows.push({ op: 'spec', s: ss[y++] });
  }
}

// ---- Report ---------------------------------------------------------------------------
// The header is the comment block directly above the test / flow function (a file can hold
// several ports: a test and the flows it calls), so its version is read from there only.
const declLine = t.declLine;
const srcLines = src.split('\n');
let hdrStart = declLine;
while (hdrStart > 0 && /^\s*(\/\/|\/\*\*|\*)/.test(srcLines[hdrStart - 1])) hdrStart--;
// The line holding the version: in the block above the function, or else (one test in a loop or
// below helpers, header at the top of the file) the one import header whose id line names this test.
// An import header in that block that names ANOTHER id (a test's header right above a flow port with none of its
// own) is not this one's: a --flow diff once rewrote a test's version with the flow's (2026-12-03).
const idOf = (i) => srcLines.slice(i + 1, i + 4).map((l) => /^\s*\/\/\s+id\s+(\S+)/.exec(l)?.[1]).find(Boolean);
const otherHeader = (i) => /Imported from Applitools Autonomous test /.test(srcLines[i]) && idOf(i) && idOf(i) !== def.metadata.id;
let verLine = srcLines.slice(hdrStart, declLine).findIndex((l, k) => /\bversion\s+\d+\b/.test(l) && !otherHeader(hdrStart + k));
verLine = verLine < 0 ? -1 : hdrStart + verLine;
if (verLine < 0 && def.metadata.id) {
  const hits = srcLines.map((l, i) => i).filter((i) => /Imported from Applitools Autonomous test .*\bversion\s+\d+\b/.test(srcLines[i])
    && idOf(i) === def.metadata.id);
  if (hits.length === 1) verLine = hits[0];
}
const recorded = verLine < 0 ? undefined : srcLines[verLine].match(/\bversion\s+(\d+)\b/)?.[1];
const withVersion = (v) => srcLines.map((l, i) => (i === verLine ? l.replace(/\bversion\s+\d+\b/, `version ${v}`) : l)).join('\n');
console.log(`# ${def.resource.name}: ${create ? "new test (not created yet)" : `Autonomous version ${def.metadata.version} (updated ${def.metadata.updated_at})`}`);
console.log(`# spec ${specPath} :: "${t.title}"${recorded ? ` (header says version ${recorded})` : ''}`);
console.log('#  =  same   ~  changed   +A only in Autonomous   -S only in spec');
const fmt = (s) => s.kind === 'check'
  ? `checkpoint "${s.text}"${s.marked ? '' : ` match=${s.match ?? 'UNSET'} fully=${s.fully}${s.region ? ` region=${s.region}` : ''}`}`
  : s.kind === 'flow' ? `flow      run "${s.text}"${s.opts ? ` [${s.opts}]` : ''}`
  : `${s.kind === 'open' ? 'openpage  ' : s.kind === 'other' ? 'UNKNOWN   ' : 'nlp       '}${s.text.replace(/\r?\n/g, '⏎')}${s.marked ? '   [marked]' : ''}`;
// A saved labelled JS step that js() cannot rebuild (label spacing, shared indentation, a blank
// line after the label, spacing around `javascript`) stays changed if ported with js().
const notJsForm = (a) => {
  const m = a.kind === 'nlp' && a.text.match(/^\s*execute[ \t]+javascript[ \t]*\n[ \t]*\/\/([^\n]*)\n([\s\S]*)$/i);
  if (!m) return false;
  try { return js(m[1], m[2]) !== a.text.trim(); } catch { return true; }
};
const counts = { same: 0, changed: 0, auto: 0, spec: 0 };
for (const r of rows) {
  counts[r.op]++;
  if (r.op === 'same') console.log(` =  ${r.a.at.padEnd(4)} ${r.s.at.padEnd(5)} ${fmt(r.s)}`);
  else if (r.op === 'changed') {
    console.log(` ~  ${r.a.at.padEnd(4)} ${r.s.at.padEnd(5)} A: ${fmt(r.a)}`);
    console.log(`    ${''.padEnd(4)} ${''.padEnd(5)} S: ${fmt(r.s)}`);
    if (notJsForm(r.a)) console.log(`    ${''.padEnd(4)} ${''.padEnd(5)} saved JS step is not in js() form; write it as a plain eyes.run string`);
  } else if (r.op === 'auto') console.log(` +A ${r.a.at.padEnd(4)} ${''.padEnd(5)} ${fmt(r.a)}`);
  else console.log(` -S ${''.padEnd(4)} ${r.s.at.padEnd(5)} ${fmt(r.s)}`);
}
if (unknownSteps.length) {
  console.log(`\n! ${unknownSteps.length} saved step(s) of a type this skill does not know (${[...new Set(unknownSteps.map((a) => a.stepType))].join(', ')}): ${unknownSteps.map((a) => a.at).join(', ')}. They are listed as UNKNOWN. Ask what they do before porting; a push keeps them untouched.`);
}
if (unsupported.length) {
  console.log(`\n! ${unsupported.length} construct(s) in the spec that Autonomous cannot hold (saved tests are flat openpage / nlp / checkpoint lists):`);
  unsupported.forEach((u) => console.log(`    ${u.at}  ${u.why}\n          ${u.code}`));
  console.log('  Flatten them, or tag the line `// port-only` if it is not part of the saved test. An if/else is pushed when its `{` line carries `// condition: <saved if-step wording>` (SKILL.md §4a). --push is refused while any remain.');
}
const drift = counts.changed + counts.auto + counts.spec + unsupported.length;
const stale = recorded && recorded !== String(def.metadata.version);
console.log(`\n${counts.same} same, ${counts.changed} changed, ${counts.auto} only in Autonomous, ${counts.spec} only in spec` +
  (stale ? `; header version ${recorded} != ${def.metadata.version}` : ''));
// A copy is current when its version (`autonomous-js vN` on the header line) and its code match the
// skill's; the rest of the header line is a comment whose wording may change between installs.
function helperKey(text) {
  const [first, ...rest] = text.replace(/\r\n/g, '\n').split('\n');
  return `${first.match(/^\/\/ autonomous-js v\d+/)?.[0] ?? first}\n${rest.join('\n')}`;
}

// The spec's copy of autonomous-js.mjs (imported relatively) must equal the skill's, or the
// spec sends a different string than this diff computes. A warning only: the diff is still right.
{
  const skillJs = path.join(path.dirname(fileURLToPath(import.meta.url)), 'autonomous-js.mjs');
  const imp = src.match(/\bimport\s*\{[^}]*\bjs\b[^}]*\}\s*from\s*(['"])(\.{1,2}\/[^'"]+)\1/)
    ?? src.match(/\{[^}]*\bjs\b[^}]*\}\s*=\s*require\(\s*(['"])(\.{1,2}\/[^'"]+)\1\s*\)/);
  if (imp) {
    const copy = path.resolve(path.dirname(specPath), imp[2]);
    const rel = (x) => path.relative(process.cwd(), x) || x;
    // Only a copy of the helper is checked: named autonomous-js.mjs, or starting with its version
    // line. A local module that re-exports js (fixtures) is never offered as a cp target.
    const isCopy = path.basename(copy) === 'autonomous-js.mjs'
      || (fs.existsSync(copy) && fs.readFileSync(copy, 'utf8').startsWith('// autonomous-js v'));
    if (!isCopy) { /* a module that re-exports js: not checked */ } else if (!fs.existsSync(copy)) console.log(`! ${imp[2]} (imported for js()) is missing; copy it: cp ${rel(skillJs)} ${rel(copy)}`);
    else if (helperKey(fs.readFileSync(copy, 'utf8')) !== helperKey(fs.readFileSync(skillJs, 'utf8'))) console.log(`! ${imp[2]} differs from the skill's autonomous-js.mjs; copy it again: cp ${rel(skillJs)} ${rel(copy)}`);
  }
}

// Autonomous renames every checkpoint to "<test name> - Step <n>" on each save, so a checkpoint
// row that differs by name only is never a real edit: retag its spec line with the saved name.
// Done before any push, so a push neither re-sends a name the server overwrites nor loses the tag.
const renamed = rows.filter((r) => r.op === 'changed' && r.a.kind === 'check' && (r.s.marked ||
  ((r.s.match === undefined || r.s.match === r.a.match) && (!r.s.fullyKnown || r.s.fully === r.a.fully) && r.s.region === r.a.region)));
// The name comes from the server: fold any line break into a space, so it cannot end the comment
// and put code on the next line, and insert it with a replacer so `$&`/`$1` in it stay literal.
const tagLine = (at, name) => {
  const L = Number(at.slice(1)) - 1;
  const tag = `// autonomous: ${String(name).replace(/[\r\n\u2028\u2029]+/g, ' ')}`;
  srcLines[L] = /\/\/\s*autonomous:.*$/.test(srcLines[L])
    ? srcLines[L].replace(/\/\/\s*autonomous:.*$/, () => tag)
    : `${srcLines[L]} ${tag}`;
};
if (renamed.length && !/\.json$/i.test(target) && !create) {
  for (const r of renamed) tagLine(r.s.at, r.a.text);
  fs.writeFileSync(specPath, srcLines.join('\n'));
  console.log(`retagged ${renamed.length} checkpoint(s) with the names Autonomous gave them (${renamed.map((r) => r.s.at).join(', ')})`);
}

// ---- Library check (before a push) ----------------------------------------------------
// The texts of the eyes.run calls in the function that spec line `ln` calls, or null when this file has no such function.
function flowTexts(ln) {
  const fn = comments[ln][0].match(/([A-Za-z_$][\w$]*)\s*\(/)?.[1];
  const f = fn && findTestBody(fn.replace(/\$/g, '\\$&'));
  if (!f) return null;
  const texts = [];
  for (const m of readCode(f.body).code.matchAll(/\beyes\??\.run\s*\(/g)) {
    const rest = f.body.slice(m.index + m[0].length);
    const call = rest.match(/^\s*(?:js\s*\(\s*)?(?=['"`])/)?.[0];
    if (call === undefined) continue;
    const [first, end] = readString(rest, call.length);
    if (!/js/.test(call)) { texts.push(first); continue; }
    const gap = rest.slice(end).match(/^\s*,\s*(?=['"`])/)?.[0];
    if (gap) try { texts.push(js(first, readString(rest, end + gap.length)[0])); } catch { /* the diff reports it */ }
  }
  return texts;
}
async function checkLibrary(steps, from) {
  const at = (i) => { const r = from.get(i); return r ? r.s?.at ?? r.a.at : `step ${i + 1}`; };
  const { problems, warnings, notes, missing } = await checkSteps(steps, {
    label: at, hook: d.bcs_hook, id: def.metadata.id,
    specFlow: (i) => { const s = from.get(i)?.s; return s?.kind === 'flow' ? flowTexts(s.ln) : null; },
    readFlow: async (id) => {
      if (/\.json$/i.test(target)) return { error: 'planned from a saved def.json, offline' };
      try {
        const x = await api('GET', `testsuite-defs/${id}`, undefined, { soft: true });
        return x.failed ? { error: `HTTP ${x.failed}${x.failed === 404 ? ', deleted?' : ''}` } : { def: x };
      } catch (e) { return { error: `network or reply error: ${redact(String(e.cause?.code ?? e.message), apiKey())}` }; }
    },
  });
  for (const x of [...warnings, ...notes, ...(flowFn ? problems : [])]) console.log(`! library: ${x}`);
  if (flowFn || !problems.length) return;
  console.error('\nrefusing to push: these steps call the probe library, which is not known to be loaded there. Nothing was written.');
  problems.forEach((x) => console.error(`  ${x}`));
  console.error('What to do:');
  if (missing) {
    console.error(`  1. Find the app's init flow: node find-init-flow.mjs ${def.resource.application_def_id}`);
    console.error('  2. Call it once, right after login: await <function>({ eyes }); // flow: <saved flow name>');
    console.error('  3. If there is none, create one (find-init-flow.mjs --plan), after the user agrees.');
    console.error("  4. If the function is the page's own, pass --no-library-check.");
  } else console.error("  Fix the flow named above, or, if the function is the page's own, pass --no-library-check.");
  process.exit(1);
}

// ---- Push (spec -> Autonomous) --------------------------------------------------------
// The spec wins for: ~ changed rows (instruction / page / checkpoint match level) and -S
// rows (inserted after the step before them). +A rows are kept unless --delete (never a step of a saved if/else or an UNKNOWN type; an insert inside an if/else refuses the push). Marked
// lines (`// autonomous:`, `// port-only`) are deliberate differences and are never pushed.
// Autonomous refuses a PATCH whose metadata.version is not the current one, so a save made
// in the editor after our fetch cannot be overwritten. When the spec header is older than the
// saved version, the push rebases: the snapshot of the header's version is the merge base, and
// the push goes ahead only if no step it updates or deletes was edited in Autonomous since, and
// no step it inserts was deleted there since. Otherwise it refuses (pull first, or --force).
// A save that lands between our fetch and our PATCH is retried the same way (twice at most).
if (push) {
  if (/\.json$/i.test(target)) { console.error('--push needs an editor URL or test id, not a saved def.json'); process.exit(2); }
  if (unsupported.length) {
    console.error(`\nrefusing to push: ${unsupported.length} construct(s) above cannot be saved in an Autonomous test, and pushing would flatten them. Nothing was written. Tell the user, then flatten or tag \`// port-only\`.`);
    process.exit(1);
  }
  const idx = (a) => Number(a.at.slice(1)) - 1;
  const orig = (a) => d.steps[idx(a)];
  if (stale && !force && !create) {
    const base = fs.existsSync(snapPath(recorded)) ? JSON.parse(fs.readFileSync(snapPath(recorded), 'utf8')) : null;
    const was = base && new Map(base.resource.data.steps.map((st) => [st.id, JSON.stringify(st)]));
    const touched = (a) => !was || was.get(orig(a).id) !== JSON.stringify(orig(a));
    const now = new Set(d.steps.map((st) => st.id));
    const textOf = (st) => st.type === 'checkpoint' ? st.name : st.type === 'openpage' ? st.page
      : st.subtype === 'call program' ? st.instruction?.match(/run "(.*)"/i)?.[1] : st.instruction;
    const gone = new Set(base ? base.resource.data.steps.filter((st) => !now.has(st.id)).map(textOf) : []);
    const conflicts = [];
    for (const r of rows) {
      if (((r.op === 'changed' && !r.s.marked) || (r.op === 'auto' && del)) && touched(r.a))
        conflicts.push(`${r.a.at} ${fmt(r.a)}: ${was ? 'edited or added in Autonomous since' : 'no snapshot of'} version ${recorded}`);
      if (r.op === 'spec' && !r.s.marked && gone.has(r.s.text)) conflicts.push(`${r.s.at} ${fmt(r.s)}: deleted in Autonomous since version ${recorded}`);
    }
    if (conflicts.length) {
      console.error(`\nrefusing to push: spec header says version ${recorded}, Autonomous is at ${def.metadata.version}, and the push would overwrite these:`);
      conflicts.forEach((x) => console.error(`  ${x}`));
      console.error('Pull them into the spec first (SKILL.md §4), or --force to overwrite.');
      process.exit(1);
    }
    console.log(`\n# rebased: Autonomous moved from version ${recorded} to ${def.metadata.version}; ${base
      ? 'none of its changes touch the steps this push changes'
      : `no snapshot of version ${recorded}, but this push only inserts steps (it cannot tell whether one was deleted in the editor)`}`);
  }
  // A flow call needs the called test's id: resolve every `// flow:` name in the same app.
  const appId = def.resource.application_def_id;
  const flowNames = [...new Set(rows.filter((r) => r.op !== 'same' && r.op !== 'auto' && r.s.kind === 'flow').map((r) => r.s.text))];
  const flowIds = new Map();
  if (flowNames.length && !/\.json$/i.test(target)) { // a saved def.json (offline probes) plans without ids
    const items = (await api('GET', `testsuite-defs?application_def_id=${appId}`)).items ?? [];
    for (const nm of flowNames) {
      const hit = items.filter((x) => x.resource.name === nm);
      if (hit.length === 1) flowIds.set(nm, hit[0].metadata.id);
      else { console.error(`\nrefusing to push: ${hit.length ? 'several tests' : 'no test'} named "${nm}" in this app. Create the flow first (--create --flow <function>), then push the test that calls it.`); process.exit(1); }
    }
  }
  const flowStep = (st, sp) => Object.assign(st, { type: 'nlp', subtype: 'call program', instruction: `run "${sp.text}"`,
    props: { ...(st.props ?? {}), testsuite_def_id: flowIds.get(sp.text) ?? st.props?.testsuite_def_id,
      run_initial_navigation: sp.opts.includes('navigation'), run_visual_assertions: sp.opts.includes('visual'), run_non_visual_assertions: sp.opts.includes('assertions') } });
  const out = [], notes = [], blocked = [], newChecks = [];
  if (flowLead) out.push(d.steps[0]); // the flow test's own openpage, never in the spec function
  if (create && openUrl) { out.push({ id: crypto.randomUUID(), type: 'openpage', page: openUrl, instruction: `navigate to "${openUrl}"` }); notes.push(`insert at 1: openpage  ${openUrl} (--open)`); }
  let last = -1; // index of the saved step most recently kept in `out`
  const from = new Map(); // place in `out` -> the row it came from (a row that adds no step is overwritten by the next)
  for (const r of rows) {
    from.set(out.length, r);
    if (r.op !== 'spec') last = idx(r.a);
    if (r.op === 'same') out.push(orig(r.a));
    else if (r.op === 'auto') {
      if (del && inCond(idx(r.a))) { out.push(orig(r.a)); notes.push(`keep ${r.a.at}: part of a saved conditional, never deleted; edit it in the editor`); continue; }
      // A step type this script does not know is never deleted, even with --delete.
      if (del && r.a.kind === 'other') { out.push(orig(r.a)); notes.push(`keep ${r.a.at}: UNKNOWN step type ${r.a.stepType}, never deleted`); }
      else if (del) notes.push(`delete ${r.a.at} ${r.a.kind} ${r.a.text.replace(/\r?\n/g, '⏎')}`);
      else out.push(orig(r.a));
    }
    else if (r.op === 'changed') {
      const st = structuredClone(orig(r.a));
      if (r.s.marked) { out.push(st); notes.push(`skip ${r.a.at}: ${r.s.at} is marked, a deliberate difference`); continue; }
      if (renamed.includes(r)) { out.push(st); notes.push(`skip ${r.a.at}: ${r.s.at} differs by checkpoint name only (Autonomous renames checkpoints on save)`); continue; }
      if (r.a.kind === 'nlp') st.instruction = r.s.text;
      else if (r.a.kind === 'flow') flowStep(st, r.s);
      else if (r.a.kind === 'open') { st.page = r.s.text; st.instruction = `navigate to "${r.s.text}"`; }
      else { st.name = r.s.text; if (r.s.match) st.match_level = r.s.match; if (r.s.fullyKnown) st.capture_type = r.s.fully ? 'FullPage' : 'Viewport'; if (r.s.region) { st.capture_type = 'FullSelector'; st.region_options = { selector: r.s.region, selector_type: 'CSS' }; } else if (r.a.region && r.s.fullyKnown) st.region_options = null; }
      out.push(st); notes.push(`update ${r.a.at} <- ${r.s.at}: ${fmt(r.s)}`);
    } else {
      let s = r.s;
      if (s.marked) {
        // On an existing test an unpaired tag stands for a saved step that is gone. A new test has
        // no saved steps, so a tag on a code line creates the step the code sends (the tag pairs
        // with it on the next diff, e.g. `type secret *** ...`); an own-line tag has no code.
        if (!create) { notes.push(`skip ${s.at}: marked, stands for a saved step that no longer exists`); continue; }
        if (!s.plain) { notes.push(`skip ${s.at}: an own-line \`// autonomous:\` tag has no code to create a step from; add it in the editor`); continue; }
        s = s.plain;
      }
      // On an existing test a new openpage needs its parameters set in the editor; a new test has none.
      if (s.kind === 'open' && !create) { notes.push(`skip ${s.at}: a new openpage needs its parameters; add it in the editor`); continue; }
      const span = condSpans.find((c) => last >= c.start && last < c.end);
      if (span && !s.branch) { blocked.push(`${s.at} ${fmt(s)} would land inside the saved conditional A${span.start + 1}-A${span.end + 1}`); continue; }
      const st = s.kind === 'check'
        ? { id: crypto.randomUUID(), type: 'checkpoint', name: s.text, match_level: s.match ?? d.match_level, capture_type: s.region ? 'FullSelector' : s.fullyKnown ? (s.fully ? 'FullPage' : 'Viewport') : d.capture_type, ...(s.region ? { region_options: { selector: s.region, selector_type: 'CSS' } } : {}) }
        : s.kind === 'open' ? { id: crypto.randomUUID(), type: 'openpage', page: s.text, instruction: `navigate to "${s.text}"` }
        : s.kind === 'flow' ? flowStep({ id: crypto.randomUUID() }, s)
        : s.cond === 'if' ? { id: crypto.randomUUID(), type: 'nlp', subtype: 'condition', condition_type: 'if', instruction: s.text }
        : s.cond === 'else' ? { id: crypto.randomUUID(), type: 'nlp', subtype: 'condition', condition_type: 'else', instruction: s.text, props: { root_if_step_id: out.findLast((x) => x.condition_type === 'if')?.id } }
        : s.branch ? { id: crypto.randomUUID(), type: 'nlp', instruction: s.text, props: { parent_step_id: out.findLast((x) => x.condition_type)?.id } }
        : { id: crypto.randomUUID(), type: 'nlp', instruction: s.text };
      const role = st.condition_type ? ` (${st.condition_type}-step)` : st.props?.parent_step_id ? ` (branch of step ${out.findIndex((x) => x.id === st.props.parent_step_id) + 1})` : '';
      out.push(st); notes.push(`insert at ${out.length}: ${fmt(s)}${role}${r.s.marked ? ` (the code's step; its tag pairs with it once saved)` : ''}`);
      if (st.type === 'checkpoint') newChecks.push({ at: s.at, id: st.id, pos: out.length - 1 });
    }
  }
  console.log(`\n# ${create ? `create "${newName}"` : 'push'} plan (${apply ? 'APPLY' : 'dry run; add --apply to write'})`);
  notes.forEach((x) => console.log(`  ${x}`));
  const nothing = !notes.some((x) => /^(update|insert|delete)/.test(x));
  if (noLibraryCheck) console.log('\nlibrary check skipped (--no-library-check)');
  else if (!nothing) await checkLibrary(out, from);
  if (blocked.length) {
    console.error(`\nrefusing to push: a new step cannot be placed inside a saved if/else (Autonomous links branch steps to it by id). Nothing was written. Add it in the editor, or move it outside the conditional:`);
    blocked.forEach((x) => console.error(`  ${x}`));
    process.exit(1);
  }
  if (nothing) { console.log('  nothing to push'); process.exit(0); }
  if (create && out[0]?.type !== 'openpage') console.log('  note: the new test does not start with an openpage; pass --open URL, or start the spec with page.goto');
  if (!apply) process.exit(0);

  let saved;
  if (create) {
    // POST creates (measured 2026-10-07). Server-derived fields (signature, contains_navigate)
    // are recomputed, so they are not sent.
    saved = await api('POST', 'testsuite-defs', { name: newName, description: '', type: 'custom_test', application_def_id: appId,
      data: { ...d, steps: out } });
  } else {
    saved = await api('PATCH', `testsuite-defs/${def.metadata.id}`, { metadata: def.metadata, resource: { ...def.resource, data: { ...d, steps: out } } }, { soft: true });
    // Saved in the editor between our fetch and this PATCH: run again, which re-fetches and rebases.
    const tries = Number(process.env.AUTONOMOUS_SYNC_RETRY ?? 0);
    if (saved.failed && /non matching version/i.test(saved.text) && tries < 2) {
      console.log(`\nAutonomous was saved while pushing; fetching again and rebasing (retry ${tries + 1} of 2)`);
      try { execFileSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, AUTONOMOUS_SYNC_RETRY: String(tries + 1) } }); process.exit(0); }
      catch (e) { process.exit(e.status ?? 1); }
    }
    if (saved.failed) { console.error(`PATCH testsuite-defs failed, HTTP ${saved.failed}: ${saved.text.slice(0, 300)}`); process.exit(1); }
  }
  if (saved.resource?.data?.steps) keepSnapshot(saved);
  const v = saved.metadata.version;
  if (create) {
    const acct = saved.metadata.account_id;
    console.log(`created: "${newName}" id ${saved.metadata.id}, version ${v}`);
    console.log(`Put this header directly above the ${flowFn ? 'flow function' : 'test'} (SKILL.md §2):`);
    console.log(`// Imported from Applitools Autonomous test "${newName}" (custom_test, definition version ${v}):`);
    console.log(`//   id ${saved.metadata.id}`);
    console.log(`//   ${server}/applications/${appId}/tests/edit/${saved.metadata.id}${acct ? `?accountId=${acct}` : ''}`);
  } else {
    // The save renamed every checkpoint it inserted: tag those spec lines now (by step id, else by
    // position), or the next push would not recognise them and insert them again.
    const savedSteps = saved.resource?.data?.steps ?? [];
    const tagged = [];
    for (const c of newChecks) {
      const st = savedSteps.find((x) => x.id === c.id) ?? (savedSteps[c.pos]?.type === 'checkpoint' ? savedSteps[c.pos] : null);
      if (st?.type === 'checkpoint' && st.name) { tagLine(c.at, st.name); tagged.push(c.at); }
    }
    if (recorded || tagged.length) fs.writeFileSync(specPath, recorded ? withVersion(v) : srcLines.join('\n'));
    console.log(`pushed: Autonomous is now version ${v}${recorded ? `; ${specPath} header set to version ${v}` : ' (spec has no version header to update)'}`);
    if (tagged.length) console.log(`tagged ${tagged.length} inserted checkpoint(s) with the names Autonomous gave them (${tagged.join(', ')})`);
    if (tagged.length < newChecks.length) console.log('Some inserted checkpoints were not found in the saved test: re-run this diff and it retags them.');
  }
  if (create) console.log('Autonomous renames every checkpoint to "<test name> - Step <n>": after pasting the header, re-run this diff and it retags them.');
  process.exit(0);
}
// Only the version moved (saved without step changes): bring the header up to date.
if (stale && drift === renamed.length && !/\.json$/i.test(target)) {
  fs.writeFileSync(specPath, withVersion(def.metadata.version));
  console.log(`steps unchanged; ${specPath} header set to version ${def.metadata.version}`);
  process.exit(0);
}
if (renamed.length && !/\.json$/i.test(target) && drift === renamed.length) process.exit(0);
process.exit(drift || stale ? 1 : 0);
