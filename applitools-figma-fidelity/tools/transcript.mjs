// Claude Code session transcripts (JSONL): API calls, tokens and tool calls, for the measurement counter and
// the report's MCP-call table. Library only, no CLI.
//
// Claude Code writes one line per content block, so one API call (message.id) spans several lines that repeat
// its usage. Calls are grouped by message.id; usage is taken once per id (the line with the largest
// output_tokens). Unparseable lines are skipped and counted in badLines.
import fs from 'node:fs';
import path from 'node:path';

export function readTranscript(file) {
  const byId = new Map();
  let badLines = 0;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let d; try { d = JSON.parse(line); } catch { badLines++; continue; }
    const m = d && d.type === 'assistant' && d.message;
    if (!m || !m.id) continue;
    const u = m.usage || {};
    const usage = { input: u.input_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0, output: u.output_tokens || 0 };
    let c = byId.get(m.id);
    if (!c) { c = { id: m.id, ts: d.timestamp || '', model: m.model || '', usage, tools: [] }; byId.set(m.id, c); }
    else if (usage.output > c.usage.output) c.usage = usage;
    for (const b of Array.isArray(m.content) ? m.content : []) if (b && b.type === 'tool_use' && b.name) c.tools.push(b.name);
  }
  return { calls: [...byId.values()], badLines };
}

export function summarize(calls, { since, until } = {}) {
  const inWin = c => (!since || c.ts >= since) && (!until || c.ts <= until);
  const s = { apiCalls: 0, toolCalls: {}, toolTotal: 0, cacheRead: 0, output: 0, input: 0, cacheWrite: 0 };
  for (const c of calls.filter(inWin)) {
    s.apiCalls++;
    for (const k of ['cacheRead', 'output', 'input', 'cacheWrite']) s[k] += c.usage[k];
    for (const t of c.tools) { s.toolCalls[t] = (s.toolCalls[t] || 0) + 1; s.toolTotal++; }
  }
  s.toolCalls = Object.fromEntries(Object.entries(s.toolCalls).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return s;
}

// <session>.jsonl -> <session>/subagents/agent-*.jsonl, with agentType/description from the .meta.json beside it.
export function subagentFiles(sessionFile) {
  const dir = path.join(sessionFile.replace(/\.jsonl$/, ''), 'subagents');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => /^agent-.*\.jsonl$/.test(f)).sort().map(f => {
    let meta = {};
    try { meta = JSON.parse(fs.readFileSync(path.join(dir, f.replace(/\.jsonl$/, '.meta.json')), 'utf8')); } catch {}
    return { file: path.join(dir, f), agentType: meta.agentType || '', description: meta.description || '' };
  });
}

// [server, tool, calls] for every mcp__<server>__<tool> call, sorted by server then tool.
export function mcpRows(calls) {
  const n = new Map();
  for (const c of calls) for (const t of c.tools) {
    const m = t.match(/^mcp__(.+?)__(.+)$/);
    if (!m) continue;
    const k = m[1] + '\0' + m[2];
    n.set(k, (n.get(k) || 0) + 1);
  }
  return [...n.entries()].map(([k, v]) => [...k.split('\0'), v])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
}
