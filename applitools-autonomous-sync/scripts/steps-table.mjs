// The numbered step table for an Autonomous test definition ({metadata, resource}),
// shared by fetch-autonomous-test.mjs (prints it) and export-autonomous-app.mjs
// (writes it as <test>.steps.txt). No dependencies.
//
//   renderHeader(def, server)               -> string[]  the six header lines (version included)
//   renderSteps(def, { indentBranches })    -> string[]  one line per step, or the pages of a
//                                                        url_list_test (two lines per page)

export function renderHeader(def, server) {
  const r = def.resource;
  const d = r.data;
  return [
    `# ${r.name}  (type ${r.type}, app "${r.application_def_name}", version ${def.metadata.version}, updated ${def.metadata.updated_at})`,
    `editor: ${server}/applications/${r.application_def_id}/tests/edit/${def.metadata.id}?accountId=${def.metadata.account_id}`,
    `test default: match_level ${d.match_level}, capture ${d.capture_type}`,
    `parameters: ${JSON.stringify(d.signature?.parameters ?? [])}  default values: ${JSON.stringify(d.defaultRunSettings?.parameter_values ?? {})}`,
    `variables: ${JSON.stringify(d.signature?.variables ?? [])}`,
    `environments: ${(d.defaultRunSettings?.environment_def_ids ?? []).length}  plans: ${(r.plan_defs ?? []).map((p) => p.name).join(', ') || '-'}`,
  ];
}

// url_list_test has no steps[]: each pages[] entry is an implicit openpage + checkpoint
// with its own dynamic-text / shift settings. {param} resolves with the default values
// so the table shows what actually loads.
function renderPages(d) {
  const values = d.defaultRunSettings?.parameter_values ?? {};
  const resolve = (url) => url.replace(/\{([^}]+)\}/g, (m, p) => values[p] ?? m);
  const known = new Set(['page', 'dynamic_ignore_patterns', 'ignore_vertical_shifts', 'enable_patterns']);
  return (d.pages ?? []).flatMap((p, i) => {
    const flags = [
      p.enable_patterns?.enabled && p.dynamic_ignore_patterns?.length && `dynamic=${p.dynamic_ignore_patterns.join(',')}`,
      p.enable_patterns?.enabled === false && p.dynamic_ignore_patterns?.length && `dynamic OFF (${p.dynamic_ignore_patterns.join(',')} saved but disabled)`,
      p.ignore_vertical_shifts?.enabled && 'ignore-vertical-shifts',
    ].filter(Boolean).join('; ');
    const other = Object.keys(p).filter((k) => !known.has(k));
    return [
      `${String(i + 1).padStart(2)} page  ${p.page}`,
      `      -> ${resolve(p.page)}${flags ? `   [${flags}]` : ''}${other.length ? `   [UNMAPPED KEYS: ${other.join(', ')}]` : ''}`,
    ];
  });
}

// sitemap_test: a crawl of a sitemap, no steps. Ignore lists in saved order.
function renderSitemap(d) {
  const list = (label, xs = []) => [`${label} (${xs.length}):`, ...xs.map((x) => `   ${x.page}   [${x.added_by ?? '?'}]`)];
  return [
    `sitemap  ${d.sitemap}   (requested ${d.requestedUrl})`,
    `filter: ${d.filter || '-'}`,
    `match overrides: ${(d.matchOverrideList ?? []).length}`,
    ...list('ignore folders', d.ignoreFolders),
    ...list('ignore pages', d.ignorePages),
  ];
}

const KNOWN_TYPES = new Set(['checkpoint', 'openpage', 'nlp']);

// Depth of each step inside saved conditionals: a branch step (props.parent_step_id) sits
// one level under its if/else step; an else step (props.root_if_step_id) sits level with its if.
function depths(steps) {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const memo = new Map();
  const depth = (s, seen = new Set()) => {
    if (memo.has(s.id)) return memo.get(s.id);
    if (seen.has(s.id)) return 0;
    seen.add(s.id);
    const parent = byId.get(s.props?.parent_step_id);
    const root = byId.get(s.props?.root_if_step_id);
    const v = parent ? depth(parent, seen) + 1 : root ? depth(root, seen) : 0;
    memo.set(s.id, v);
    return v;
  };
  return steps.map((s) => depth(s));
}

export function renderSteps(def, { indentBranches = false } = {}) {
  const r = def.resource;
  const d = r.data;
  if (r.type === 'url_list_test') return renderPages(d);
  if (r.type === 'sitemap_test') return renderSitemap(d);
  if (!Array.isArray(d.steps)) throw new Error(`no steps[]: test type ${r.type} is not a url_list_test`);
  const levels = indentBranches ? depths(d.steps) : d.steps.map(() => 0);
  return d.steps.map((s, i) => {
    const pad = '  '.repeat(levels[i]);
    const n = String(i + 1).padStart(2);
    if (s.type === 'checkpoint') {
      return `${pad}${n} checkpoint  "${s.name}"  match=${s.match_level ?? d.match_level} capture=${s.capture_type ?? d.capture_type}`;
    }
    if (s.type === 'openpage') return `${pad}${n} openpage    ${s.page}`;
    const extra = [
      s.randomDataArgs && `RANDOM DATA -> ${s.randomDataArgs.fields?.map((f) => f.name).join(', ') ?? s.randomDataArgs.generalDescription ?? '?'}`,
      s.written_by_click_to_NLP && 'recorded-click',
      !KNOWN_TYPES.has(s.type) && 'UNKNOWN TYPE',
    ].filter(Boolean).join('; ');
    // A multi-line instruction (a JavaScript step) stays on its numbered row: line breaks as ⏎.
    return `${pad}${n} ${String(s.type).padEnd(11)} ${String(s.instruction ?? '').replace(/\r?\n/g, '⏎')}${extra ? `   [${extra}]` : ''}`;
  });
}
