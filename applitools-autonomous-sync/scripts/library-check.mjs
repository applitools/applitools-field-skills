// library-check.mjs — does every step that calls a probe library function run after a step that loads the library?
// Not a command: diff-autonomous-test.mjs (before a push) and find-init-flow.mjs import it. No dependencies.
// It reads JavaScript with a small scanner, not a parser; `--no-library-check` on the push is the way past a wrong
// answer.
import fs from 'node:fs';
import vm from 'node:vm';

let skill;
// The version and the function names of the skill's library, asked from the library itself.
export function skillLibrary() {
  if (skill) return skill;
  const w = { document: { addEventListener() {}, querySelectorAll() { return []; }, documentElement: null }, addEventListener() {} };
  w.window = w;
  vm.runInNewContext(fs.readFileSync(new URL('../probe/probe-lib.js', import.meta.url), 'utf8'), w);
  skill = { version: w.__ap.v, names: [...w.__ap.names] };
  return skill;
}

// null, or { pre, code }: pre = "before each step", code = the JavaScript.
export function jsStep(instruction) {
  const m = String(instruction ?? '').match(/^\s*(before\s+each\s+step\s+)?(?:execute\s+javascript|evaluate\s+js)\b\s*([\s\S]*)$/i);
  return m && { pre: !!m[1], code: m[2] };
}

const cache = new Map();
// Two copies of the code, each as long as the original: noComments has the comments blanked; code also has the
// strings and regex literals blanked. The code inside a template's ${} is kept.
export function readCode(src) {
  if (cache.has(src)) return cache.get(src);
  const keep = src.split(''), code = src.split('');
  const blank = (arr, from, to) => { for (let k = from; k < to && k < arr.length; k++) if (arr[k] !== '\n') arr[k] = ' '; };
  const stack = []; // open braces; '`' marks the `${` of a template
  let i = 0, before = '', gap = false; // before: the last word or signs of real code, to tell a regex from a division
  const template = (from) => { // from: just after the ` or the }
    let j = from;
    while (j < src.length) {
      if (src[j] === '\\') { j += 2; continue; }
      if (src[j] === '`') { blank(code, from, j + 1); before = 'x'; return j + 1; }
      if (src[j] === '$' && src[j + 1] === '{') { blank(code, from, j + 1); stack.push('`'); before = '{'; return j + 2; }
      j++;
    }
    blank(code, from, j);
    return j;
  };
  while (i < src.length) {
    const c = src[i], two = src.slice(i, i + 2);
    if (two === '//' || two === '/*') {
      const e = two === '//' ? src.indexOf('\n', i) : src.indexOf('*/', i + 2);
      const end = e < 0 ? src.length : two === '//' ? e : e + 2;
      blank(keep, i, end); blank(code, i, end);
      i = end;
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      blank(code, i, j + 1); before = 'x';
      i = j + 1;
    } else if (c === '`') {
      code[i] = ' ';
      i = template(i + 1);
    } else if (c === '/' && (before === '' || (/[(,=:[!&|?{};+\-*%<>~^}]$/.test(before) && !/(?:\+\+|--)$/.test(before))
      || /^(?:return|typeof|case|in|of|delete|void|throw|else|do)$/.test(before))) {
      let j = i + 1, cls = false;
      for (; j < src.length && src[j] !== '\n'; j++) {
        if (src[j] === '\\') { j++; continue; }
        if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false;
        else if (src[j] === '/' && !cls) break;
      }
      j++;
      while (/[a-z]/i.test(src[j] ?? '')) j++;
      blank(code, i, j); before = 'x';
      i = j;
    } else if (c === '}' && stack.pop() === '`') {
      code[i] = ' ';
      i = template(i + 1);
    } else {
      if (c === '{') stack.push('{');
      const word = /[\w$]/;
      if (/\s/.test(c)) gap = true;
      else {
        if (word.test(c)) before = !gap && word.test(before.slice(-1)) ? before + c : c;
        else before = gap || word.test(before.slice(-1)) ? c : before.slice(-1) + c;
        gap = false;
      }
      i++;
    }
  }
  const r = { noComments: keep.join(''), code: code.join('') };
  cache.set(src, r);
  return r;
}

// null, or the library this code loads. has(name): this copy knows the function (an older one may not).
export function heldLibrary(code) {
  const text = readCode(code).noComments;
  const v = text.match(/\bwindow\.__ap\s*=\s*\{\s*v\s*:\s*(\d+)/);
  return v && { version: Number(v[1]), has: (name) => new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(text) };
}

const nameRe = (names) => `(${names.map((n) => n.replace(/\$/g, '\\$&')).join('|')})(?![\\w$])`;
// Index just after the bracket that closes the one at `open`.
function closed(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if ('([{'.includes(code[i])) depth++;
    else if (')]}'.includes(code[i]) && --depth === 0) return i + 1;
  }
  return code.length;
}

// The library functions this code calls, in order: name(…), window.name(…), and as "__ap.<name>" every __ap.<any
// name>(…) (the library keeps older names there) and __ap.<any name> = …, which needs the library just the same.
export function libraryCalls(src, names) {
  const { code } = readCode(src);
  const calls = [];
  const re = new RegExp(`(?<![\\w$#])(?<!(?<!\\.\\.)\\.\\s*)(window\\s*\\.\\s*)?(?:__ap\\s*\\.\\s*([\\w$]+)|${nameRe(names)})\\s*(\\(|=(?![=>]))`, 'g');
  for (const m of code.matchAll(re)) {
    if (m[2]) { calls.push(`__ap.${m[2]}`); continue; }
    if (m[4] === '=') continue;
    if (!m[1]) {
      if (/\bfunction\s*\*?\s*$/.test(code.slice(0, m.index))) continue;
      if (/^\s*\{/.test(code.slice(closed(code, m.index + m[0].length - 1)))) continue; // method shorthand
    }
    calls.push(m[3]);
  }
  return calls;
}

// Which of the names the user's own code defines (so a call to one is not a call to the library).
export function ownDefinitions(src, names) {
  const { code } = readCode(src);
  const own = new Set();
  const N = nameRe(names);
  const add = (re) => { for (const m of code.matchAll(new RegExp(re, 'g'))) own.add(m[1]); };
  add(`\\bfunction\\s*\\*?\\s*${N}\\s*\\(`);
  add(`(?<![\\w$.#])(?:window\\s*\\.\\s*)?${N}\\s*=(?!=)`); // also the one parameter of `x => …`
  add(`[{,]\\s*${N}\\s*:\\s*(?:async\\b\\s*)?(?:function\\b|[\\w$]+\\s*=>)`);
  for (const m of code.matchAll(new RegExp(`[{,]\\s*${N}\\s*:\\s*(?:async\\s*)?\\(`, 'g'))) {
    if (/^\s*=>/.test(code.slice(closed(code, m.index + m[0].length - 1)))) own.add(m[1]);
  }
  for (const m of code.matchAll(new RegExp(`(?<![\\w$.#])${N}\\s*\\(`, 'g'))) { // method shorthand
    if (/^\s*\{/.test(code.slice(closed(code, m.index + m[0].length - 1)))) own.add(m[1]);
  }
  for (const m of code.matchAll(/\bwindow\s*\[(\s+)\]\s*=(?!=)/g)) {
    const at = m.index + m[0].indexOf('[') + 1;
    const key = src.slice(at, at + m[1].length).match(/^\s*(['"`])([\w$]+)\1\s*$/)?.[2];
    if (names.includes(key)) own.add(key);
  }
  for (const m of code.matchAll(/\bfunction\b[\s*\w$]*\(([^()]*)\)|\(([^()]*)\)\s*=>/g)) {
    for (const p of (m[1] ?? m[2]).split(',')) {
      const name = p.split('=')[0].match(new RegExp(`(?<![\\w$])${N}`))?.[1];
      if (name) own.add(name);
    }
  }
  return own;
}

// Walk the steps a push would save. Returns { problems, warnings, notes }: lists of sentences.
//   steps       the saved-form steps, in order
//   label(i)    how to name step i ("S12", "A3")
//   hook        the test's own data.bcs_hook
//   id          the test's own id, so a flow that calls it back ends
//   readFlow    async (id) => { def } or { error }
//   specFlow    (i) => the texts of the eyes.run calls of the flow function that step i calls in the spec, or null
export async function checkSteps(steps, { label, hook, id, readFlow, specFlow = () => null }) {
  const problems = new Set(), warnings = new Set(), notes = new Set();
  const loaders = []; // { version, has, pre, path, gone, where }
  const own = new Set(); // names the user's JavaScript defined so far
  const unread = []; // flows that could not be read: { text, path }
  const flows = new Map();
  let missing = false;

  // A path is the list of conditional branches a step sits in. A loader counts for sure where all of its branches
  // are the user's too, and not at all in the other branch of the same condition.
  const within = (inner, outer) => outer.every((b) => inner.some((x) => x.id === b.id));
  const apart = (a, b) => a.some((x) => b.some((y) => x.root === y.root && x.id !== y.id));

  const use = (name, where, path) => {
    if (own.has(name)) return;
    const near = loaders.filter((l) => !apart(l.path, path));
    const able = near.filter((l) => l.has(name.replace(/^__ap\./, '')));
    if (able.some((l) => !l.gone && within(path, l.path))) return;
    if (able.length) {
      const l = able.findLast((x) => !x.gone) ?? able.at(-1);
      warnings.add(l.gone
        ? `${name} at ${where}: the library was loaded by a plain step (${l.where}) and a page load since then removes it; load it with a \`before each step\` step`
        : `${name} at ${where}: the library is loaded only inside a condition (${l.where}), so it may be missing here`);
      return;
    }
    const lost = unread.filter((u) => !apart(u.path, path));
    if (lost.length) { for (const u of lost) problems.add(`${name} at ${where}: ${u.text}, so cannot tell whether the library is loaded`); return; }
    if (near.length) {
      const l = near.at(-1);
      problems.add(`${name} at ${where}: the loaded library (${l.where}) is v${l.version} and does not have it; the skill has v${skillLibrary().version}. Other tests may share that flow: update it only after the user says yes`);
      return;
    }
    missing = true;
    problems.add(`${name} at ${where}: no step before it loads the library`);
  };
  const load = (held, pre, path, where) => loaders.push({ ...held, pre, path, where, gone: false });

  const walk = async (list, { at, path, ids, skipOpen, top }) => {
    const byId = new Map(list.map((s) => [s.id, s]));
    const branches = (st) => {
      const out = [];
      for (let p = byId.get(st.props?.parent_step_id); p && !out.some((b) => b.id === p.id); p = byId.get(p.props?.parent_step_id)) {
        out.push({ id: p.id, root: p.props?.root_if_step_id ?? p.id });
      }
      return [...path, ...out];
    };
    for (const [i, st] of list.entries()) {
      const where = at(i), here = branches(st);
      if (st.type === 'openpage') {
        if (!(i === 0 && skipOpen)) for (const l of loaders) if (!l.pre) l.gone = true;
        continue;
      }
      if (st.subtype === 'call program') {
        const flowId = st.props?.testsuite_def_id;
        const name = st.instruction?.match(/^run\s+"(.*)"\s*$/)?.[1] ?? st.instruction;
        if (flowId && ids.includes(flowId)) continue;
        if (!flows.has(flowId)) flows.set(flowId, flowId ? await readFlow(flowId) : { error: 'the step has no test id' });
        const { def, error } = flows.get(flowId);
        const inner = def?.resource?.data?.steps;
        const count = loaders.length;
        if (Array.isArray(inner)) {
          await walk(inner, { at: (n) => `step ${n + 1} of flow "${name}", called at ${where}`, path: here, ids: [...ids, flowId],
            skipOpen: !st.props?.run_initial_navigation });
        }
        if (loaders.length > count) continue;
        const why = Array.isArray(inner) ? null : `could not read flow "${name}" (${error ?? 'it has no steps'})`;
        const js = ((top && specFlow(i)) || []).map(jsStep).find((x) => x && heldLibrary(x.code));
        if (js) {
          load(heldLibrary(js.code), js.pre, here, where);
          warnings.add(`${where}: ${why ?? `the saved flow "${name}" does not hold the library yet`}; its function in the spec does, so push that flow first`);
        } else if (why) {
          unread.push({ text: why, path: here });
          notes.add(`${where}: ${why}`);
        }
        continue;
      }
      const js = st.type === 'nlp' ? jsStep(st.instruction) : null;
      if (!js) continue;
      const held = heldLibrary(js.code);
      if (held) { load(held, js.pre, here, where); continue; }
      const { names } = skillLibrary();
      for (const n of ownDefinitions(js.code, names)) own.add(n);
      for (const n of new Set(libraryCalls(js.code, names))) use(n, where, here);
    }
  };

  if (hook?.enabled && hook.value) {
    const held = heldLibrary(String(hook.value));
    if (held) load(held, true, [], "the test's init JavaScript");
  }
  await walk(steps, { at: label, path: [], ids: id ? [id] : [], skipOpen: false, top: true });
  return { problems: [...problems], warnings: [...warnings], notes: problems.size ? [] : [...notes], missing };
}
