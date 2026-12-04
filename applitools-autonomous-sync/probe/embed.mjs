// embed.mjs — copies probe-lib.js into a spec's library step, so the spec (and the Autonomous step a push writes)
// carries the current library. Run it after every edit to probe-lib.js, then diff/push the library flow.
//
//   node "<skill>/probe/embed.mjs" <spec.mjs>
//
// The library step is found by its label, in either form:
//   await eyes.run(js('probe library: load once', `
//   (function () { ... })()`));
//   await eyes.run(`execute javascript
//   // probe library: load once
//   (function () { ... })()`);
// Everything from the label line to the closing "})()`" is replaced. The library is escaped for a template
// literal (backslash, backtick, "${"), so the string the spec sends is the library byte for byte.
import fs from 'node:fs';

const spec = process.argv[2];
if (!spec) { console.error('usage: node embed.mjs <spec.mjs>'); process.exit(2); }
const lib = fs.readFileSync(new URL('./probe-lib.js', import.meta.url), 'utf8').trimEnd()
  .replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
const s = fs.readFileSync(spec, 'utf8');
const heads = ["js('probe library: load once', `\n", 'execute javascript\n// probe library: load once\n'];
let a = -1, head = '';
for (const h of heads) { const i = s.indexOf(h); if (i >= 0) { a = i; head = h; break; } }
const end = '})()`';
const b = a < 0 ? -1 : s.indexOf(end, a);
if (a < 0 || b < 0) { console.error(`library step not found in ${spec} (label "probe library: load once")`); process.exit(1); }
if (s.indexOf(heads[0], a + 1) >= 0 || s.indexOf(heads[1], a + 1) >= 0) { console.error(`more than one library step in ${spec}`); process.exit(1); }
fs.writeFileSync(spec, s.slice(0, a + head.length) + lib + s.slice(b + '})()'.length));
console.log(`embedded probe-lib.js (${lib.split('\n').length} lines) into ${spec}`);
