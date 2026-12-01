// Figma reference for tools/round.mjs and tools/report.mjs: the only code that talks to the Figma REST API
// on their behalf. A second reference (another design tool) plugs in as references/<name>/reference.mjs
// exporting the same two functions; the core picks the folder with --reference <name> (default figma).
//
//   referenceNodes({ page, id, dir, token, key }) -> rows | null
//     The reference frame `id` as a flat node list, positions relative to the frame. Reads
//     <dir>/figma-<page>.json when it exists (cached per run), else fetches /v1/files/<key>/nodes and
//     saves it there; writes <dir>/figma-<page>.tsv. Rows: { id, type, name, depth, text, rect, lh, pad }.
//     null when there is no data (token missing/rejected or no key). The token is never printed.
//   referenceImage({ id, token, key }) -> PNG Buffer | null (the frame rendered at scale 1, for the report)
import fs from 'node:fs';
import { loggedFetch } from '../../tools/lib.mjs';

const rr = r => `[${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}]`;
const cache = {};

export async function referenceNodes({ page, id, dir, token, key }) {
  if (cache[id]) return cache[id];
  const f = `${dir}/figma-${page}.json`;
  let doc = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  if (!doc && token && key) {
    try { const r = await loggedFetch('Figma', `https://api.figma.com/v1/files/${key}/nodes?ids=${encodeURIComponent(id)}`, { headers: { 'X-Figma-Token': token } });
      if (r.ok) { doc = Object.values((await r.json()).nodes || {})[0]?.document || null; if (doc) fs.writeFileSync(f, JSON.stringify(doc)); } } catch {}
  }
  if (!doc) return (cache[id] = null);
  const o = doc.absoluteBoundingBox; const rows = [];
  const walk = (n, depth) => { if (n.visible === false) return; const b = n.absoluteBoundingBox;
    if (b) rows.push({ id: n.id, type: n.type, name: n.name, depth, text: n.type === 'TEXT' ? String(n.characters || '').replace(/\s+/g, ' ').trim() : '', rect: { left: b.x - o.x, top: b.y - o.y, width: b.width, height: b.height }, lh: n.style ? `${n.style.fontSize}/${n.style.lineHeightUnit === 'INTRINSIC_%' ? 'normal' : n.style.lineHeightPx}` : '', pad: n.layoutMode ? `${n.paddingTop || 0} ${n.paddingRight || 0} ${n.paddingBottom || 0} ${n.paddingLeft || 0} gap ${n.itemSpacing || 0}` : '' });
    (n.children || []).forEach(c => walk(c, depth + 1)); };
  walk(doc, 0);
  fs.writeFileSync(`${dir}/figma-${page}.tsv`, 'id\ttype\tname\ttext\tx,y wxh\tfont/lh\tpadding T R B L gap\n' + rows.map(r => [r.id, r.type, r.name, r.text, rr(r.rect), r.lh, r.pad].join('\t')).join('\n') + '\n');
  return (cache[id] = rows);
}

export async function referenceImage({ id, token, key }) {
  if (!token || !key || !id) return null;
  try { const r = await loggedFetch('Figma', `https://api.figma.com/v1/images/${key}?ids=${encodeURIComponent(id)}&format=png&scale=1`, { headers: { 'X-Figma-Token': token } });
    const u = r.ok ? Object.values((await r.json()).images || {})[0] : null; if (!u) return null;
    return Buffer.from(await (await loggedFetch('Figma', u)).arrayBuffer()); } catch { return null; }
}
