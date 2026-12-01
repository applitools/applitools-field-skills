// Ambiguous-target check for eyes.run() specs (SKILL.md §3, "Text in more than one place").
//
// An NLP step names its element by text ('Click "New User"', 'Right click on "Standard Users"'). When that text is on
// the page more than once (a tree node and a table row, a menu item and a dialog title, a user created by an earlier
// run), the step can act on the wrong one and playback breaks somewhere later, far from the cause. A Wait or Verify
// on such text can pass on the other copy and prove nothing.
//
// Before each eyes.run() step this counts the visible elements whose text (or aria-label, placeholder, title, alt,
// button value) equals each text the step targets, in every frame, and reports any target found more than once.
// It is Playwright-side scaffolding: it never changes a step, so the diff and a push see the spec unchanged.
//
//   import { test as base } from '@applitools/eyes-playwright/fixture';
//   import { withTargetCheck } from '<skill>/scripts/ambiguous-targets.mjs';
//   const test = withTargetCheck(base);
//
// AMBIGUOUS_TARGETS=warn (default) logs and annotates, and for an ambiguous action step also logs which element the
// click/right-click/focus actually landed on ([acted-on]); =trace logs [acted-on] for every action step;
// =fail throws before an ambiguous ACTION step runs; =off.
// Findings are also attached to the test as ambiguous-targets.json.

const VALUE_FIRST = /^\s*(?:type|enter)\s+(?:secret\s+)?"[^"]*"\s+in(?:to)?\s+/i; // Type "<value>" in "<field>"
const SELECT_FIRST = /^\s*(?:select|choose)\s+"[^"]*"\s+(?:in|from)\s+/i;          // Select "<value>" in "<field>"
// Steps that look up no element text on the page. Verbs from the Autonomous user-actions doc (read 2026-12-01):
// a wait/pause/delay with no quoted text, file steps (the quoted text is a file name), pre-step set-up and cancel
// (a pre-step runs before later steps, so a count now says nothing), flow calls, tabs, keys, PDF pages, refresh, alerts.
const SKIP = new RegExp('^\\s*(?:' + [
  'set\\b', 'save\\b', '[a-z_][\\w]*\\s*=',
  'go to', 'navigate', 'browse to', 'jump to', 'switch to', 'change to', 'close the current', 'go back', 'go forward',
  '(?:soft |hard )?refresh', 'reload', '(?:press|hit)\\s',
  '(?:wait|pause|delay)\\b(?![^"]*")',
  'execute javascript', 'evaluate js', 'run\\s+"', 'call\\s', 'execute all the steps',
  '(?:upload|attach|select|choose|add|import|pick) file\\b',
  'before each step', 'pre-?step', 'activate a pre-?step', 'cancel the pre-?step', "don'?t do anything before", 'do not do anything before', 'do nothing before',
  'accept the alert', 'dismiss the alert', 'close the alert',
].join('|') + ')', 'i');

/** The texts a step looks up on the page, with {variables} resolved from `vars`. Pure; unit-tested. */
export function stepTargets(instruction, vars = {}) {
  const s = String(instruction).trim();
  if (SKIP.test(s) || /xpath|css selector|\{page\.|page url|\{js-result\}|\{response/i.test(s)) return { kind: 'skip', targets: [] };
  const resolve = (t) => t.replace(/\{([\w.[\]]+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  let rest = s;
  if (VALUE_FIRST.test(s)) rest = s.replace(VALUE_FIRST, '');
  else if (SELECT_FIRST.test(s)) rest = s.replace(SELECT_FIRST, '');
  let quoted = [...rest.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  // A field's expected value is not a target: Verify that the "<field>" field is|contains|starts with "<value>"
  if (/^\s*(?:verify|assert|validate|make sure)/i.test(s) && /field\s+(?:is|equals|contains|starts with|ends with)\s+"/i.test(rest)) quoted = quoted.slice(0, 1);
  // ... and neither is an element's expected text: Verify that the element under "<label>" is "<value>"
  if (/element under\s+"[^"]+"\s+(?:is|equals)\s+"/i.test(rest)) quoted = quoted.slice(0, 1);
  // A step scoped to a container ('the "X" checkbox in the "Y" row') finds X inside Y, so only Y has to be unique.
  const scope = rest.match(/\bin the "([^"]+)"\s+(?:row|column|section|dialog|modal|table|group|radio group|panel|menu|tree|list|card|form)\b/i);
  if (scope) quoted = [scope[1]];
  const kind = /^\s*(?:wait|optionally wait)/i.test(s) ? 'wait' : /^\s*(?:verify|assert|validate|make sure|if\b)/i.test(s) ? 'check' : 'action';
  const targets = [...new Set(quoted.map(resolve).filter((t) => t.trim() && !/\{[\w.[\]]+\}/.test(t)))];
  // 'Click the "Done" button' looks only at buttons, so a "Done" tree node is not a rival.
  const role = !scope && targets.length === 1 && rest.match(/"[^"]+"\s+(button|link|heading|tab)\b/i)?.[1].toLowerCase();
  return role ? { kind, targets, role } : { kind, targets };
}

/** Records `set x = "literal"` steps so later {x} targets resolve. Values from save/js/http are read from the run result. */
export function trackVariables(instruction, result, vars) {
  const m = String(instruction).match(/^\s*(?:set\s+)?([A-Za-z_]\w*)\s*=\s*"([^"]*)"\s*$/);
  if (m) vars[m[1]] = m[2].replace(/\{(\w+)\}/g, (x, k) => (k in vars ? vars[k] : x));
  for (const v of result?.[0]?.meta?.variables ?? []) {
    const val = v?.current?.value;
    if (v?.name && (typeof val === 'string' || typeof val === 'number')) vars[v.name] = String(val);
  }
}

/** Visible elements, in every frame, whose own text or accessible attribute equals `text` (case/space-insensitive). */
export async function findMatches(page, text, role) {
  const out = [];
  for (const frame of page.frames()) {
    const hits = await frame.evaluate(([t, role]) => {
      const norm = (x) => String(x ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
      const T = norm(t);
      const visible = (el) => {
        const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false;
        for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false; }
        return true;
      };
      const attrHit = (el) => ['aria-label', 'placeholder', 'title', 'alt'].some((a) => norm(el.getAttribute(a)) === T)
        || (el.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type) && norm(el.value) === T);
      const all = [...document.querySelectorAll('body *')].filter((el) => !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName));
      // innermost element whose whole text equals the target (a wrapper with the same text is the same hit)
      const textHits = all.filter((el) => norm(el.textContent) === T && ![...el.children].some((c) => norm(c.textContent) === T));
      const ROLE = { button: 'button,[role=button],input[type=button],input[type=submit],input[type=reset]', link: 'a[href],[role=link]',
        heading: 'h1,h2,h3,h4,h5,h6,[role=heading]', tab: '[role=tab]' }[role];
      // Two cells of one table row (a group's Name and Description both "System Administrators") are one target:
      // either click opens the same row's menu. Keep the first hit per row.
      const rows = new Set();
      const hits = [...new Set([...textHits, ...all.filter(attrHit)])].filter(visible).filter((el) => !ROLE || el.closest(ROLE))
        .filter((el) => { const r = el.closest('tr,[role=row]'); if (!r) return true; if (rows.has(r)) return false; rows.add(r); return true; });
      const where = (el) => {
        for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
          const role = e.getAttribute('role'); const cls = typeof e.className === 'string' ? e.className : '';
          if (role && /dialog|tree|grid|table|menu|listbox|tablist|navigation|toolbar/.test(role)) return role;
          const m = cls.match(/\b[\w-]*(modal|dialog|drawer|popconfirm|popover|tree|table|menu|dropdown|tab|grid|list|panel|sidebar|toolbar)[\w-]*/i);
          if (m) return m[0];
          if (/^(DIALOG|TABLE|NAV|UL|OL|FORM|HEADER|ASIDE)$/.test(e.tagName)) return e.tagName.toLowerCase();
        }
        return 'page';
      };
      return hits.map((el) => {
        const r = el.getBoundingClientRect();
        return { tag: el.tagName.toLowerCase(), in: where(el), x: Math.round(r.x), y: Math.round(r.y),
          id: el.id || undefined, cls: (typeof el.className === 'string' ? el.className : '').split(/\s+/).filter(Boolean).slice(0, 2).join('.') || undefined };
      });
    }, [text, role]).catch(() => []); // a detached or cross-origin frame
    out.push(...hits.map((h) => ({ ...h, frame: frame === page.mainFrame() ? undefined : frame.url() })));
  }
  return out;
}

// Which element an action step actually hit: a capture listener in every frame records the target of each
// click / contextmenu / focus, so a report can say which copy playback used.
const ARM = () => {
  window.__atHits = [];
  if (window.__atArmed) return; window.__atArmed = true;
  for (const ev of ['click', 'contextmenu', 'dblclick', 'focusin']) document.addEventListener(ev, (e) => {
    const el = e.target instanceof Element ? e.target : null; if (!el) return;
    const r = el.getBoundingClientRect();
    window.__atHits.push({ ev, tag: el.tagName.toLowerCase(), text: String(el.textContent ?? el.value ?? '').replace(/\s+/g, ' ').trim().slice(0, 40),
      cls: (typeof el.className === 'string' ? el.className : '').split(/\s+/).filter(Boolean).slice(0, 2).join('.') || undefined,
      x: Math.round(r.x), y: Math.round(r.y) });
  }, true);
};
async function eachFrame(page, fn) {
  const out = [];
  for (const frame of page.frames()) out.push(...((await frame.evaluate(fn).catch(() => null)) ?? []).map((h) => ({ ...h, frame: frame === page.mainFrame() ? undefined : frame.url() })));
  return out;
}

const HINT = {
  action: 'the step may act on the wrong one; scope it ("in the <dialog|row|tree>", "the first/second …", a unique neighbour) or use the xpath form',
  wait: 'the wait can be satisfied by the other copy before the step it guards has finished; wait for something only the new state has',
  check: 'the check can pass on the other copy; scope it to the row/section or check something unique',
};

/** Wraps eyes.run on the test's `eyes` fixture with the ambiguous-target check. Returns the extended `test`. */
export function withTargetCheck(base, { mode = process.env.AMBIGUOUS_TARGETS ?? 'warn' } = {}) {
  if (mode === 'off') return base;
  return base.extend({
    eyes: async ({ eyes, page }, use, testInfo) => {
      const vars = {}, findings = [];
      const run = eyes.run.bind(eyes);
      let n = 0;
      eyes.run = async (instruction, ...rest) => {
        n += 1;
        const { kind, targets, role } = stepTargets(instruction, vars);
        for (const text of targets) {
          const hits = await findMatches(page, text, role);
          if (hits.length < 2) continue;
          const f = { step: n, instruction, kind, text, count: hits.length, hits };
          findings.push(f);
          const msg = `[ambiguous-target] step ${n} (${kind}) ${JSON.stringify(instruction)}: "${text}" is on the page ${hits.length} times `
            + `(${hits.map((h) => `${h.tag}@${h.in} ${h.x},${h.y}`).join('; ')}). ${HINT[kind]}`;
          console.warn(msg);
          testInfo.annotations.push({ type: 'ambiguous-target', description: msg });
          if (mode === 'fail' && kind === 'action') throw new Error(msg);
        }
        const ambiguous = findings.some((f) => f.step === n);
        const watch = kind === 'action' && targets.length && (ambiguous || mode === 'trace');
        if (watch) await eachFrame(page, ARM);
        let result;
        try { result = await run(instruction, ...rest); } catch (e) {
          // The SDK's NLP errors do not name the step; say which one failed.
          if (e && typeof e.message === 'string') e.message = `step ${n} ${JSON.stringify(instruction)}: ${e.message}`;
          throw e;
        }
        if (watch) {
          const acted = await eachFrame(page, () => { const h = window.__atHits ?? []; window.__atHits = []; return h; });
          const msg = `[acted-on] step ${n} ${JSON.stringify(instruction)}: `
            + (acted.length ? acted.map((h) => `${h.ev} on ${h.tag}${h.cls ? '.' + h.cls : ''} "${h.text}" ${h.x},${h.y}`).join('; ') : 'no click/focus event seen');
          console.warn(msg);
          const f = findings.find((x) => x.step === n); if (f) f.acted = acted;
          testInfo.annotations.push({ type: 'acted-on', description: msg });
        }
        trackVariables(instruction, result, vars);
        return result;
      };
      await use(eyes);
      eyes.run = run;
      if (findings.length) await testInfo.attach('ambiguous-targets.json', { body: JSON.stringify(findings, null, 1), contentType: 'application/json' });
    },
  });
}
