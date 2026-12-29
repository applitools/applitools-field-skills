# Element probe for Autonomous

`probe-lib.js` and `REFERENCE.md` are pinned copies of the custom-actions library release named in `SOURCE.json`; never edit them here. In `REFERENCE.md`, `custom-actions.js` is `probe-lib.js`; `START-HERE.md` ("Set up once"), the how-to pages, "make your own check", `examples/overlay.txt` and `setup-line.txt` that it mentions belong to the library's own release and do not ship with this skill. Where its samples start with `run "load custom actions"`, call your own init flow instead (Set-up below).

Find a hard-to-target element in an Autonomous test **without clicking it**, and prove which element a click or hover wording actually lands on. Autonomous has no "current element", and its variables hold text only. So the probe is a page library (`window.__ap`) loaded by one JavaScript step, followed by one-line `execute javascript` steps that call it. Each block ends with a full-page checkpoint. The checkpoint image shows the highlighted element(s) **and** an on-page table of locators, so the run result is the report.

| File | What it is |
|---|---|
| `probe-lib.js` | The library, a synced copy. Plain ES5 in one `(function () { … })()` expression. |
| `REFERENCE.md` | The API, Verify wordings and measured findings, a synced copy. |
| `SOURCE.json` | Which release the two copies came from: tag, library version and file hashes. |
| `embed.mjs` | `node embed.mjs <spec>` copies `probe-lib.js` into the spec's library step, labelled `probe library: load once`. Run it after every sync, then diff or push the flow. |
| `flow-template.mjs` | A starter spec: the `z_app_init_javascript` flow (the library as a `before each step` pre-step) plus one find, dry-click and hover block. |
| `rescue.mjs` | Work in progress. Rescues a click or hover step that failed with element-not-found: find, prove, check (see Rescue below). |

## Set-up

In this order:

1. Look for the app's init flow: `node ../scripts/find-init-flow.mjs <application URL | app id>` (read-only).
2. One flow: reuse it. Several: ask the user which one. None: run it again with `--plan <spec> --name z_<app>_init_javascript --open <start URL>`, show the plan, and run the `--apply` command it prints only after the user agrees. An older library version: report it, and update the flow only on the user's yes.
3. Call the flow once, right after login, on a line tagged `// flow: <saved flow name>`.
4. Then use the functions. A push stops when a step calls one and nothing before it loads the library (`--no-library-check` skips that, for a function that is the page's own).

How it works: the library is one JavaScript step. Nothing else is needed to use it in Autonomous:

1. Put `probe-lib.js` in a step that starts `before each step execute javascript`, right after login. **Push it from a spec** (the last paragraph of this section) rather than pasting it: the file has thousands of lines, and the Autonomous editor freezes for minutes when that many are pasted (6 to 9 minutes, measured 2026-12-22 with a smaller version). If you did paste it, leave the page alone until it comes back. Autonomous re-runs it before every later step, so the functions are there on every page, including after a full page load.
2. Every probe step after it is one line with the function's plain name, no label: `execute javascript find_element('Save')`. Since lib v16 each function is also a global (`find_element`, `open_tree_node`, `wait_for_text`, ...), unless the page already uses that name: then the global stays the page's, `__ap.taken` lists it and the load result says `taken, use __ap.<name>: ...`. `__ap.find_element(...)` works everywhere.
3. To share it across tests, put that one step in a reusable flow (e.g. `init-javascript`) and call the flow right after login; the pre-step keeps running for the rest of the calling test.

The library is re-entrant: when `__ap` is already in the page it does nothing and returns the last result of an `__ap` call, so a `Verify that {js-result} …` after a probe step still reads the probe's result. After a page load it loads fresh and returns `ap loaded`. Measured 2026-12-01: the pre-step form passed with probe and Verify steps after it.

Two things to know:
- Only the library's own results survive the pre-step. The result of your own JavaScript step is replaced by the pre-step that runs before the next step, so make the step set it: `__ap.ret = __ap.wording_report().slice(0, 130)` (a short copy keeps a failed Verify's message under the ~255 characters Autonomous keeps).
- Without a pre-step, a plain `execute javascript` step with the library (or a flow holding it) works too, but it has to be run again after every page load, or the next probe step fails with `__ap is not defined`.

**To push it from a spec** (§4), copy `flow-template.mjs` and `../scripts/autonomous-js.mjs` next to your specs, rename `z_app_init_javascript` to `z_<app code>_init_javascript`, fill in the start URL, login steps and targets, run `node embed.mjs <spec>` (and again after every library update), then create the flow before the test that calls it (§4b, §6).

API, Verify wordings and measured findings: see `REFERENCE.md`.

## Rescue (work in progress)

`node rescue.mjs --result <result-id>` takes the first failed step of a run (or `--test <id> --step <n>`), and runs up to three scratch tests, each named `zz scratch - rescue … (delete me)`: **find** widens the search and words every candidate, **prove** dry-clicks each wording, **check** runs the source test with the winning wording. A readout holds about 180 characters, so find returns its candidates as a compact code (name, kind, row, anchor, xpath with the shared start written once) and reads it back with `readout_piece(k)`: one run per 140-character piece, saving the find test again with the next `k` between runs. `rescue.mjs` rebuilds the same sentences the library shows on the page and checks the pieces against the hash. Without `--apply` it prints the find test and stops. The run result does not hold the test's definition id, so `--result` looks the test up by name; pass `--test` too when the name is not unique. It refuses when the failed step is inside a called flow, or when the saved step has changed since the run. The NLP matches a near miss anyway (a `Login` button step hit a button labelled `LOG IN`), so test the rescue with a step whose text is on no element of the page.

Measured live 2026-12-02 on a public demo site, one browser: a step clicking a button by a label no element carries failed with element-not-found. Find needed three runs (3 pieces) and fell through to the role rung, 9 buttons. Prove tried 12 wordings for 4 candidates. Every xpath wording landed on its own candidate. The plain wording for the second of two same-label buttons landed on the first, and so did its `below of` wording. Check passed: the source test with the winning wording reached the next page and its last `Verify` held. The role rung used to list every control in page order, so the winner was simply the first button whose wording worked. It now ranks the controls by how close their text is to the failed text (letter pairs, case and spaces ignored, with a few same-meaning labels such as log on, log in and sign in treated as one word), page order breaking ties. Letters cannot see meaning beyond that short list: a failed `Reserve` does not rank a `BOOK` button first. A person should still confirm the winner against the `Rescue: candidates` checkpoint.

Autonomous refuses to save a JavaScript step whose code contains the word `Optionally`, even in a comment, so build such text from parts.

## Ideas (not built)

- **"By hook or by crook" rescue for a failed step** (the design `rescue.mjs` follows). Given a user-action step that failed with an element-not-found error, the skill would work in three steps:
  1. **Find candidates:** probe the step's quoted text broadly: contains, then exact, then compact (whitespace removed), then `aria-label`, `title` or `placeholder` only, then frames and shadow roots, then a CSS fallback by role.
  2. **Re-word:** turn each candidate's `say:` wording and xpath into replacement sentences, ordered from most to least readable: `the "X" text`, then `in the "<row>" row`, then `below of`/`to the left of` an anchor, then an xpath selector.
  3. **Prove:** try each sentence under `block_next_click()`/`what_was_clicked()` (dry-click, no state change) and keep the first wording whose `what_was_clicked()` names the intended element.

  The output is a tested replacement step for the saved test, plus a checkpoint that shows it.

- **Chrome extension** (2026-12-02, not started). Ship the library as a content script (`all_frames: true`, so cross-origin frames too) with a panel: type a probe or pick an element on the page, get the table (say, xpath, css) at once, without an Autonomous run per try. It can only suggest wordings; proving one still needs a dry-click in Autonomous, so the panel would generate that block of steps to paste. Brainstorm first.

Add new probe ideas here first, then measure them, then move them to Measured findings.
