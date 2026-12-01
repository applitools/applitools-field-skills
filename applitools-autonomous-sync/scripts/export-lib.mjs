// Pure helpers for export-autonomous-app.mjs: normalization, secret redaction, slugs and
// paths, the change planner and audit-history routing. No I/O, no dependencies.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Fields a run (not a save) changes. Measured list: tests/autonomous-export/fixtures/run-churn.md.
export const VOLATILE = {
  metadata: ['version', 'updated_at', 'user_updated_at'],
  resource: ['cursor_val'],
  resourcePrefixes: ['last_run_'],
};

// Every saved secret value -> "***". A secret is stored as
//   secrets: { parts: [{ pos, text: <ciphertext>, length }], version }
// (measured on a login test, 2026-11-06). Any `secrets.parts` object at any depth
// is redacted; then every other occurrence of a collected ciphertext, in any string, is too.
const SECRET_SHAPE = /^[0-9a-f]{64}$/;

export function redactSecrets(input) {
  const def = structuredClone(input);
  const found = new Set();
  const collect = (v) => {
    if (Array.isArray(v)) return v.forEach(collect);
    if (!isObj(v)) return;
    if (isObj(v.secrets) && Array.isArray(v.secrets.parts)) {
      for (const p of v.secrets.parts) {
        if (typeof p?.text === 'string' && p.text !== '***') found.add(p.text);
        if (isObj(p) && 'text' in p) p.text = '***';
      }
    }
    Object.values(v).forEach(collect);
  };
  collect(def);
  // The measured ciphertext shape (64 lowercase hex). Any string of exactly that shape is
  // treated as a secret wherever it sits; the live Scheduling Alcemy export held no other one.
  const shape = (v) => {
    if (typeof v === 'string') { if (SECRET_SHAPE.test(v)) found.add(v); return; }
    if (Array.isArray(v)) return v.forEach(shape);
    if (isObj(v)) Object.values(v).forEach(shape);
  };
  shape(def);
  const ciphertexts = [...found];
  const scrub = (v) => {
    if (typeof v === 'string') return ciphertexts.reduce((s, c) => s.split(c).join('***'), v);
    if (Array.isArray(v)) return v.map(scrub);
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x)]));
    return v;
  };
  return { def: ciphertexts.length ? scrub(def) : def, ciphertexts };
}

const dropPrefixed = (v, prefixes) => {
  if (Array.isArray(v)) return v.map((x) => dropPrefixed(x, prefixes));
  if (!isObj(v)) return v;
  return Object.fromEntries(Object.entries(v)
    .filter(([k]) => !prefixes.some((p) => k.startsWith(p)))
    .map(([k, x]) => [k, dropPrefixed(x, prefixes)]));
};

// The definition as exported: run churn dropped, secrets redacted, each flow call
// annotated with the called test's name (props._export_called_test_name; a future
// restore strips _export_* keys). Step ids are kept as saved.
export function normalizeDef(input, nameById) {
  const { def } = redactSecrets(input);
  for (const k of VOLATILE.metadata) delete def.metadata[k];
  for (const k of VOLATILE.resource) delete def.resource[k];
  const out = dropPrefixed(def, VOLATILE.resourcePrefixes);
  const annotate = (v) => {
    if (Array.isArray(v)) return v.forEach(annotate);
    if (!isObj(v)) return;
    if (isObj(v.props) && typeof v.props.testsuite_def_id === 'string') {
      const id = v.props.testsuite_def_id;
      v.props._export_called_test_name = nameById.get(id) ?? `<unknown: ${id.slice(0, 8)}>`;
    }
    Object.values(v).forEach(annotate);
  };
  annotate(out.resource?.data);
  return out;
}

const sortKeys = (v) => {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (!isObj(v)) return v;
  return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
};

// Keys sorted recursively, arrays in saved order, 2-space indent (0 = one line), trailing newline.
export function stableJson(value, indent = 2) {
  return JSON.stringify(sortKeys(value), null, indent) + (indent ? '\n' : '');
}

// Lower case; each run of non-alphanumerics -> '-'; trimmed. '' when nothing is left.
export function slugify(name) {
  return String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// id -> { dir: 'tests'|'flows', base }. Same slug in the same dir: every one gets -<id8>.
// No slug: test-<id8>. Order-independent.
export function assignPaths(summaries) {
  const groups = new Map();
  for (const s of summaries) {
    const dir = s.isFlow ? 'flows' : 'tests';
    const slug = slugify(s.name) || `test-${s.id.slice(0, 8)}`;
    const k = `${dir}/${slug}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ ...s, dir, slug });
  }
  const out = new Map();
  for (const g of groups.values()) {
    for (const s of g) out.set(s.id, { dir: s.dir, base: g.length > 1 ? `${s.slug}-${s.id.slice(0, 8)}` : s.slug });
  }
  return out;
}

const EXT = /(\.history\.jsonl|\.steps\.txt|\.json)$/;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const DELETED = '_deleted/';
const extOf = (p) => p.match(EXT)?.[1];
const lineCount = (s) => (s ? s.split('\n').filter(Boolean).length : 0);

// The test id embedded in an exported file, or null for any file the export does not own.
//   tests|flows/<x>.json            metadata.id
//   tests|flows/<x>.steps.txt       first line "# <name>  [<id>]"
//   tests|flows/<x>.history.jsonl   test_id on the first line
export function ownerOf(relPath, content) {
  const p = relPath.startsWith(DELETED) ? relPath.slice(DELETED.length) : relPath;
  if (!/^(tests|flows)\/[^/]+$/.test(p)) return null;
  const ext = extOf(p);
  try {
    if (ext === '.json') { const id = JSON.parse(content)?.metadata?.id; return typeof id === 'string' ? id : null; }
    const first = String(content).split('\n', 1)[0];
    if (ext === '.steps.txt') return first.match(new RegExp(`^# .*\\[(${UUID.source})\\]$`, 'i'))?.[1] ?? null;
    if (ext === '.history.jsonl') { const id = JSON.parse(first)?.test_id; return typeof id === 'string' ? id : null; }
  } catch { return null; }
  return null;
}

// What an export run would do to the app folder.
//   desired:  relPath -> content the export produces
//   existing: relPath -> content on disk (every file, _deleted/ included)
// A file moves (renamed/restored) when the same test's file with the same extension sits at
// another path; a file of a test no longer in the app moves to _deleted/ only when the list
// is complete and that id answered 404 on its own. Nothing is ever deleted or overwritten:
// a path still held by another test's file is written only once that file moves out.
// Files no test owns are never touched. Apply moves by reading every source first (a swap
// of two names is a valid plan), then writing.
export function planChanges({ desired, existing, liveIds, confirmedDeleted, listComplete }) {
  const writes = [], moved = [], evicted = [], unchanged = [], historyShrunk = [], warnings = [];
  const desiredOwner = new Map([...desired].map(([p, c]) => [p, ownerOf(p, c)]));
  const owned = [];
  for (const [path, content] of existing) {
    const owner = ownerOf(path, content);
    if (owner) owned.push({ path, owner, ext: extOf(path), deleted: path.startsWith(DELETED) });
  }
  const stays = (f) => !f.deleted && desired.has(f.path) && desiredOwner.get(f.path) === f.owner;
  const used = new Set(owned.filter(stays).map((f) => f.path));
  const occupant = new Map(owned.filter((f) => !f.deleted && desired.has(f.path) && !stays(f)).map((f) => [f.path, f]));

  // Files that leave: tests gone from the app.
  const blocked = new Set();
  for (const f of owned) {
    if (f.deleted || stays(f) || liveIds.has(f.owner)) continue;
    if (!listComplete || !confirmedDeleted.has(f.owner)) {
      warnings.push(`kept ${f.path}: test ${f.owner.slice(0, 8)} is not in the list${listComplete ? ' but did not answer 404' : ' and the list may be incomplete'}`);
      if (occupant.has(f.path)) blocked.add(f.path);
      continue;
    }
    let to = DELETED + f.path;
    if (existing.has(to) || evicted.some((m) => m.to === to)) to = to.replace(EXT, `.${f.owner.slice(0, 8)}$1`);
    evicted.push({ from: f.path, to, reason: 'deleted' });
    used.add(f.path);
  }
  // Until nothing changes: a test with any blocked path keeps ALL its files where they are,
  // and a live test's file blocks its path when it has nowhere unblocked to move to.
  for (let changed = true; changed;) {
    changed = false;
    const stuck = new Set([...blocked].map((p) => desiredOwner.get(p)).filter(Boolean));
    for (const [p, o] of desiredOwner) if (stuck.has(o) && !blocked.has(p)) { blocked.add(p); changed = true; }
    for (const f of occupant.values()) {
      if (blocked.has(f.path) || !liveIds.has(f.owner)) continue;
      const goes = !stuck.has(f.owner) && [...desired.keys()].some((p) => p !== f.path && desiredOwner.get(p) === f.owner && extOf(p) === f.ext && !blocked.has(p));
      if (!goes) { blocked.add(f.path); changed = true; }
    }
  }
  const stuckOwners = new Set([...blocked].map((p) => desiredOwner.get(p)).filter(Boolean));
  for (const o of stuckOwners) warnings.push(`test ${o.slice(0, 8)} not updated: one of its paths is still held by another test's file`);
  for (const p of blocked) warnings.push(`not written ${p}: another test's file is still there`);

  for (const [path, content] of desired) {
    if (blocked.has(path)) continue;
    const owner = desiredOwner.get(path);
    let before = occupant.has(path) ? undefined : existing.get(path);
    if (before === undefined && owner) {
      const ext = extOf(path);
      const pick = (deleted) => owned.find((f) => !used.has(f.path) && !blocked.has(f.path) && f.owner === owner && f.ext === ext && f.deleted === deleted);
      const from = pick(false) ?? pick(true);
      if (from) {
        used.add(from.path);
        moved.push({ from: from.path, to: path, reason: from.deleted ? 'restored' : 'renamed' });
        before = existing.get(from.path);
      }
    }
    if (before === content) { unchanged.push(path); continue; }
    writes.push(path);
    if (extOf(path) === '.history.jsonl' && before !== undefined && lineCount(content) < lineCount(before)) historyShrunk.push(path);
  }
  const moves = [...evicted, ...moved];
  const drift = moves.length > 0 || blocked.size > 0 || writes.some((w) => !historyShrunk.includes(w));
  return { writes, moves, unchanged, historyShrunk, warnings, drift };
}

// Audit events (testsuite_created + testsuite_updated) -> test id -> .history.jsonl content.
// Routed by data.testsuite_def_id, so renames keep one file. One sorted-key JSON object per
// line, oldest first: test_id, test_name, event_type, timestamp, user_name, changes (flags and
// counts), steps_diff (only lines whose operation is not blank), steps (created events).
// Every known ciphertext in any string becomes ***.
export function routeHistory(events, ciphertexts = []) {
  const scrub = (s) => ciphertexts.reduce((v, c) => v.split(c).join('***'), s);
  const byTest = new Map();
  const sorted = [...events].sort((a, b) => (a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : String(a.id).localeCompare(String(b.id))));
  for (const e of sorted) {
    const d = e.data ?? {};
    const id = d.testsuite_def_id;
    if (!id) continue;
    const { steps_diff, ...changes } = d.changes ?? {};
    const line = {
      test_id: id,
      test_name: d.testsuite_name,
      event_type: e.event_type,
      timestamp: e.timestamp,
      user_name: e.user_name,
      ...(d.changes ? { changes } : {}),
      ...(steps_diff ? { steps_diff: steps_diff.filter((x) => String(x.operation ?? '').trim()) } : {}),
      ...(d.steps ? { steps: d.steps } : {}),
    };
    if (!byTest.has(id)) byTest.set(id, []);
    byTest.get(id).push(scrub(stableJson(line, 0)));
  }
  return new Map([...byTest].map(([id, ls]) => [id, ls.join('\n') + '\n']));
}
