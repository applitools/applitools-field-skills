#!/usr/bin/env node
// Fills the run report from the run records, so the model writes only the judgment. Run from the repo root.
//
//   node report.mjs --records logs/reconcile --ts <ts> --reports docs/reports --notes scratch/<ts>/notes.json \
//        [--figma-key <key>] [--reference figma] [--scope "v1/shared.css,v1/*.html"] [--env .env] [--no-paper]
//
// From the records (round.mjs, preflight.mjs, records.mjs): the chips, the per-run timing table, every edit
// (file:line in the final copy, old -> new, round, verdict), the height accounting per page, rejected rounds,
// the settings line, the credential outcomes, the token table, the starting-point check (cache bypass, baseline
// DOM, sizes, session URLs), the git state of the edit scope, and the figures: Figma frame, before
// checkpoint, before diff and final diff (or final checkpoint when Passed) per page, saved under
// <reports>/assets/<report name>/ and checked to be PNGs (anything over ~600 KB is downscaled).
//
// From --notes (JSON, markdown strings; the model's judgment, nothing the records hold):
//   required: title, short, protected, mcp (the agent's own MCP calls, rows [server, tool, calls, purpose]; [] for none), startPoint
// REST calls: read from <records>/<ts>/calls.jsonl (tools/lib.mjs logs every Eyes and Figma request) into the MCP-activity table
//   per edit: differed: { "<file:line as round.mjs printed it>": { "what": "...", "design": "..." } }
//   optional: notShown, questions, notCovered, codeOnly, toggled[{id,at,diagnosis,specs,putBack}], omissions, blast, rejectedWhy, carry, settings, mcpNote, refWhy, extra
// Run names in the report: r0 = "Before (measure only)", an edit round rN = "Fix N", the last run with no edit =
// "Confirm (no edits)" (never counted as a fix), refN = "<page> check before/after"; the suffix follows in parentheses.
// Missing required notes: prints them and writes nothing. Then generates the paper (report-paper.mjs) unless
// --no-paper, and prints the .md and .html paths. Never commits.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { eyesHost, loadEnv, eyesClient, setCallLog, tallyCalls } from './lib.mjs';

const A = {};
{ const v = process.argv.slice(2); for (let i = 0; i < v.length; i++) if (v[i].startsWith('--')) A[v[i].slice(2)] = v[i + 1] === undefined || v[i + 1].startsWith('--') ? true : v[++i]; }
const die = m => { console.log(m); process.exit(2); };
for (const k of ['records', 'ts', 'reports', 'notes']) if (!A[k] || A[k] === true) die(`missing --${k} (see header)`);
const R = A.records, TS = A.ts, DIR = `${R}/${TS}`, OUT = A.reports;
const rj = (p, d) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : d);
const rt = p => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim() : '');
const LOG = rj(`${R}/${TS}.json`, null); if (!LOG) die(`no round log ${R}/${TS}.json`);
const notes = rj(A.notes, null); if (!notes) die(`cannot read --notes ${A.notes}`);
const missing = ['title', 'short', 'protected', 'mcp', 'startPoint'].filter(k => !notes[k]);
if (missing.length) die(`notes missing: ${missing.join(', ')} (nothing written)`);
const batches = rj(`${DIR}/batches.json`, { batches: {} }), images = rj(`${DIR}/images.json`, {}), pre = rj(`${DIR}/preflight.json`, null);
const eyes = eyesHost(A.eyes, A['allow-host']); if (!eyes) die('refusing --eyes: need https and a *.applitools.com host');
const envFile = loadEnv(A.env || '.env'); const api = eyesClient(eyes, envFile);
const FIGMA_TOKEN = envFile.FIGMA_ACCESS_TOKEN || process.env.FIGMA_ACCESS_TOKEN || '';
const REF_NAME = A.reference && A.reference !== true ? A.reference : 'figma';
if (!/^[a-z0-9-]+$/.test(REF_NAME)) die(`refusing --reference ${REF_NAME}: a folder name under references/`);
const REF = await import(new URL(`../references/${REF_NAME}/reference.mjs`, import.meta.url));
const acct = batches.accountId;

// report name: <ts>-figma-fidelity-run (the run id, so parallel runs in one tree cannot collide);
// a second report for the same run gets -N, highest + 1, never reused
const date = TS.slice(0, 10);
const esc = TS.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const nums = fs.existsSync(OUT) ? fs.readdirSync(OUT).map(f => f.match(new RegExp(`^${esc}-figma-fidelity-run(?:-(\\d+))?\\.md$`))).filter(Boolean).map(m => Number(m[1] || 1)) : [];
const NAME = nums.length ? `${TS}-figma-fidelity-run-${Math.max(...nums) + 1}` : `${TS}-figma-fidelity-run`;
const REPORT_TOOL = `report ${NAME}`; setCallLog(`${DIR}/calls.jsonl`, REPORT_TOOL); // before any fetch
const ASSETS = `assets/${NAME}`; fs.mkdirSync(`${OUT}/${ASSETS}`, { recursive: true });

const runs = LOG.runs.filter(r => !r.noRun);
const rounds = runs.filter(r => /^r\d+$/.test(r.run));
const pagesOf = r => Object.keys(r.pages || {});
const targets = [...new Set(rounds.flatMap(pagesOf))];
const last = name => [...runs].reverse().find(r => r.pages?.[name]);
const first = name => runs.find(r => r.pages?.[name]);
const short = n => n.replace(/^.*?[—-]\s*/, '');
const h = s => Number(String(s).split('x')[1]);
const fixes = rounds.filter(r => r.run !== 'r0' && (r.edits || []).length);
const isRejected = r => /^rejected/i.test(r.verdict || '');
const lastNoEdit = [...rounds].reverse().find(r => r.run !== 'r0' && !(r.edits || []).length);
const label = r => { const m = /^(r|ref)(\d+)$/.exec(r.run) || [];
  const name = r.run === 'r0' ? 'Before (measure only)' : m[1] === 'ref' ? `${pagesOf(r).map(short).join(', ') || 'Reference'} check ${m[2] === '1' ? 'before' : 'after'}`
    : m[1] === 'r' ? ((r.edits || []).length ? `Fix ${m[2]}` : r === lastNoEdit && r === rounds[rounds.length - 1] ? 'Confirm (no edits)' : 'Re-run (no edits)') : r.run;
  return name === r.run ? r.run : `${name} (${r.run})`; };
const nFix = n => `${n} fix${n === 1 ? '' : 'es'}`;
const fixTotal = `${nFix(fixes.filter(r => !isRejected(r)).length)} kept, ${fixes.filter(isRejected).length} undone, plus before${rounds.some(r => r.run !== 'r0' && !(r.edits || []).length) ? ' and confirm' : ''} runs`;

// ---------- figures ----------
let sharp = null; for (const b of [path.join(process.cwd(), 'noop.js'), import.meta.url]) { try { sharp = createRequire(b)('sharp'); break; } catch {} }
const missingImgs = [];
async function save(buf, file, label) {
  if (!buf || buf.length < 300 || buf[0] !== 0x89) { missingImgs.push(label); return null; }
  let b = buf; if (b.length > 600e3 && sharp) b = await sharp(b).resize({ width: 900 }).png({ compressionLevel: 9 }).toBuffer();
  fs.writeFileSync(`${OUT}/${ASSETS}/${file}`, b); return `${ASSETS}/${file}`;
}
const figmaPng = id => REF.referenceImage({ id, token: FIGMA_TOKEN, key: A['figma-key'] });
const figs = [];
for (const name of targets) {
  const im = images[name] || {}; const p = short(name).toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const fin = last(name)?.pages[name];
  const f = {
    name,
    frame: await save(await figmaPng(im.figmaNode), `${p}-figma.png`, `${short(name)} Figma frame`),
    before: im.beforeCheckpoint ? await save(await api(`/api/images/${encodeURIComponent(im.beforeCheckpoint)}`, { raw: true, acct }), `${p}-before.png`, `${short(name)} before checkpoint`) : null,
    beforeDiff: im.beforeBatch ? await save(await api(`/api/sessions/batches/${im.beforeBatch}/${im.beforeSession}/steps/1/images/diff`, { raw: true, acct }), `${p}-before-diff.png`, `${short(name)} before diff`) : null,
    after: fin?.status === 'Passed'
      ? await save(await api(`/api/images/${encodeURIComponent(im.finalCheckpoint)}`, { raw: true, acct }), `${p}-final.png`, `${short(name)} final checkpoint`)
      : await save(await api(`/api/sessions/batches/${im.finalBatch}/${im.finalSession}/steps/1/images/diff`, { raw: true, acct }), `${p}-final-diff.png`, `${short(name)} final diff`),
    passed: fin?.status === 'Passed',
  };
  figs.push(f);
}

// ---------- edits ----------
const finalLine = (file, text) => {
  const f = `${DIR}/final-copy/${file}`; if (!fs.existsSync(f) || !text) return null;
  const first = text.split(' / ')[0]; const i = fs.readFileSync(f, 'utf8').split('\n').findIndex(l => l.trim() === first);
  return i >= 0 ? i + 1 : null;
};
const editRows = []; let k = 0;
for (const r of rounds) {
  const rejected = /^rejected/i.test(r.verdict || '');
  for (const e of r.edits || []) {
    const file = e.at.replace(/:\d+$/, ''); const fl = rejected ? null : finalLine(file, e.new);
    const d = notes.differed?.[e.at] || {};
    if (!rejected) editRows.push(`| ${++k} | ${d.what || ''} | ${d.design || ''} | \`${e.old || '(none)'}\` → \`${e.new || '(removed)'}\` | ${file}:${fl ?? `${e.at.split(':').pop()} (at the fix)`} | ${label(r)} |`);
  }
}
const rejectedRows = rounds.filter(r => /^rejected/i.test(r.verdict || '')).map(r => `- **${label(r)}** (${(r.edits || []).map(e => `${e.at} \`${e.old}\` → \`${e.new}\``).join('; ')}): ${r.verdict}`);

// ---------- tables ----------
const statusOf = name => last(name)?.pages[name];
const runsTotal = runs.reduce((s, r) => s + pagesOf(r).length, 0);
const startAt = new Date(runs[0].at), endR = runs[runs.length - 1], endAt = new Date(new Date(endR.at).getTime() + (endR.secs || 0) * 1000);
const secs = Math.round((endAt - startAt) / 1000);
const toggled = Array.isArray(notes.toggled) ? notes.toggled : [];
const withToggled = st => st === 'Passed' && toggled.length ? `Passed with ${toggled.length} element${toggled.length > 1 ? 's' : ''} toggled off` : st;
const fin = targets.map(n => `${short(n)} ${withToggled(statusOf(n)?.status)}`).join(', ');
const disp = Object.values(rj(`${DIR}/digest-r0.json`, {}))[0]?.ignoreDisplacements === false ? 'reported' : 'ignored';
const timing = ['| Run | Kind | Seconds | Result per page (status, areas, diffCount, checkpoint) | Verdict |', '|---|---|---|---|---|',
  ...runs.map(r => `| ${label(r)} | ${/^r\d/.test(r.run) && r.run !== 'r0' && (r.edits || []).length ? (isRejected(r) ? 'fix, undone' : 'fix, kept') : 'not a fix'} | ${r.secs ?? ''} | ${pagesOf(r).map(n => `${short(n)}: ${r.pages[n].status}, ${r.pages[n].areas} areas, diff ${r.pages[n].diffCount}, ${r.pages[n].checkpoint}`).join('<br>')} | ${r.verdict || ''} |`)];
const heights = targets.map(n => { const seq = runs.filter(r => r.pages?.[n] && /^r\d+$/.test(r.run)).map(r => [r.run, h(r.pages[n].checkpoint)]);
  const steps = seq.slice(1).map(([run, v], i) => `${label(runs.find(r => r.run === run))} ${v - seq[i][1] >= 0 ? '+' : ''}${v - seq[i][1]}`);
  const frame = Object.values(rj(`${DIR}/digest-r0.json`, {})).find((_, i) => Object.keys(rj(`${DIR}/digest-r0.json`, {}))[i] === n)?.baseline;
  return `- ${short(n)}: checkpoint height ${seq.map(s => s[1]).join(' → ')} px (frame ${frame || '?'}); per run ${steps.join(', ') || 'no change'} px.`; });
const scope = A.scope ? A.scope.split(',').map(s => s.trim()) : [...new Set(rounds.flatMap(r => (r.edits || []).map(e => e.at.replace(/:\d+$/, ''))))];
let gitState = '';
try { const st = execFileSync('git', ['status', '--short', '--', ...scope], { encoding: 'utf8' }).trimEnd(); let ahead = 'no upstream branch, so no count of';
  try { ahead = execFileSync('git', ['log', '--oneline', '@{u}..'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n').filter(Boolean).length; } catch {}
  gitState = `${st ? 'uncommitted changes in ' + st.split('\n').map(l => l.slice(3)).join(', ') : 'no uncommitted changes in the edit scope'}; ${ahead} local commit(s) not pushed; checked ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`; } catch {}
const cred = pre?.credentials ? [`- Eyes run key: ${pre.credentials.runKey.ok ? 'valid' : 'NOT valid'} (HTTP ${pre.credentials.runKey.http})`,
  `- Read key: ${pre.credentials.readKey.ok ? 'valid' : 'NOT valid'} (HTTP ${pre.credentials.readKey.http}), ${pre.credentials.readKey.differsFromRunKey ? 'a different key from the run key' : 'the same key as the run key'}`,
  `- Figma token: ${pre.credentials.figma.ok ? `valid (HTTP ${pre.credentials.figma.http})` : `not usable (HTTP ${pre.credentials.figma.http}): MCP only, values approximate`}`].join('\n') : (notes.credentials || '- not recorded');
const patch = rt(`${DIR}/proposed.patch`);
const r0 = runs.find(r => r.run === 'r0');
const d0 = rj(`${DIR}/digest-r0.json`, {});
const startAuto = targets.map(n => { const g = d0[n] || {}; return `- ${short(n)}: before-run ${r0?.cacheBypass ? 'bypassed the Figma cache (frame re-exported for this run)' : 'used the cached Figma export'}; baseline ${g.baselineHasDom ? 'HAS A DOM: superseded by an accepted run, not a Figma verdict' : 'has no DOM (a Figma export)'}; frame ${g.baseline}, viewport ${g.viewport}, checkpoint ${g.checkpoint}; before session ${g.session || first(n)?.pages[n].session}; final session ${statusOf(n)?.session}.`; });
// model-made MCP calls (from the notes); rows that only say "none" are dropped
const mcpRows = (notes.mcp || []).filter(r => !/^\(?none\)?$/i.test(String(r[1] || '').trim()) && Number(r[2]) !== 0).map(r => `| ${r.join(' | ')} |`);
// the tools' own REST calls (calls.jsonl, written by preflight, prechecks, round and this script). Only this
// report invocation's own rows are kept, so a second render does not count the first one's image fetches.
const restSection = () => {
  const t = tallyCalls(`${DIR}/calls.jsonl`, c => !/^report /.test(c.tool) || c.tool === REPORT_TOOL);
  if (!t) return 'No REST call log for this run (`calls.jsonl` is written only by tool versions that log their calls; this run predates them).';
  const rows = t.groups.map(g => `| ${g.server} | \`${g.route}\` | ${g.standsFor || '-'} | ${g.calls}${g.failed ? ` (${g.failed} not 2xx)` : ''} | ${g.usedFor || '-'} |`);
  const safe = t.nonGet === 0
    ? `All ${t.total} logged calls were GET requests, so none of them resolved, accepted or rejected a step, added a region or saved a baseline (source: \`calls.jsonl\`).`
    : `${t.nonGet} of ${t.total} logged calls were not GET requests: check \`calls.jsonl\` before trusting that nothing was written.`;
  return `| Server | Call (REST) | Stands in for (MCP) | Calls | What it was used for |\n|---|---|---|---|---|\n${rows.join('\n')}\n\n${safe}`;
};
const tokens = rt(`${R}/${TS}-tokens.md`);
const figRows = figs.map(f => `| ${f.frame ? `![${short(f.name)} Figma frame](${f.frame})` : 'not fetched'} | ${f.before ? `![${short(f.name)} before](${f.before})` : 'not fetched'} | ${f.beforeDiff ? `![${short(f.name)} diff before](${f.beforeDiff})` : 'not fetched'} | ${f.after ? `![${short(f.name)} ${f.passed ? 'after' : 'diff after'}](${f.after})` : 'not fetched'} |`);
const or = (v, d) => (v && String(v).trim() ? v : d);
// one sentence per run: what changed, why, and the result (areas and height before -> after, kept or undone)
const prevOf = (r, n) => [...runs.slice(0, runs.indexOf(r))].reverse().find(x => x.pages?.[n] && /^ref/.test(x.run) === /^ref/.test(r.run))?.pages[n];
const result = r => pagesOf(r).map(n => { const p = prevOf(r, n), c = r.pages[n];
  return p ? `${short(n)} ${p.areas} → ${c.areas} areas, height ${h(p.checkpoint)} → ${h(c.checkpoint)} px (${c.status})` : `${short(n)} ${c.status}, ${c.areas} areas, height ${h(c.checkpoint)} px`; }).join('; ');
const changed = r => (r.edits || []).map(e => notes.differed?.[e.at]?.what?.replace(/[.\s]+$/, '') || `${e.at} \`${String(e.old || '(none)').slice(0, 60)}\` → \`${String(e.new || '(removed)').slice(0, 60)}\``).join('; ');
const runLines = runs.map(r => `  - **${label(r)}**: ${r.run === 'r0' ? `measured the starting point, no edits; ${result(r)}.`
  : /^ref/.test(r.run) ? `${or(notes.refWhy, 'the surface\'s other pages, never edited, run because a fix may touch a rule they share')}; ${result(r)}.`
  : (r.edits || []).length ? `${changed(r)}; why: ${r.note || 'not recorded'}; ${result(r)}; ${isRejected(r) ? 'undone' : 'kept'}.`
  : `re-ran with no edits to confirm the end state; ${result(r)}.`}`);

const md = `<!-- chips: Run: ${date} | Target: ${targets.map(short).join(', ')} | Result: ${fin} at Strict | Eyes runs: ${runsTotal} | Time: ${secs} s | Displacements: ${disp} -->

# ${notes.title}

*Applitools Eyes and the Applitools Figma fidelity skill · ${targets.map(short).join(', ')} · ${date}*

## The short version

${notes.short}

${targets.map(n => { const a = first(n).pages[n], b = statusOf(n); return `- **${short(n)}**: ${a.status}, ${a.areas} changed areas, checkpoint ${a.checkpoint} at the start → ${withToggled(b.status)}, ${b.areas} areas, checkpoint ${b.checkpoint} at the end.`; }).join('\n')}
- ${fixTotal[0].toUpperCase() + fixTotal.slice(1)}:
${runLines.join('\n')}
- Match level Strict; displacements ${disp}${disp === 'ignored' ? ' (content that only moved is not marked, so a Passed does not certify positions)' : ''}. The changes are left in the working tree, uncommitted (${gitState}).

## What differed, and what was changed

| # | What differed | Design value | Code value (before → after) | File:line | Fix |
|---|---|---|---|---|---|
${editRows.join('\n') || '| | none | | | | |'}

Line numbers refer to the fixed copy kept in \`${DIR}/final-copy/\`, not to the committed file.

## Figures

| Design frame | Code before | Eyes diff before | ${figs.some(f => f.passed) ? 'Code after' : 'Eyes diff after'} |
|---|---|---|---|
${figRows.join('\n')}
${missingImgs.length ? `\nNot fetched: ${missingImgs.join(', ')}.\n` : ''}
## Timing

Basis: first Eyes run start to last Eyes run end, ${secs} s (the skill's own start, before the first run, is not included).

${timing.join('\n')}

## What the changed areas alone did not show

${heights.join('\n')}

${or(notes.notShown, '')}

## Questions a run like this raises

${or(notes.questions, 'None beyond the items below.')}

## MCP activity

The tools read Eyes and Figma over REST (each call is logged as it is made); each row names the MCP tool it stands in for.

${restSection()}

${mcpRows.length ? `MCP calls made by the agent:\n\n| Server | Tool | Calls | What it was used for |\n|---|---|---|---|\n${mcpRows.join('\n')}` : 'MCP calls made by the agent: none.'} ${or(notes.mcpNote, 'No MCP call resolved, accepted or rejected a step, added a region or saved a baseline (source: the tool-call record).')}

## Settings this run used

\`\`\`
${rt(`${R}/${TS}-settings.txt`) || 'settings line not recorded'}
\`\`\`

${or(notes.settings, '')}

## Left alone under an owner ruling

${notes.protected}

## What this run did not cover

${or(notes.notCovered, 'Nothing named.')}

${patch ? `## Proposed patch (mode propose: nothing was edited)\n\nFrom \`${DIR}/proposed.patch\`:\n\n\`\`\`diff\n${patch}\n\`\`\`\n\n` : ''}## Reviewing or reverting the changes

${gitState}. Each file's state before any edit is its earliest copy under \`${R}/${TS}-undo/r<N>/\` (r1 holds the starting files); each fix's hunks are \`${DIR}/r<N>.diff\`.

## How the starting point was checked

${startAuto.join('\n')}

${notes.startPoint}

## Run header: credentials

${cred}

## Token table and untokenised values

${tokens || 'Token check not recorded.'}

## Rejected edits

${rejectedRows.join('\n') || 'None.'}
${or(notes.rejectedWhy, '')}

## Code-only elements (kept for a person to decide)

${or(notes.codeOnly, 'None found.')}

${toggled.length ? `## Toggled off (not a fix)\n\n${toggled.map(t => `- **${t.id}** at \`${t.at}\`: ${t.diagnosis}. Specs that use it: ${t.specs || 'none found'}. Put back: ${t.putBack}`).join('\n')}\n\n` : ''}## Code omissions and Figma omissions

${or(notes.omissions, 'None found.')}

## Blast radius

${or(notes.blast, 'Not assessed.')}

## After the run: carry-forward

${or(notes.carry, 'Not part of this run.')}
${notes.extra ? `\n${notes.extra}\n` : ''}`;

const mdPath = `${OUT}/${NAME}.md`;
fs.writeFileSync(mdPath, md);
console.log(`report: ${mdPath} (${editRows.length} edits, ${fixTotal}, ${figs.length} page(s) of figures${missingImgs.length ? `, NOT fetched: ${missingImgs.join(', ')}` : ''})`);
if (!A['no-paper']) {
  const gen = fileURLToPath(new URL('../report/report-paper.mjs', import.meta.url));
  const p = spawnSync('node', [gen, mdPath, '--header=applitools'], { encoding: 'utf8' });
  const warn = (p.stdout + p.stderr).split('\n').filter(l => /not inlined|Error/i.test(l));
  console.log(`paper: ${mdPath.replace(/\.md$/, '.html')}${p.status ? ` (generator exit ${p.status})` : ''}${warn.length ? `\n  ${warn.join('\n  ')}` : ''}`);
}
console.log(`${A['no-paper'] ? '' : `file://${path.resolve(mdPath.replace(/\.md$/, '.html'))}\n`}file://${path.resolve(mdPath)}`);
