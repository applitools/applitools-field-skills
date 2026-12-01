#!/usr/bin/env node
// Figma pre-checks over the REST API (prechecks.md): the token check and the Figma side of the stale-baseline
// check, with no Figma MCP needed. Run from the repo root.
//
//   node <skill>/references/figma/prechecks.mjs --key <fileKey> --id <nodeId> --page <page> --dir <records>/<ts> \
//        --css <token source, e.g. v1/shared.css> --out <records>/<ts>-tokens.md [--png <file.png>] [--env .env]
//
// Token check: every variable the frame binds (fills, strokes, effects, padding, spacing, radius, type), its
// design value, the nodes that use it, and the code token(s) in --css with the same value; then the colours
// the frame writes as literals (no variable). Variable NAMES come from /v1/files/<key>/variables/local, which
// needs a Figma Enterprise plan and a token with the file_variables:read scope; without it the table carries
// variable ids and matches code tokens by value, and says so. An MCP session may add names (get_variable_defs).
// Stale-baseline check: prints the frame's true size (absoluteBoundingBox) and, with --png, writes the frame
// rendered at scale 1 (compare both with the Eyes baseline image).
// The token is read from the env file or the shell and never printed. Exit 0 = written, 2 = no data.
import fs from 'node:fs';
import path from 'node:path';
import { loadEnv, loggedFetch, setCallLog } from '../../tools/lib.mjs';
import { referenceNodes, referenceImage } from './reference.mjs';

const A = {};
{ const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    if (!v[i].startsWith('--')) continue;
    const k = v[i].slice(2); A[k] = v[i + 1] === undefined || v[i + 1].startsWith('--') ? true : v[++i];
  } }
const die = (m, c = 2) => { console.log(m); process.exit(c); };
for (const k of ['key', 'id', 'page', 'dir', 'out']) if (!A[k] || A[k] === true) die(`missing --${k}`);
setCallLog(`${A.dir}/calls.jsonl`, 'prechecks');
const env = loadEnv(A.env || '.env');
const token = env.FIGMA_ACCESS_TOKEN || process.env.FIGMA_ACCESS_TOKEN || '';
if (!token) die('no FIGMA_ACCESS_TOKEN (env file or shell): REST pre-checks unavailable');
fs.mkdirSync(A.dir, { recursive: true });

// the frame (cached per run by reference.mjs, the same file round.mjs reads)
const rows = await referenceNodes({ page: A.page, id: A.id, dir: A.dir, token, key: A.key });
if (!rows) die('no frame data: token rejected, wrong key or wrong node id');
const doc = JSON.parse(fs.readFileSync(`${A.dir}/figma-${A.page}.json`, 'utf8'));
const box = doc.absoluteBoundingBox;
console.log(`frame ${A.id} "${doc.name}": ${Math.round(box.width)}x${Math.round(box.height)}`);

// variable names: Enterprise-only endpoint; record the outcome, never fail on it
let vars = {}, varsNote;
try {
  const r = await loggedFetch('Figma', `https://api.figma.com/v1/files/${A.key}/variables/local`, { headers: { 'X-Figma-Token': token } });
  if (r.ok) { const j = await r.json(); vars = j.meta?.variables || {}; varsNote = `names from REST variables/local (${Object.keys(vars).length} variables)`; }
  else varsNote = `variable names unavailable: variables/local HTTP ${r.status} (needs Figma Enterprise and the file_variables:read scope); code tokens matched by value`;
} catch { varsNote = 'variable names unavailable: variables/local network error; code tokens matched by value'; }

// code tokens: CSS custom properties in the token source
const hex = c => '#' + [c.r, c.g, c.b].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase() + (c.a !== undefined && c.a < 1 ? Math.round(c.a * 255).toString(16).padStart(2, '0').toUpperCase() : '');
const norm = v => { v = String(v).trim().toUpperCase();
  const m = v.match(/^#([0-9A-F]{3})$/); return m ? '#' + [...m[1]].map(x => x + x).join('') : v.replace(/\s+/g, ''); };
const codeTokens = [];
if (A.css && A.css !== true && fs.existsSync(A.css)) {
  fs.readFileSync(A.css, 'utf8').split('\n').forEach((l, i) => {
    for (const m of l.matchAll(/(--[\w-]+)\s*:\s*([^;]+);?/g)) codeTokens.push({ name: m[1], value: norm(m[2]), at: `${A.css}:${i + 1}` });
  });
}
const codeFor = v => codeTokens.filter(t => t.value === norm(v)).map(t => `\`${t.name}\` ${t.at}`).join(', ') || 'none with this value';

// walk: bound properties and literal colours
const bound = {}, literal = {};
const use = (map, k, val, node, prop) => { const e = map[k] ||= { val, props: new Set(), nodes: [] };
  e.props.add(prop); if (e.nodes.length < 3 && !e.nodes.includes(node)) e.nodes.push(node); e.count = (e.count || 0) + 1; };
const valueOf = (n, prop) => { const v = n[prop] ?? n.style?.[prop]; return typeof v === 'number' ? String(+v.toFixed(2)) : String(v ?? ''); };
const walk = n => {
  if (n.visible === false) return;
  const label = `${n.name} (${n.id})`;
  for (const p of ['fills', 'strokes']) (n[p] || []).forEach(f => {
    if (f.visible === false || f.type !== 'SOLID' || !f.color) return;
    const v = hex({ ...f.color, a: (f.color.a ?? 1) * (f.opacity ?? 1) }); const alias = f.boundVariables?.color?.id;
    alias ? use(bound, alias, v, label, p) : use(literal, v, v, label, p);
  });
  (n.effects || []).forEach(e => { for (const [k, a] of Object.entries(e.boundVariables || {})) use(bound, a.id, k === 'color' && e.color ? hex(e.color) : String(e[k] ?? ''), label, `effects.${k}`); });
  for (const [prop, a] of Object.entries(n.boundVariables || {})) {
    if (['fills', 'strokes', 'effects'].includes(prop)) continue;
    for (const x of [].concat(a)) if (x?.id) use(bound, x.id, valueOf(n, prop), label, prop);
  }
  (n.children || []).forEach(walk);
};
walk(doc);

const tbl = (head, list) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...list.map(r => `| ${r.join(' | ')} |`)].join('\n');
const boundRows = Object.entries(bound).map(([id, e]) => [vars[id]?.name ? `\`${vars[id].name}\`` : `\`${id}\``, e.val, [...e.props].join(', '), `${e.count}: ${e.nodes.join('; ')}`, codeFor(e.val)]);
const literalRows = Object.entries(literal).sort((a, b) => b[1].count - a[1].count).map(([v, e]) => [v, [...e.props].join(', '), `${e.count}: ${e.nodes.join('; ')}`, codeFor(v)]);
const md = `# Token check: ${A.page} (${A.id}), REST

Source: REST \`/v1/files/<key>/nodes\` (the frame Eyes compares against). ${varsNote}.
Code token source: ${A.css && A.css !== true ? `\`${A.css}\` (${codeTokens.length} custom properties)` : 'not given'}.
A hint, not a verdict: Eyes decides. A design value the code writes as a literal is "untokenised": reported, not fixed.

## Bound to a variable in Figma (${boundRows.length})

${boundRows.length ? tbl(['variable', 'design value', 'properties', 'nodes (count: first 3)', 'code token with this value'], boundRows) : 'None: the frame binds no variables.'}

## Literal colours in Figma, no variable (${literalRows.length})

${literalRows.length ? tbl(['design value', 'properties', 'nodes (count: first 3)', 'code token with this value'], literalRows) : 'None.'}

Type (family, weight, size, letter-spacing, \`lineHeightUnit\`) is per text node in \`figma-${A.page}.json\` (\`style\`);
\`figma-${A.page}.tsv\` has size/line-height px only. A type property bound to a variable shows in the first table.
`;
fs.writeFileSync(A.out, md);
console.log(`wrote ${A.out}: ${boundRows.length} bound variables, ${literalRows.length} literal colours; ${varsNote}`);

if (A.png && A.png !== true) {
  const png = await referenceImage({ id: A.id, token, key: A.key });
  if (png) { fs.mkdirSync(path.dirname(A.png), { recursive: true }); fs.writeFileSync(A.png, png); console.log(`wrote ${A.png} (frame at scale 1)`); }
  else console.log('frame image unavailable (REST /v1/images failed)');
}
