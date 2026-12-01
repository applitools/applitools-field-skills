// Shared by round.mjs and report.mjs: env-file parsing, the Eyes host guard and a REST helper that tries the
// shell's key and the env file's keys (header, then query form with accountId) and reuses what worked per
// endpoint kind. Never prints key material.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export function eyesHost(arg, allowHost) {
  const eyes = String(arg || 'https://eyes.applitools.com').replace(/\/+$/, '');
  let u; try { u = new URL(eyes); } catch { u = null; }
  const ok = u && u.protocol === 'https:' && (u.hostname === 'applitools.com' || u.hostname.endsWith('.applitools.com') || (allowHost && u.hostname === allowHost));
  return ok ? eyes : null;
}
export function loadEnv(file = '.env') {
  const env = {};
  if (path.resolve(file).startsWith(process.cwd() + path.sep) && fs.existsSync(file))
    for (const l of fs.readFileSync(file, 'utf8').split('\n')) { const m = l.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2'); }
  return env;
}
// ---------- REST call log ----------
// Every Eyes and Figma REST request the tools make is appended to <records>/<ts>/calls.jsonl, so the report
// can show what was asked of each service (the MCP-activity table's REST twin). Only the canonical route is
// written: never the query string (the apiKey form carries the key there), never a header or a body.
// Rows: { tool, server, method, route, status }. status 0 = network error.
let CALL_LOG = null, CALL_TOOL = '';
export function setCallLog(file, tool) { CALL_LOG = file; CALL_TOOL = tool; }
// route -> the MCP tool it stands in for and what the skill uses it for; first match wins
export const ROUTES = [
  ['Applitools Eyes', /^\/api\/v1\/batches$/, 'GET /api/v1/batches', 'eyes_inspect_sessions', 'Batch list: key check, latest status, finding this run\'s batch'],
  ['Applitools Eyes', /^\/api\/sessions\/batches\/[^/]+\/?$/, 'GET /api/sessions/batches/<batch>', 'eyes_inspect_sessions', 'Sessions in a batch: key check, status per test'],
  ['Applitools Eyes', /^\/api\/sessions\/batches\/[^/]+\/[^/]+\/\d+\/diff$/, 'GET …/<session>/<step>/diff', 'eyes_inspect_changed_areas', 'Changed areas and diffCount per step'],
  ['Applitools Eyes', /^\/api\/sessions\/batches\/[^/]+\/[^/]+\/steps\/\d+\/images\/diff$/, 'GET …/steps/<n>/images/diff', 'eyes_inspect_image_diff, eyes_inspect_evidence', 'Diff image for the crops and the report figures'],
  ['Applitools Eyes', /^\/api\/sessions\/batches\/[^/]+\/[^/]+\/steps\/\d+\/images\/checkpoint$/, 'GET …/steps/<n>/images/checkpoint', 'eyes_inspect_image, eyes_inspect_evidence', 'Checkpoint image for the crops'],
  ['Applitools Eyes', /^\/api\/sessions\/batches\/[^/]+\/[^/]+$/, 'GET /api/sessions/batches/<batch>/<session>', 'eyes_inspect_steps', 'Status, baseline and checkpoint sizes, image and DOM ids'],
  ['Applitools Eyes', /^\/api\/images\/dom\/[^/]+\/pruned$/, 'GET /api/images/dom/<id>/pruned', 'eyes_inspect_dom', 'Checkpoint DOM: the elements under each area, the size table'],
  ['Applitools Eyes', /^\/api\/images\/[^/]+$/, 'GET /api/images/<id>', 'eyes_inspect_image', 'Baseline or checkpoint image (crops, report figures)'],
  ['Figma', /^\/v1\/me$/, 'GET /v1/me', 'whoami', 'Token check'],
  ['Figma', /^\/v1\/files\/[^/]+\/nodes$/, 'GET /v1/files/<key>/nodes', 'get_metadata, get_design_context', 'Frame tree, exact sizes, type and padding (size table)'],
  ['Figma', /^\/v1\/files\/[^/]+\/variables\/local$/, 'GET /v1/files/<key>/variables/local', 'get_variable_defs', 'Token check: variable names'],
  ['Figma', /^\/v1\/images\/[^/]+$/, 'GET /v1/images/<key>', 'get_screenshot', 'Frame render (stale-baseline check, report figure)'],
];
export function routeOf(server, url) {
  let u; try { u = new URL(url); } catch { return { route: 'unparsed URL', standsFor: '', usedFor: '' }; }
  if (server === 'Figma' && u.hostname !== 'api.figma.com') return { route: 'GET <signed image URL>', standsFor: 'get_screenshot', usedFor: 'Download of the rendered frame PNG' };
  const hit = ROUTES.find(([s, rx]) => s === server && rx.test(u.pathname));
  return hit ? { route: hit[2], standsFor: hit[3], usedFor: hit[4] } : { route: `GET ${u.pathname.replace(/\/[^/]*\d[^/]*/g, '/<id>')}`, standsFor: '', usedFor: '' };
}
export function logCall(server, url, status, method = 'GET') {
  if (!CALL_LOG) return;
  try { fs.mkdirSync(path.dirname(CALL_LOG), { recursive: true });
    fs.appendFileSync(CALL_LOG, JSON.stringify({ tool: CALL_TOOL, server, method, route: routeOf(server, url).route, status }) + '\n'); } catch {}
}
// fetch that logs: same signature as fetch, plus the server name first
export async function loggedFetch(server, url, opts = {}) {
  try { const r = await fetch(url, opts); logCall(server, url, r.status, opts.method || 'GET'); return r; }
  catch (e) { logCall(server, url, 0, opts.method || 'GET'); throw e; }
}
// calls.jsonl -> table rows, grouped by server + route, in ROUTES order
export function tallyCalls(file, keep = () => true) {
  if (!fs.existsSync(file)) return null;
  const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).filter(keep);
  const g = new Map();
  for (const c of rows) { const k = `${c.server}\t${c.route}`; const e = g.get(k) || { server: c.server, route: c.route, calls: 0, failed: 0, tools: new Set(), methods: new Set() };
    e.calls++; if (!(c.status >= 200 && c.status < 300)) e.failed++; e.tools.add(c.tool); e.methods.add(c.method); g.set(k, e); }
  const order = r => { const i = ROUTES.findIndex(x => x[0] === r.server && x[2] === r.route); return (r.server === 'Figma' ? 100 : 0) + (i < 0 ? 99 : i); };
  for (const e of g.values()) { const hit = ROUTES.find(x => x[0] === e.server && x[2] === e.route);
    Object.assign(e, hit ? { standsFor: hit[3], usedFor: hit[4] } : e.route === 'GET <signed image URL>' ? { standsFor: 'get_screenshot', usedFor: 'Download of the rendered frame PNG' } : { standsFor: '', usedFor: '' }); }
  return { total: rows.length, nonGet: rows.filter(c => c.method !== 'GET').length, groups: [...g.values()].sort((a, b) => order(a) - order(b)) };
}
export function eyesClient(eyes, envFile) {
  const KEYS = [process.env.APPLITOOLS_API_KEY, envFile.APPLITOOLS_API_KEY, envFile.APPLITOOLS_READ_KEY].filter((k, i, a) => k && a.indexOf(k) === i);
  const auth = {}; // per endpoint kind: the first key/form that worked, reused
  return async function api(p, { raw = false, acct } = {}) {
    const kind = p.startsWith('/api/images/dom') ? 'dom' : p.startsWith('/api/images') ? 'img' : 'api';
    const forms = auth[kind] ? [auth[kind]] : KEYS.flatMap(k => [{ k, h: true }, { k, h: false }]);
    for (const f of forms) {
      const sep = p.includes('?') ? '&' : '?';
      const q = f.h ? (acct ? `${sep}accountId=${acct}` : '') : `${sep}apiKey=${encodeURIComponent(f.k)}${acct ? `&accountId=${acct}` : ''}`;
      let r; try { r = await loggedFetch('Applitools Eyes', eyes + p + q, { headers: f.h ? { 'X-Eyes-Api-Key': f.k } : {}, redirect: 'error' }); } catch { continue; }
      if (r.status === 401 || r.status === 403 || (r.status === 404 && !auth[kind])) continue;
      if (!r.ok) return null;
      auth[kind] = f;
      const b = Buffer.from(await r.arrayBuffer());
      if (raw) return b;
      let t = b; try { t = zlib.gunzipSync(b); } catch {}
      try { return JSON.parse(t.toString('utf8')); } catch { return null; }
    }
    return null;
  };
}
