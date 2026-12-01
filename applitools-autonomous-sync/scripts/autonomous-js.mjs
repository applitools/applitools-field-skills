// autonomous-js v1 — copied from the applitools-autonomous-sync skill; do not edit
//
// js(label, code) builds the text of a labelled Autonomous JavaScript step:
//
//   execute javascript
//   // <label>
//   <code>
//
// Specs send it with `await eyes.run(js('<label>', `<code>`))`; the skill's diff script
// imports the original of this file, so the spec at run time and the diff build the same
// string. The code keeps its line breaks; only dedent() is applied.

// Drops leading and trailing blank lines and removes the leading whitespace shared,
// character for character, by every non-blank line. Nothing else changes.
export function dedent(code) {
  const lines = String(code).split('\n');
  const blank = (l) => /^[ \t\r\f\v]*$/.test(l);
  while (lines.length && blank(lines[0])) lines.shift();
  while (lines.length && blank(lines[lines.length - 1])) lines.pop();
  let prefix = null;
  for (const l of lines) {
    if (blank(l)) continue;
    const ws = l.match(/^[ \t]*/)[0];
    if (prefix === null) { prefix = ws; continue; }
    let i = 0;
    while (i < prefix.length && i < ws.length && prefix[i] === ws[i]) i++;
    prefix = prefix.slice(0, i);
  }
  if (!prefix) return lines.join('\n');
  return lines.map((l) => (l.startsWith(prefix) ? l.slice(prefix.length) : l)).join('\n');
}

export function js(label, code) {
  const l = String(label ?? '').trim();
  if (!l || /[\r\n]/.test(l)) throw new Error('js(): label must be one non-empty line');
  const c = dedent(code ?? '');
  if (!c.trim()) throw new Error('js(): code is empty');
  return `execute javascript\n// ${l}\n${c}`;
}
