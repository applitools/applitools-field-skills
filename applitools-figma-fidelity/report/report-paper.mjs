#!/usr/bin/env node
// Turns a docs/reports/*.md run report into a printable paper beside it (same name, .html):
//   node report-paper.mjs <report.md> [--header=applitools]   (bundled with the applitools-figma-fidelity skill;
//   --header=applitools adds the Applitools icon, palette and a one-line chip row; icon defaults to the bundled one)
// The Markdown is embedded and rendered in the browser by marked (vendored in ./vendor and inlined, so
// the paper needs no network); mermaid is loaded from jsDelivr only if the report has a mermaid block, so
// the .md stays the master (its image links stay relative). Local images are inlined into the
// .html as data: URIs, so the paper is one self-contained file you can email or print to PDF.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = process.argv[2];
// Optional Applitools header: --header=applitools [--logo=<file.svg|png>]. Chips come from a line in the .md:
//   <!-- chips: Label: value | Label: value -->
const opt = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const HEADER = opt('header') === 'applitools';
const LOGO = opt('logo') ?? (HEADER ? fileURLToPath(new URL('./applitools-icon.png', import.meta.url)) : undefined);
if (!src?.endsWith('.md')) throw new Error('usage: node scripts/report-paper.mjs <report.md>');
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const inlineImage = (ref) => {
  if (/^(https?:|data:)/.test(ref)) return ref;
  const file = resolve(dirname(src), decodeURI(ref));
  if (!existsSync(file) || !MIME[extname(file).toLowerCase()]) { console.warn('not inlined (missing or unknown type):', ref); return ref; }
  return `data:${MIME[extname(file).toLowerCase()]};base64,${readFileSync(file).toString('base64')}`;
};
const md = readFileSync(src, 'utf8').replace(/(!\[[^\]]*\]\()([^)\s]+)(\))/g, (_, a, ref, c) => a + inlineImage(ref) + c);
const title = (md.match(/^# (.+)$/m)?.[1] ?? 'Report').replace(/[<>&]/g, '');
const chips = (md.match(/<!--\s*chips:\s*(.+?)\s*-->/)?.[1] ?? '').split('|').map((c) => c.trim()).filter(Boolean);
// The icon is the bundled applitools-icon.png unless --logo= supplies another. Palette from applitools.com: teal #03a39a, deep blue #01749e, navy #16233d, sky #71d9fe.
const STAND_IN = '<svg viewBox="0 0 48 48" width="44" height="44" role="img" aria-label="Applitools"><rect width="48" height="48" rx="11" fill="#0B5FFF"/><path d="M7 24c4.5-8 10.5-12 17-12s12.5 4 17 12c-4.5 8-10.5 12-17 12S11.5 32 7 24z" fill="#fff"/><circle cx="24" cy="24" r="7.5" fill="#0B5FFF"/><circle cx="26.5" cy="21.5" r="2.3" fill="#fff"/></svg>';
const logoHtml = LOGO && existsSync(LOGO) ? `<img src="data:${MIME[extname(LOGO).toLowerCase()] ?? 'image/png'};base64,${readFileSync(LOGO).toString('base64')}" alt="Applitools" width="44" height="44">` : STAND_IN;
const headerHtml = HEADER ? `<header class="ap"><div class="ap-id">${logoHtml}<div><div class="ap-name">Applitools</div><div class="ap-kind">Eyes &middot; MCP activity report</div></div></div>${chips.length ? `<ul class="ap-chips">${chips.map((c) => { const [k, ...v] = c.split(':'); return `<li><span>${k.trim()}</span>${v.join(':').trim().replace(/[<>&]/g, '')}</li>`; }).join('')}</ul>` : ''}</header>` : '';
const headerCss = HEADER ? `:root{--ink:#16233d;--ink-2:#3C4A63;--cream:#EEF4F6;--paper:#FFFFFF;--red:#01749e;--gold:#03a39a;--line:#D3DEE3}
.bar{background:linear-gradient(90deg,#03a39a,#71d9fe)}
.ap{margin:-40px 0 32px;padding:22px 40px;background:#16233d;color:#fff;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px}
.ap-id{display:flex;align-items:center;gap:14px}.ap-id img,.ap-id svg{border-radius:50%}.ap-name{font-weight:700;font-size:20px;letter-spacing:.02em}.ap-kind{font-size:13px;color:#71d9fe;text-transform:uppercase;letter-spacing:.08em}
.ap-chips{list-style:none;margin:0;padding:0;display:flex;flex-wrap:nowrap;gap:6px;width:100%;overflow-x:auto}.ap-chips li{font-size:12px;white-space:nowrap;background:#1F3358;border:1px solid #03a39a;border-radius:999px;padding:3px 10px}.ap-chips span{color:#71d9fe;margin-right:6px}
h2{border-top-color:#03a39a}
main>.ap{margin-left:0;margin-right:0}
@media print{.ap,.bar{-webkit-print-color-adjust:exact;print-color-adjust:exact}}` : '';
const MARKED = readFileSync(fileURLToPath(new URL('./vendor/marked.min.js', import.meta.url)), 'utf8');
const hasMermaid = /^```mermaid/m.test(md);
const embedded = JSON.stringify(md).replace(/</g, '\\u003c');

writeFileSync(src.replace(/\.md$/, '.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@300;400;500;700;900&family=Roboto+Mono&display=swap">
<style>
:root{--ink:#1B1512;--ink-2:#4A3F38;--cream:#F6F0E4;--paper:#FFFDF8;--red:#C8102E;--gold:#F2A900;--line:#D9CDB6}
body{margin:0;background:var(--cream);color:var(--ink);font:400 16px/1.6 Roboto,Arial,sans-serif}
main{max-width:860px;margin:0 auto;padding:56px 16px 96px;background:var(--paper)}
main>*{margin-left:40px;margin-right:40px}
.bar{height:8px;background:var(--red);margin:0 0 40px}
h1{font-size:34px;line-height:1.2;font-weight:900;margin-top:0}
h2{font-size:22px;border-top:2px solid var(--ink);padding-top:16px;margin-top:40px}
h3{font-size:17px;color:var(--ink-2)}
a{color:var(--red)}
table{border-collapse:collapse;width:calc(100% - 80px);font-size:13px;margin:16px 40px}
th{background:var(--ink);color:var(--cream);text-align:left}
th,td{padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}
td img{width:100%;height:auto;border:1px solid var(--line)}
img{max-width:100%}
code{font:13px 'Roboto Mono',monospace;background:var(--cream);padding:1px 4px}
pre{background:var(--ink);color:var(--cream);padding:16px;overflow-x:auto}
pre code{background:none;color:inherit;padding:0}
blockquote{border-left:4px solid var(--gold);margin-left:40px;padding-left:16px;color:var(--ink-2)}
.mermaid{background:var(--paper);text-align:center}
@media (max-width:640px){main>*{margin-left:0;margin-right:0}table{width:100%;margin:16px 0;display:block;overflow-x:auto}}
@media print{body{background:#fff}main{max-width:none;padding:0}h2{break-after:avoid}table,img,pre,.mermaid{break-inside:avoid}a{color:var(--ink)}}
#doc img{cursor:zoom-in}
#lb{position:fixed;inset:0;background:rgba(27,21,18,.94);display:none;flex-direction:column;z-index:99;padding:16px 24px 20px;box-sizing:border-box;color:var(--cream)}
#lb.on{display:flex}
#lb .bar2{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding-right:48px;min-height:34px}
#lb .chip{border:1px solid var(--cream);background:none;color:var(--cream);border-radius:16px;padding:3px 12px;font:500 13px Roboto,Arial,sans-serif;cursor:pointer}
#lb .chip.on{background:var(--gold);border-color:var(--gold);color:var(--ink)}
#lb .sep{opacity:.5;font-size:12px;margin:0 4px}
#lb .panes{flex:1;min-height:0;display:flex;gap:16px;justify-content:center;align-items:stretch;margin-top:12px}
#lb figure{flex:1 1 0;min-width:0;margin:0;display:flex;flex-direction:column;align-items:center}
#lb figure img{max-width:100%;max-height:calc(100% - 28px);width:auto;height:auto;object-fit:contain;background:#fff;box-shadow:0 8px 40px rgba(0,0,0,.5)}
#lb figcaption{font-size:13px;margin-top:8px}
#lb .x{position:fixed;top:10px;right:16px;background:none;border:0;color:var(--cream);font-size:32px;line-height:1;cursor:pointer}
#lb .hint{font-size:12px;opacity:.6;text-align:center;margin-top:8px}
@media print{#lb{display:none!important}}
${headerCss}
</style></head>
<body><main><div class="bar"></div>${headerHtml}<div id="doc"></div></main>
<div id="lb" role="dialog" aria-modal="true" aria-label="Image viewer"><button class="x" type="button" aria-label="Close">&times;</button><div class="bar2"></div><div class="panes"></div><div class="hint"></div></div></div>
<script>${MARKED}</script>
${hasMermaid ? '<script src="https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.min.js"></script>' : ''}
<script>
const md = ${embedded};
const doc = document.getElementById('doc');
doc.innerHTML = marked.parse(md);
doc.querySelectorAll('pre code.language-mermaid').forEach((c) => {
  const d = document.createElement('div'); d.className = 'mermaid'; d.textContent = c.textContent;
  c.parentElement.replaceWith(d);
});
// Click an image to open it large. In a table row, the viewer shows the images that belong together
// side by side (design vs code, diff before vs after) and a chip per column to pick any other combination.
// Esc / click outside / x closes; left and right arrows move to the previous or next row.
const lb = document.getElementById('lb'), panes = lb.querySelector('.panes'), chips = lb.querySelector('.bar2'), hint = lb.querySelector('.hint');
const heads = (tbl) => [...tbl.querySelectorAll('thead th')].map((t) => t.textContent.trim());
const rows = [];   // { items: [{src, alt, label}] }
doc.querySelectorAll('img').forEach((img) => {
  const td = img.closest('td');
  if (!td) { rows.push({ items: [{ src: img.src, alt: img.alt, label: img.alt || 'Image' }], imgs: [img] }); return; }
  const tr = td.parentElement; let r = tr._row;
  if (!r) { const h = heads(tr.closest('table')); r = tr._row = { items: [], imgs: [], h }; rows.push(r); }
  const col = [...tr.children].indexOf(td);
  r.items.push({ src: img.src, alt: img.alt, label: (r.h[col] || img.alt || 'Image') });
  r.imgs.push(img);
});
const PAIRS = [[/design/i, /code before|before/i], [/diff before/i, /diff after/i], [/before/i, /after/i]];
function defaultSel(r, clicked) {
  if (r.items.length < 2) return [0];
  const L = r.items.map((x) => x.label);
  for (const [a, b] of PAIRS) {
    const ia = L.findIndex((l) => a.test(l)), ib = L.findIndex((l, k) => k !== ia && b.test(l));
    if (ia >= 0 && ib >= 0 && (clicked === ia || clicked === ib)) return [ia, ib].sort((x, y) => x - y);
  }
  return [clicked, (clicked + 1) % r.items.length].sort((x, y) => x - y);
}
let curRow = -1, sel = [];
function render() {
  const r = rows[curRow];
  chips.innerHTML = '';
  if (r.items.length > 1) r.items.forEach((it, k) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip' + (sel.includes(k) ? ' on' : ''); b.textContent = it.label;
    b.onclick = (e) => { e.stopPropagation(); sel = sel.includes(k) ? (sel.length > 1 ? sel.filter((x) => x !== k) : sel) : [...sel, k].sort((x, y) => x - y); render(); };
    chips.appendChild(b);
  });
  panes.innerHTML = '';
  sel.forEach((k) => {
    const f = document.createElement('figure'), im = document.createElement('img'), c = document.createElement('figcaption');
    im.src = r.items[k].src; im.alt = r.items[k].alt; c.textContent = r.items[k].label; f.append(im, c); panes.appendChild(f);
  });
  hint.textContent = (rows.length > 1 ? 'Left/right: previous/next figure row · ' : '') + 'Esc: close' + (r.items.length > 1 ? ' · tap a name above to add or remove an image' : '');
}
function open(row, clicked, keep) { curRow = (row + rows.length) % rows.length; const r = rows[curRow]; sel = keep && keep.every((k) => k < r.items.length) && r.items.length > 1 ? keep : defaultSel(r, clicked); render(); lb.classList.add('on'); }
doc.addEventListener('click', (e) => {
  const img = e.target.closest('img'); if (!img) return;
  const ri = rows.findIndex((r) => r.imgs.includes(img)); if (ri < 0) return;
  e.preventDefault(); open(ri, rows[ri].imgs.indexOf(img));
});
lb.addEventListener('click', (e) => { if (!e.target.closest('figure, .chip')) lb.classList.remove('on'); });
document.addEventListener('keydown', (e) => {
  if (!lb.classList.contains('on')) return;
  if (e.key === 'Escape') lb.classList.remove('on');
  else if (e.key === 'ArrowRight') open(curRow + 1, 0, sel);
  else if (e.key === 'ArrowLeft') open(curRow - 1, 0, sel);
});
if (window.mermaid) { mermaid.initialize({ startOnLoad: false, theme: 'neutral' }); mermaid.run(); }
</script></body></html>
`);
console.log('wrote', src.replace(/\.md$/, '.html'));
