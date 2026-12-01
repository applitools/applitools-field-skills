// Read-only property-hash walk for the real-frame check (SKILL.md "Real-frame check around any write")
// and the Figma fixture. Paste the whole file as the `code` of one `use_figma` call, after editing IDS.
// It never writes: no setter, no create, no remove. One call per Figma page (it switches page once).
//
// Per tree it returns: node count (from findAll, the fully loaded check), the id-list hash (ids joined
// with ","), the property hash, and the normalised hash (top-level name and x blanked, so a clone placed
// elsewhere on another page compares equal to its source). FNV-1a 32-bit over the joined rows.
// The rows also come back when ROWS is true, for a path-aligned compare of two trees.

const IDS = ['<frame id>'];    // edit: the frame id(s) to walk, such as '12:34'; every id must sit on the same page
const ROWS = false;

const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };
const r = v => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
const paint = p => p.type === 'SOLID'
  ? `S(${r(p.color.r)},${r(p.color.g)},${r(p.color.b)},${r(p.opacity ?? 1)},${p.visible === false ? 'h' : 'v'},${p.boundVariables?.color?.id ?? ''})`
  : `${p.type}(${p.visible === false ? 'h' : 'v'})`;
const paints = v => (Array.isArray(v) ? v.map(paint).join('+') : String(v)); // figma.mixed → "Symbol()"
const bound = n => { const b = n.boundVariables || {}; return Object.keys(b).sort().map(k => `${k}=${[].concat(b[k]).map(x => x && x.id).join('/')}`).join(';'); };

async function row(n, top, normalise) {
  const f = [n.type, normalise && top ? '' : n.name, normalise && top ? '' : r(n.x), r(n.y), r(n.width), r(n.height),
    n.visible ? 'v' : 'h', r(n.opacity ?? 1)];
  if ('fills' in n) f.push(paints(n.fills));
  if ('strokes' in n) f.push(paints(n.strokes), String(r(n.strokeWeight)), n.strokeAlign ?? '');
  if ('cornerRadius' in n) f.push(String(r(n.cornerRadius)));
  f.push(bound(n));
  if ('layoutMode' in n) f.push(n.layoutMode, r(n.paddingTop), r(n.paddingRight), r(n.paddingBottom), r(n.paddingLeft),
    r(n.itemSpacing), n.primaryAxisAlignItems, n.counterAxisAlignItems, String(n.strokesIncludedInLayout ?? ''));
  if (n.type === 'TEXT') {
    f.push(n.characters);
    for (const s of n.getStyledTextSegments(['fontName', 'fontSize', 'fills', 'boundVariables', 'textStyleId', 'lineHeight', 'letterSpacing']))
      f.push(`[${s.start}-${s.end} ${s.fontName.family}/${s.fontName.style} ${r(s.fontSize)} ${paints(s.fills)} ${JSON.stringify(s.lineHeight)} ${JSON.stringify(s.letterSpacing)} ${s.textStyleId} ${Object.keys(s.boundVariables || {}).sort().join(',')}]`);
  }
  if (n.type === 'INSTANCE') {
    const m = await n.getMainComponentAsync();
    f.push(m ? m.id : '', JSON.stringify(Object.keys(n.componentProperties).sort().map(k => [k, n.componentProperties[k].value])));
  }
  return f.join('|');
}

const first = await figma.getNodeByIdAsync(IDS[0]);
if (!first) throw new Error(`IDS[0] not found: ${IDS[0]} (edit IDS first)`);
let page = first; while (page && page.type !== 'PAGE') page = page.parent;
await figma.setCurrentPageAsync(page);

const out = [];
for (const id of IDS) {
  const root = await figma.getNodeByIdAsync(id);
  if (!root) { out.push({ id, error: 'not found' }); continue; }
  const all = [root, ...root.findAll(() => true)];   // depth first, instance internals included
  const rows = [], norm = [];
  for (const n of all) { rows.push(await row(n, n === root, false)); norm.push(await row(n, n === root, true)); }
  out.push({ id, page: page.id, nodes: all.length, idList: fnv(all.map(n => n.id).join(',')),
    property: fnv(rows.join('\n')), normalised: fnv(norm.join('\n')), ...(ROWS ? { rows: norm } : {}) });
}
return out;
