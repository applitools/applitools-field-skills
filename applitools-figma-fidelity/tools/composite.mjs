// Combine labelled crops into one PNG so a client that cannot render inline images can still Read them.
//
// usage: node composite.mjs [--side] [--scale=N] out.png diff.png baseline.png checkpoint.png [more triples...]
//   default   stacked, top to bottom (use for areas ~700 px wide or wider)
//   --side    side by side, left to right; each triple is one row (use for areas narrower than ~700 px,
//             judged before any upscaling)
//   --scale=N nearest-neighbour upscale of every crop by integer N (default 1), so 1 px offsets stay sharp
// Labels cycle DIFF / BASELINE / CHECKPOINT, so pass each triple in that order.
// Needs `sharp`: resolved from this script's folder first (Node walks up to the repo root's node_modules),
// then from the current directory; if neither has it, install it in a scratch directory and run from there.
// Exit code 0 on success, 1 on a usage error or a missing `sharp`.
import { createRequire } from 'node:module';
import { join } from 'node:path';

function loadSharp() {
  for (const base of [import.meta.url, join(process.cwd(), 'noop.js')]) {
    try { return createRequire(base)('sharp'); } catch {}
  }
  console.error('composite.mjs: cannot find `sharp` (install it in a scratch directory and run from there)');
  process.exit(1);
}
const sharp = loadSharp();

const args = process.argv.slice(2);
const side = args.includes('--side');
const scale = Math.max(1, Math.floor(Number((args.find((a) => a.startsWith('--scale=')) || '--scale=1').split('=')[1]) || 1));
const [out, ...files] = args.filter((a) => !a.startsWith('--'));
if (!out || files.length === 0) {
  console.error('usage: composite.mjs [--side] [--scale=N] out.png diff.png baseline.png checkpoint.png ...');
  process.exit(1);
}

const labels = ['DIFF', 'BASELINE', 'CHECKPOINT'];
const LABEL_H = 20, GAP = 6;
const label = (text) => Buffer.from(
  `<svg width="160" height="${LABEL_H}"><rect width="160" height="${LABEL_H}" fill="#000"/>` +
  `<text x="4" y="15" font-size="14" fill="#0f0" font-family="Arial">${text}</text></svg>`);

if (files.length % 3) {
  console.error('need triples of (diff, baseline, checkpoint) images: got ' + files.length);
  process.exit(1);
}
const panels = [];
for (let i = 0; i < files.length; i++) {
  const m = await sharp(files[i]).metadata();
  const w = m.width * scale, h = m.height * scale;
  const input = scale === 1 ? files[i] : await sharp(files[i]).resize(w, h, { kernel: 'nearest' }).png().toBuffer();
  panels.push({ input, w: Math.max(w, 160), h, text: labels[i % 3] });
}

const parts = [];
let W = 0, H = 0;
if (side) {
  // one row per triple, panels left to right
  let y = 0;
  for (let r = 0; r < panels.length; r += 3) {
    const row = panels.slice(r, r + 3);
    let x = 0, rowH = 0;
    for (const p of row) {
      parts.push({ input: label(p.text), top: y, left: x });
      parts.push({ input: p.input, top: y + LABEL_H, left: x });
      x += p.w + GAP; rowH = Math.max(rowH, LABEL_H + p.h);
    }
    W = Math.max(W, x - GAP); y += rowH + GAP;
  }
  H = y - GAP;
} else {
  let y = 0;
  for (const p of panels) {
    parts.push({ input: label(p.text), top: y, left: 0 });
    parts.push({ input: p.input, top: y + LABEL_H, left: 0 });
    y += LABEL_H + p.h + GAP; W = Math.max(W, p.w);
  }
  H = y - GAP;
}
await sharp({ create: { width: W, height: H, channels: 3, background: '#888' } }).composite(parts).png().toFile(out);
