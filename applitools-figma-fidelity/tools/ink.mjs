// Measure where the "ink" is in two crops (baseline vs checkpoint): bounding box and centroid of non-background pixels.
// A glyph 1 px off inside a correct box shows up here and nowhere in DOM rects or area counts.
// usage: node ink.mjs baseline.png checkpoint.png [threshold=40]
import sharp from 'sharp';
const [a, b, t = '40'] = process.argv.slice(2);
if (!a || !b) { console.error('usage: ink.mjs baseline.png checkpoint.png [threshold]'); process.exit(1); }
async function ink(file) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const bg = [data[0], data[1], data[2]]; // top-left pixel = background
  let n = 0, sx = 0, sy = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const i = (y * info.width + x) * 3;
    if (Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) > +t) {
      n++; sx += x; sy += y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  return { w: info.width, h: info.height, ink: n, bbox: [x0, y0, x1, y1], centroid: n ? [+(sx / n).toFixed(2), +(sy / n).toFixed(2)] : null };
}
const [A, B] = [await ink(a), await ink(b)];
console.log('baseline  ', JSON.stringify(A)); console.log('checkpoint', JSON.stringify(B));
if (A.centroid && B.centroid) console.log('centroid delta (checkpoint - baseline):', +(B.centroid[0] - A.centroid[0]).toFixed(2), +(B.centroid[1] - A.centroid[1]).toFixed(2));
