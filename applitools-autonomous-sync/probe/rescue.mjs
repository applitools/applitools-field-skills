#!/usr/bin/env node
// rescue.mjs: "by hook or by crook" for a user-action step that failed with element-not-found (PROBE.md, Rescue).
// It finds the element by a widening search, words every candidate as replacement sentences, proves each
// wording without changing app state (dry-click), and then runs a copy of the test with the winner put back.
// Every write is a NEW scratch test named "zz scratch - rescue ... (delete me)". The source test is only read.
//
//   node rescue.mjs --result <result-id> [options]          the failed run (its first failed step is the target; the test
//                                                           is found by name, add --test <id> when the name is not unique)
//   node rescue.mjs --test <test-id> --step <n> [options]   a saved test and its step number (1-based, as fetch numbers it)
//
// options
//   --text "<t>"     the text to search for (default: the step's quoted element text)
//   --kind <k>       button | link | field | checkbox | radio (default: the noun after the text, else any control)
//   --pick <n,..>    candidates to prove (default: the first 4)
//   --flow "<name>"  load the library by calling this flow (default: an inline library step)
//   --like <id>      copy run settings from this test (default: the source test)
//   --env FILE       key file (default ./.env); a shell APPLITOOLS_API_KEY wins
//   --until find|prove|check   last phase to run (default check)
//   --apply          create and run the scratch tests; without it, print the find test's steps and stop
//
// Phases, one scratch test each:
//   find   steps before the failed one, the library, __ap.rescue_failed_step(text, kind, max), a checkpoint, __ap.readout_piece(k), a readout
//          step. One run per piece of the compact code: the test is saved again with the next k and re-run
//   prove  the same set-up, then per wording: arm (or watch), "Optionally <verb> <wording>", __ap.check_candidate(n, w);
//          a checkpoint, __ap.best_wording(), a readout step
//   check  the source test with the failed step replaced by the winning wording; passes = rescued
// The readout is "Verify that {js-result} starts with "readout:"": it always fails, and its issue message is the
// only place a run returns a js-result. It is the last step, so its failure aborts nothing. A message longer than
// about 255 characters is dropped from the run result (measured 2026-12-02), so a readout holds ~180 characters:
// find reads its candidates back as a compact code in 140-character pieces, verdict stays under 150.
import fs from 'node:fs';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const flag = (n) => { const i = args.indexOf(n); if (i >= 0) args.splice(i, 1); return i >= 0; };
const o = { result: opt('--result'), test: opt('--test'), step: opt('--step'), text: opt('--text'), kind: opt('--kind'),
  pick: opt('--pick'), flow: opt('--flow'), like: opt('--like'), env: opt('--env') ?? '.env', until: opt('--until') ?? 'check',
  apply: flag('--apply') };
if (!process.env.RESCUE_NO_MAIN && !o.result && !(o.test && o.step)) {
  console.error('usage: rescue.mjs (--result <result-id> | --test <test-id> --step <n>) [--text T] [--kind K] [--pick 1,2] [--flow F] [--like ID] [--env FILE] [--until find|prove|check] [--apply]');
  process.exit(2);
}

// ---- pure helpers (exported for tests) ----------------------------------------------------------------
export const VERBS = /^(optionally\s+)?(double[ -]click|right[ -]click|click|tap|press|hover|check|uncheck)\b/i;
// split a failed instruction into the verb prefix, the element text and its noun:
//   click the "Login" button  ->  { prefix: 'click ', text: 'Login', kind: 'button', hover: false }
export function parseStep(instr) {
  const s = String(instr).trim();
  if (!VERBS.test(s)) return null;
  const q = s.match(/"([^"]+)"/);
  if (!q) return null;
  const at = s.slice(0, q.index).match(/(the\s+)?$/i);
  const prefix = s.slice(0, q.index - at[0].length);
  const noun = s.slice(q.index + q[0].length).match(/^\s+(button|link|field|checkbox|radio)\b/i);
  return { prefix: /\s$/.test(prefix) ? prefix : prefix + ' ', text: q[1], kind: noun ? noun[1].toLowerCase() : '', hover: /^(optionally\s+)?hover/i.test(s) };
}
// the same djb2 hash as the library's readout_piece(), to check the pieces came from one page state
export function hash(t) { let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 + t.charCodeAt(i)) % 2147483647; return h.toString(36); }
//   c0/3 1x2y3z:<piece>:e   ->  { k, all, hash, piece }
export function parseChunk(line) {
  const m = String(line).match(/^c(\d+)\/(\d+) (\w+):([\s\S]*):e$/);
  return m ? { k: Number(m[1]), all: Number(m[2]), hash: m[3], piece: m[4] } : null;
}
const RELS = { b: 'below of', r: 'to the right of', l: 'to the left of', a: 'above' };
// the compact code from __ap.rescue_failed_step() -> candidates with their wordings, in the order the library words them
//   R1~count~rung~xpath prefix^n~kind~name~cell~rel~anchor~xpath rest^...   ->  { count, rung, cands: [{ n, desc, words }] }
export function parseCode(code) {
  const [head, ...recs] = String(code).split('^');
  const h = head.split('~');
  if (h[0] !== 'R1' || h.length !== 4) return null;
  const q = (t) => `"${t}"`;
  const cands = recs.map((r) => {
    const [n, kind, name, cell, rel, at, rest] = r.split('~');
    const words = [];
    if (name) {
      words.push(`the ${q(name)} ${kind}`);
      if (cell) words.push(`the ${q(name)} ${kind} in the ${q(cell)} row`);
      if (rel && RELS[rel]) words.push(`the ${q(name)} ${kind} ${RELS[rel]} the ${q(at)} text`);
    }
    // the id predicate in double quotes, measured to work inside xpath selector '...'
    if (rest) words.push(`the element with xpath selector '${(h[3] + rest).replace(/'/g, '"')}'`);
    return { n: Number(n), desc: `${kind} ${name ? q(name) : '(no text)'}`, words };
  });
  return { count: Number(h[1]), rung: h[2], cands };
}
//   verdict=WIN #1.2; #1.1 miss ... | #1.2 ok  ->  { win: [1, 2] | null }
export function parseVerdict(line) {
  const m = String(line).match(/^verdict=(?:WIN #(\d+)\.(\d+)|NONE)/);
  return m ? { win: m[1] ? [Number(m[1]), Number(m[2])] : null, line } : null;
}
// the readout step's issue message: Assertion failed: "<js-result>" does not start with "readout:"
export function readout(msg) {
  const m = String(msg).match(/"([\s\S]*)" does not start with "readout:"/);
  return m ? m[1] : null;
}
export const READOUT = 'Verify that {js-result} starts with "readout:"';
// the first failed step of a run result (GET /api/result/<id>), or null. The result names the test, never its
// definition id (result.tests[].id is the execution), so the caller looks the id up by name. step_index is
// 0-based over the saved steps; a non-empty scope_path means the failure is inside a called flow.
//   -> { testName, app, index, instruction, message, code, inFlow }
export function failedStep(j) {
  const r = j?.result ?? j;
  const issue = (r?.issues ?? []).find((x) => Number.isInteger(x?.params?.step_index));
  if (!issue) return null;
  const p = issue.params;
  return { testName: r.tests?.[0]?.name ?? r.name, app: r.application ?? '', index: p.step_index,
    instruction: p.instruction ?? '', message: p.error ?? '', code: issue.code ?? '', inFlow: (p.scope_path ?? []).length > 0 };
}
const js = (label, code) => `execute javascript\n// ${label}\n${code}`;
const jsq = (s) => JSON.stringify(String(s));
// steps for the find and prove phases (instructions only; ids are added when saved)
export const chunkStep = (k) => js('rescue: read back piece ' + k, `__ap.readout_piece(${k})`);
export function findSteps(lib, t, max = 4) {
  return [lib, js('rescue: widen the search and word each candidate', `__ap.rescue_failed_step(${jsq(t.text)}, ${jsq(t.kind)}, ${max})`),
    { checkpoint: 'Rescue: candidates' }, chunkStep(0), READOUT];
}
export function proveSteps(lib, t, cands) {
  const out = [lib, js('rescue: widen the search and word each candidate', `__ap.rescue_failed_step(${jsq(t.text)}, ${jsq(t.kind)})`)];
  for (const c of cands) c.words.forEach((w, i) => {
    out.push(t.hover ? js('rescue: watch the hover (passive)', '__ap.watch_hover()') : js('rescue: arm (swallow the next click)', '__ap.block_next_click()'));
    out.push(`Optionally ${t.prefix.replace(/^optionally\s+/i, '')}${w}`);
    out.push(js(`rescue: did wording ${i + 1} land on candidate ${c.n}`, `__ap.check_candidate(${c.n}, ${i + 1})`));
  });
  out.push({ checkpoint: 'Rescue: proofs' }, js('rescue: verdict', '__ap.best_wording()'), READOUT);
  return out;
}

if (process.env.RESCUE_NO_MAIN) { /* imported by a test */ } else await main();

// ---- live ------------------------------------------------------------------------------------------
async function main() {
  let key = process.env.APPLITOOLS_API_KEY;
  if (!key && fs.existsSync(o.env)) key = fs.readFileSync(o.env, 'utf8').match(/^\s*APPLITOOLS_API_KEY\s*=\s*["']?([^"'\s#]+)/m)?.[1];
  if (!key) { console.error(`APPLITOOLS_API_KEY not set and not found in ${o.env}`); process.exit(2); }
  const red = (t) => String(t).split(key).join('REDACTED').replace(/apiKey=[^&"\s]*/g, 'apiKey=REDACTED');
  const api = async (method, route, body) => {
    const r = await fetch(`https://autonomous.applitools.com/api/${route}${route.includes('?') ? '&' : '?'}apiKey=${encodeURIComponent(key)}`,
      { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const t = red(await r.text());
    if (!r.ok) { console.error(`${method} ${route.split('?')[0]} failed, HTTP ${r.status}: ${t.slice(0, 300)}`); process.exit(1); }
    return JSON.parse(t);
  };

  // source test and the failed step
  let testId = o.test, stepNo = Number(o.step), failMsg = '', fail = null;
  if (o.result) {
    const f = (fail = failedStep(await api('GET', `result/${o.result}`)));
    if (!f) { console.error('no failed step found in that result'); process.exit(1); }
    if (f.inFlow) { console.error(`the failed step is inside a called flow (${f.instruction}); rescue the flow test with --test <flow id> --step <n>`); process.exit(1); }
    stepNo = f.index + 1; failMsg = `${f.code} ${f.message}`.trim();
    if (!testId) {
      // the result has no definition id: find the test by name (every page of the listing)
      const hits = [];
      for (let cursor; ;) {
        const pg = await api('GET', `testsuite-defs?limit=100${cursor ? `&cursor_dir=next&cursor_val=${encodeURIComponent(cursor)}` : ''}`);
        hits.push(...pg.items.filter((t) => t.resource?.name === f.testName));
        cursor = pg.next?.cursor_val;
        if (!cursor || !pg.items.length) break;
      }
      if (hits.length !== 1) {
        console.error(`${hits.length} saved tests are named ${JSON.stringify(f.testName)}${hits.length ? `: ${hits.map((t) => t.metadata.id).join(', ')}` : ''}; pass --test <id> with --result`);
        process.exit(1);
      }
      testId = hits[0].metadata.id;
    }
  }
  const src = await api('GET', `testsuite-defs/${testId}`);
  const steps = src.resource.data.steps;
  const failed = steps[stepNo - 1];
  if (!failed) { console.error(`test has ${steps.length} steps, no step ${stepNo}`); process.exit(1); }
  if (fail) {
    // the saved test can have changed since the run; refuse rather than rescue the wrong step
    if (fail.instruction && fail.instruction !== failed.instruction) {
      console.error(`step ${stepNo} is now ${JSON.stringify(failed.instruction)}, the run failed on ${JSON.stringify(fail.instruction)}; the test changed since that run`);
      process.exit(1);
    }
  }
  const t = parseStep(failed.instruction);
  if (!t && !o.text) { console.error(`step ${stepNo} is not a click/hover step with a quoted target: ${failed.instruction}`); process.exit(1); }
  const target = { ...(t ?? { prefix: 'click ', hover: false }), text: o.text ?? t.text, kind: o.kind ?? t?.kind ?? '' };
  console.log(`# source "${src.resource.name}", step ${stepNo}: ${failed.instruction}${failMsg ? `\n#   failed: ${failMsg.slice(0, 200)}` : ''}`);
  console.log(`# search text ${JSON.stringify(target.text)}, kind ${target.kind || 'any control'}`);

  const before = steps.slice(0, stepNo - 1);
  if (before.some((s) => s.subtype === 'condition' || s.props?.parent_step_id) && !o.apply) console.log('# note: conditional steps before the target are copied with new ids');
  const libStep = o.flow ? `run ${JSON.stringify(o.flow)}`
    : js('probe library: load once', fs.readFileSync(new URL('./probe-lib.js', import.meta.url), 'utf8').trimEnd());
  if (o.flow) console.error('# --flow: the flow must already hold probe-lib.js v7 or later (embed.mjs, then push the flow)');
  const likeDef = o.like ? await api('GET', `testsuite-defs/${o.like}`) : src;
  const stamp = new Date().toISOString().slice(5, 16).replace(/[-:T]/g, '');
  const ids = [];

  const create = async (phase, list) => {
    const idMap = new Map();
    const copy = (s) => {
      const c = structuredClone(s);
      for (const k of Object.keys(c)) if (k === 'signature' || k.startsWith('contains_')) delete c[k];
      const id = crypto.randomUUID(); idMap.set(c.id, id); c.id = id;
      for (const k of ['parent_step_id', 'root_if_step_id']) if (c.props?.[k]) c.props[k] = idMap.get(c.props[k]) ?? c.props[k];
      return c;
    };
    const out = list.map((s) => typeof s === 'string' ? { id: crypto.randomUUID(), type: 'nlp', instruction: s }
      : s.checkpoint ? { id: crypto.randomUUID(), type: 'checkpoint', name: s.checkpoint, match_level: 'Strict', capture_type: 'FullPage' }
        : copy(s));
    const name = `zz scratch - rescue ${phase} ${src.resource.name.replace(/\s*\(delete me\)\s*$/, '')} ${stamp} (delete me)`;
    const drs = likeDef.resource.data.defaultRunSettings ?? { concurrency: 0, parameter_values: {}, environment_def_ids: [] };
    const saved = await api('POST', 'testsuite-defs', { name, description: 'scratch: rescue.mjs, safe to delete', type: 'custom_test',
      application_def_id: src.resource.application_def_id,
      data: { steps: out, match_level: 'Strict', capture_type: 'FullPage', defaultRunSettings: drs } });
    const id = saved.metadata?.id ?? saved.id;
    ids.push(`${id}  ${name}`);
    console.log(`# created ${phase}: ${id}  "${name}"`);
    return id;
  };
  const run = async (id) => {
    const rid = (await api('POST', `test/${id}/execute`, {})).result.id;
    console.log(`#   run ${rid}`);
    for (let i = 0; i < 90; i++) {
      await new Promise((s) => setTimeout(s, 10000));
      const j = await api('GET', `result/${rid}`);
      const st = j.status ?? j.result?.status;
      if (st && !/running|queued|pending|started|in_progress|new/i.test(st)) return { rid, status: st, json: j };
    }
    console.error('run did not finish in 15 minutes'); process.exit(1);
  };
  const readLine = (j, prefix) => messages(j).map(readout).find((x) => x && x.startsWith(prefix));
  // save the test again with one step changed (the server refuses a stale metadata.version)
  const resave = async (id, from, to) => {
    const def = await api('GET', `testsuite-defs/${id}`);
    const st = def.resource.data.steps.map((s) => s.instruction === from ? { ...s, instruction: to } : s);
    await api('PATCH', `testsuite-defs/${id}`, { metadata: def.metadata, resource: { ...def.resource, data: { ...def.resource.data, steps: st } } });
  };

  const pre = before.concat([libStep]);
  if (!o.apply) {
    console.log('\n# find test (plan only, --apply to create and run):');
    pre.concat(findSteps('', target).slice(1)).forEach((s, i) => console.log(`${String(i + 1).padStart(3)} ${typeof s === 'string' ? s.split('\n').slice(0, 2).join(' / ') : s.checkpoint ? `checkpoint ${s.checkpoint}` : s.instruction}`));
    return;
  }

  // find: run once per piece of the compact code (a readout holds ~180 characters)
  const picks = o.pick ? o.pick.split(',').map(Number) : null;
  const max = picks ? Math.max(...picks) : 4;
  const findId = await create('find', before.concat(findSteps(libStep, target, max)));
  const pieces = [];
  let first = null;
  for (let k = 0; ; k++) {
    if (k > 0) await resave(findId, chunkStep(k - 1), chunkStep(k));
    const f = await run(findId);
    const line = messages(f.json).map(readout).find((x) => x && /^c\d+\//.test(x));
    const c = line && parseChunk(line);
    console.log(`#   find piece ${k}: ${f.status}; ${c ? `${c.k + 1}/${c.all}` : line ? `unreadable: ${line.slice(0, 120)}` : 'no readout (the run failed before it)'}`);
    if (!c || c.k !== k) { fs.writeFileSync('rescue-find-result.json', JSON.stringify(f.json, null, 1)); console.error('no readout; result saved to rescue-find-result.json'); process.exit(1); }
    if (first && c.hash !== first.hash) { console.error(`piece ${k} came from a different page state (hash ${c.hash}, piece 0 had ${first.hash}); run again`); process.exit(1); }
    first ??= c;
    pieces.push(c.piece);
    if (pieces.length >= c.all) break;
  }
  const code = pieces.join('');
  const found = hash(code) === first.hash ? parseCode(code) : null;
  if (!found) { console.error(`the pieces do not add up (hash ${hash(code)}, expected ${first.hash}): ${code.slice(0, 200)}`); process.exit(1); }
  console.log(`#   find: ${found.count} candidate(s), rung ${found.rung}`);
  found.cands.forEach((c) => console.log(`  #${c.n} ${c.desc}\n${c.words.map((w, i) => `     ${i + 1}) ${w}`).join('\n')}`));
  if (!found.cands.length || o.until === 'find') return done();

  // prove
  const cands = found.cands.filter((c) => (picks ?? found.cands.slice(0, 4).map((x) => x.n)).includes(c.n));
  const p = await run(await create('prove', before.concat(proveSteps(libStep, target, cands))));
  const v = parseVerdict(readLine(p.json, 'verdict=') ?? '');
  console.log(`#   prove: ${p.status}; ${v ? v.line : 'no readout (the run failed before it)'}`);
  if (!v?.win) { console.log('\nno wording proven: read the "Rescue: proofs" checkpoint'); return done(); }
  const win = `${target.prefix}${found.cands.find((c) => c.n === v.win[0]).words[v.win[1] - 1]}`;
  console.log(`\nWINNING WORDING (candidate ${v.win[0]}, wording ${v.win[1]}):\n  ${win}`);
  if (o.until === 'prove') return done();

  // check: the source test with the winner put back
  const fixed = steps.map((s, i) => i === stepNo - 1 ? { ...s, instruction: win } : s);
  const c = await run(await create('check', fixed));
  console.log(`#   check: ${c.status} (the source test with step ${stepNo} replaced)`);
  return done();

  function done() { console.log(`\n# scratch tests to delete in the editor (there is no API delete):\n${ids.map((x) => `#   ${x}`).join('\n')}`); }
}

// every issue / error message in a result, in document order
function messages(j) {
  const out = [];
  const walk = (x) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (x && typeof x === 'object') return Object.values(x).forEach(walk);
    if (typeof x === 'string' && /Assertion failed|does not start with|not found|could not|failed/i.test(x)) out.push(x);
  };
  walk(j);
  return out;
}
