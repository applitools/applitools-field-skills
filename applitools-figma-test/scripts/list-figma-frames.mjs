#!/usr/bin/env node
// Lists the top-level frames of a Figma file (or of one page) over the Figma REST API, with the
// node id in the form the Eyes `figmaBaselines` URL takes (10-153, with a dash) and the frame size.
//   node list-figma-frames.mjs "<figma file or page url>" [--json] [--all] [--env FILE]
// FIGMA_ACCESS_TOKEN comes from the environment, else from --env FILE (default ./.env).
// A URL with ?node-id=<page id> lists that page only; a URL with a frame id lists just that frame.
// --all also lists components and component sets (default: frames only).
// --select 10-153,10-2 limits the height check to those frames (default: every frame listed).
// The last line says what figmaOptions.maxViewportHeight to set: Eyes caps the viewport height at
// 800 by default, so it is only needed (and then set to the tallest frame) when a frame is taller.
import fs from 'node:fs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const url = args.find((a) => /^https?:/.test(a));
if (!url) { console.error('usage: list-figma-frames.mjs "<figma url>" [--json] [--all] [--env FILE]'); process.exit(2); }

let token = process.env.FIGMA_ACCESS_TOKEN;
if (!token) {
  const envFile = opt('--env') ?? '.env';
  if (fs.existsSync(envFile)) token = fs.readFileSync(envFile, 'utf8').match(/^FIGMA_ACCESS_TOKEN=(.+)$/m)?.[1]?.trim();
}
if (!token) { console.error('FIGMA_ACCESS_TOKEN is not set (environment or --env FILE).'); process.exit(2); }

const key = url.match(/figma\.com\/(?:design|file)\/([^/?#]+)/)?.[1];
if (!key) { console.error('not a Figma file URL: ' + url); process.exit(2); }
const nodeParam = new URL(url).searchParams.get('node-id')?.replace('-', ':');

const get = async (path) => {
  const res = await fetch(`https://api.figma.com/v1/${path}`, { headers: { 'X-Figma-Token': token } });
  if (!res.ok) { console.error(`Figma ${res.status} on ${path.split('?')[0]}${res.status === 403 ? ' (token invalid or no access to the file)' : ''}`); process.exit(1); }
  return res.json();
};

const wanted = flag('--all') ? ['FRAME', 'COMPONENT', 'COMPONENT_SET'] : ['FRAME'];
const rows = [];
const addPage = (page) => {
  for (const n of page.children ?? []) {
    if (!wanted.includes(n.type)) continue;
    const b = n.absoluteBoundingBox ?? {};
    rows.push({ page: page.name, node: n.id.replace(':', '-'), name: n.name, width: Math.round(b.width ?? 0), height: Math.round(b.height ?? 0) });
  }
};

if (nodeParam) {
  const j = await get(`files/${key}/nodes?ids=${encodeURIComponent(nodeParam)}&depth=2`);
  const node = j.nodes?.[nodeParam]?.document;
  if (!node) { console.error('node not found: ' + nodeParam); process.exit(1); }
  if (node.type === 'CANVAS') addPage(node);
  else { const b = node.absoluteBoundingBox ?? {}; rows.push({ page: '(url node)', node: node.id.replace(':', '-'), name: node.name, width: Math.round(b.width ?? 0), height: Math.round(b.height ?? 0) }); }
} else {
  const j = await get(`files/${key}?depth=2`);
  for (const page of j.document.children) addPage(page);
}

const picked = opt('--select')?.split(',').map((x) => x.trim().replace(':', '-'));
const checked = picked ? rows.filter((r) => picked.includes(r.node)) : rows;
if (picked && checked.length !== picked.length) console.error(`--select: not found in this listing: ${picked.filter((p) => !checked.some((r) => r.node === p)).join(', ')}`);
const tallest = checked.reduce((m, r) => Math.max(m, r.height), 0);
const maxViewportHeight = tallest > 800 ? tallest : null;
const advice = maxViewportHeight
  ? `maxViewportHeight: ${maxViewportHeight}   (tallest ${picked ? 'selected ' : ''}frame is ${tallest}px, over the 800 default)`
  : `maxViewportHeight: not needed   (tallest ${picked ? 'selected ' : ''}frame is ${tallest}px, within the 800 default)`;

if (flag('--json')) console.log(JSON.stringify({ file: `https://www.figma.com/design/${key}`, frames: rows, maxViewportHeight }, null, 2));
else {
  console.log(`# https://www.figma.com/design/${key}  (${rows.length} ${flag('--all') ? 'nodes' : 'frames'})`);
  for (const r of rows) console.log(`${r.node.padEnd(10)} ${String(r.width).padStart(5)}x${String(r.height).padEnd(5)} ${r.page} / ${r.name}`);
  console.log(`# ${advice}`);
}
