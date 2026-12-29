// embed.mjs — copies probe-lib.js into every library step of a spec or flows file, so the file (and the Autonomous
// step a push writes) carries the current library. Run it after every edit to probe-lib.js, then diff/push each
// library flow.
//
//   node "<skill>/probe/embed.mjs" <spec.mjs>
//
// A library step is found by its label, in either form:
//   await eyes.run(js('probe library: load once', `
//   (function () { ... })()`));
//   await eyes.run(`before each step execute javascript
//   // probe library: load once
//   (function () { ... })()`);
// The library ends at the first later line that
//   - starts with "})()`": a plain step (the template's closing backtick shares the library's last line), or
//   - is exactly "})()" or "})();": a library-plus-overlay step, where a "// overlay: <name>" line and the overlay
//     wrapper follow the library.
// The search never runs past the next label; reaching one first, or the end of the file, is refused.
// The library text is replaced and everything after it is kept byte for byte. A plain step keeps ending in "})()`".
// An overlay step's library is always followed by ";" (written here, so a hand edit cannot lose it): without it the
// wrapper's parentheses call the library's return value and throw a TypeError. Measured in Autonomous 2026-12-10:
// a two-statement pre-step runs both statements and returns the second one's value. The library is escaped for a template literal (backslash, backtick, "${"), so the string the file sends
// is the library byte for byte. Every refusal happens before any write.
import fs from 'node:fs';

const LABEL = 'probe library: load once';
const HEADS = [`js('${LABEL}', \`\n`, `execute javascript\n// ${LABEL}\n`];

// Returns the edited text and the step count, or throws with the reason (before anything is written).
function embedAll(s, lib, file) {
  const starts = [];
  for (const h of HEADS) {
    for (let i = s.indexOf(h); i >= 0; i = s.indexOf(h, i + 1)) starts.push(i + h.length);
  }
  starts.sort((x, y) => x - y);
  if (!starts.length) throw new Error(`library step not found in ${file} (label "${LABEL}")`);
  const edits = [];
  for (const start of starts) {
    let pos = start, end = -1, overlay = false;
    while (pos < s.length) {
      const nl = s.indexOf('\n', pos);
      const line = s.slice(pos, nl < 0 ? s.length : nl);
      if (line.includes(LABEL)) break;
      if (line === '})()' || line === '})();') { end = pos + line.length; overlay = true; break; }
      if (line.startsWith('})()`')) { end = pos + '})()'.length; break; }
      if (nl < 0) break;
      pos = nl + 1;
    }
    if (end < 0) {
      const at = s.slice(0, start).split('\n').length;
      throw new Error(`library step at line ${at} of ${file} has no "})()" line before the next label or the end of the file`);
    }
    edits.push({ start, end, text: overlay ? `${lib};` : lib });
  }
  let out = '';
  let from = 0;
  for (const e of edits) { out += s.slice(from, e.start) + e.text; from = e.end; }
  return { text: out + s.slice(from), count: edits.length };
}

const spec = process.argv[2];
if (!spec) { console.error('usage: node embed.mjs <spec.mjs>'); process.exit(2); }
const lib = fs.readFileSync(new URL('./probe-lib.js', import.meta.url), 'utf8').trimEnd()
  .replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
let result;
try {
  result = embedAll(fs.readFileSync(spec, 'utf8'), lib, spec);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
fs.writeFileSync(spec, result.text);
console.log(`embedded probe-lib.js (${lib.split('\n').length} lines) into ${result.count} library step${result.count === 1 ? '' : 's'} of ${spec}`);
