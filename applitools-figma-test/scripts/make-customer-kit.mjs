#!/usr/bin/env node
// Builds a shareable kit for a customer: the one-file Figma spec, the frame lister, a minimal
// Playwright config, an .env.example and a README, with nothing from this repo inside.
//   node make-customer-kit.mjs --out <dir> [--figma <file url>] [--site <base url>] [--zip]
// --figma / --site pre-fill the spec and the README (the customer can still edit them).
// --zip also writes <dir>.zip next to the folder.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '..');
const args = process.argv.slice(2);
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const out = opt('--out');
if (!out) { console.error('usage: make-customer-kit.mjs --out <dir> [--figma <url>] [--site <url>] [--zip]'); process.exit(2); }

const figma = opt('--figma')?.replace(/[?#].*$/, '');
if (figma && !/figma\.com\/(design|file)\//.test(figma)) { console.error('--figma must be a Figma file URL'); process.exit(2); }
const site = opt('--site');

fs.mkdirSync(out, { recursive: true });
const read = (p) => fs.readFileSync(path.join(skill, p), 'utf8');
const put = (name, text) => fs.writeFileSync(path.join(out, name), text);

let spec = read('template/figma.spec.js');
if (figma) spec = spec.replace('<FIGMA FILE URL, without ?node-id>', figma);
if (site) spec = spec.replace('<BASE URL OF THE SITE>', site);
put('figma.spec.js', spec);
let basic = read('template/figma-basic.spec.js');
if (site) basic = basic.replace('http://localhost:3000', site);
put('figma-basic.spec.js', basic);
put('README.md', read('template/kit/README.md').replaceAll('{{FIGMA_FILE}}', figma ?? 'https://www.figma.com/design/<your file>'));
put('.env.example', read('template/kit/.env.example'));
put('playwright.config.js', read('template/kit/playwright.config.js'));
put('list-figma-frames.mjs', read('scripts/list-figma-frames.mjs'));

console.log(`kit written to ${path.resolve(out)}:`);
for (const f of fs.readdirSync(out).sort()) console.log('  ' + f);
if (opt('--zip') !== undefined || args.includes('--zip')) {
  const zip = path.resolve(out) + '.zip';
  fs.rmSync(zip, { force: true });
  execFileSync('zip', ['-qr', zip, '.'], { cwd: path.resolve(out) });
  console.log('zip: ' + zip);
}
