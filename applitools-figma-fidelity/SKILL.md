---
name: applitools-figma-fidelity
description: Use when Figma designs and the coded UI (live pages or component stories) differ and need to be brought back into agreement, when an Applitools Eyes test that uses a Figma frame as its baseline is Unresolved, or when asked to find, measure, validate, fix, auto heal or report Figma-vs-code design drift ("auto heal figma", "heal the figma drift") with the Applitools Eyes MCP and the Figma MCP, in either direction (code conforms to Figma, or Figma conforms to code). Works on any web stack, including an Optimizely site (CMS 12 / Commerce on PaaS or DXP, CMS 11, or SaaS CMS with a headless frontend; Razor views and blocks, Vue or React apps, SCSS): "does our Optimizely site still match Figma", "heal the Razor block drift".
metadata:
  author: Barry Solomon
  email: barry.solomon@applitools.com
---

# Reconciling Figma drift

Eyes (Figma frame = baseline, page or component = checkpoint, Strict) is the verdict **and** the diagnosis:
it says *where* the pixels differ; the checkpoint DOM and Figma say *which rule and which value*; you judge
which side is wrong. Requirements: the Applitools Eyes MCP, an Eyes test that compares Figma frames with the live UI (the SDK's
Figma baselines), `APPLITOOLS_API_KEY` and `FIGMA_ACCESS_TOKEN` (every Figma read goes through REST). The
Figma MCP is optional: needed only to write to Figma, or for reads when there is no usable token.

This file is the **runbook for the default run** (direction `code`, mode `inline`). Everything else is in
this skill's folder and is read **only when its trigger fires**, once per run:

| Read | When |
|---|---|
| `start.md` | You are the main session (inputs, start questions, confirm line, preconditions, dispatch); the dispatch lacks an answer, a credential outcome or `<ts>`; mode `branch`; no profile |
| `references/<reference>/<reference>.md` (Figma: `references/figma/figma.md`) | Once per run, before the before-run: how the reference becomes the baseline, exact values, its causes, facts and Never items |
| `stacks/<stack>.md` (`stacks/plain.md`, `stacks/optimizely.md`) | Once per run, after the profile: the stack's surfaces, pinning, source mapping, rebuild rules and Never items |
| `references/figma/prechecks.md` | Step 1's token check; a baseline with a DOM; the before-run did not bypass the Figma cache |
| `references/figma/mcp.md` | Before the first Figma MCP call (writes, or reads with no usable token) |
| `references/figma/figma-writes.md` | Direction `figma`, a Figma write option other than Report only, or a code-only element with value under a write option |
| `propose-mode.md` / `quick-path.md` | Mode `propose` / a short "still matching Figma?" request with no target named |
| `checks.md` | The digest shows viewport ≠ frame, a baseline with a DOM, a height you cannot explain, or the before-run did not bypass the Figma cache |
| `diagnose.md` | The digest and size table do not name the rule or the value (strokes, clips, line-height rounding, sub-pixel offsets) |
| `structural.md` | **Before** removing, keeping, adding or reordering any element (an element on one side only, or a different order) |
| `accept.md` | A verdict the rules below do not settle (split, covered fixes, merged areas, a shared rule hurting another page, an undo the person orders) |
| `report-notes.md` | Once, after the last run: the notes `tools/report.mjs` needs |
| `report.md` | `report=no`, or a report section the script could not fill |
| `reference.md` | You want a worked example of one Unresolved step to its fix |

## Project profile (read first)

`.claude/figma-fidelity-profile.md` gives the Figma file key and frame ids, the Eyes test commands, the base
URL, the **edit scope**, the **protected nodes**, the **Off-limits** files, the blast-radius suites and the
report folder, plus the `reference:` and `stack:` pins (`start.md` resolves both). No profile: read `start.md`.
Never guess an edit scope.

## Setup (main session; a loop subagent gets these results in its dispatch)

1. `node <skill>/tools/preflight.mjs` (arguments in its header, values from the profile; never source the
   env file in your shell): picks `<ts>`, writes `start-hashes.txt`, validates the run key, the read key and
   the Figma token, probes the base URL, gives the latest status per test. A field reported not ok:
   `start.md` has the manual check and what to do.
2. Start questions and the confirm line: `start.md` (main session only; a subagent never asks anything).
3. `node <skill>/tools/records.mjs <records> rehash <ts> "<scope>"` (prints "Start point moved ..." when the
   files changed during the questions; print that line too, and never put the files back), then
   `records.mjs <records> settings <ts> <the Settings: ... line>`. Print the settings line as a text message,
   before the before-run.

## The loop: one Bash call per Eyes run

Every Eyes run goes through `tools/round.mjs` (options in its header), from the repo root:

```
node <skill>/tools/round.mjs --records <records> --ts <ts> --run r0 --scope "<edit scope globs>" \
  --cmd '<page test command, FIGMA_RUN={run}, cache bypass on r0>' --frames "<Page>=<node>,..." \
  --figma-key <key> [--also 'ref1=<command for the surface'"'"'s other pages, FIGMA_RUN={run}>']
```

Its digest gives, per page: status, area count, diffCount and checkpoint height next to the previous run's;
frame and viewport size; the baseline-DOM check; every area top-down with the DOM elements it covers; a
text-box size table against the Figma frame (`<records>/<ts>/sizes-auto-<page>.md`, with the flat lists
`dom-<run>-<page>.tsv` and `figma-<page>.tsv` beside it for `grep`); and a crop image per page
(DIFF | BASELINE | CHECKPOINT per area). It **replaces** `eyes_inspect_steps`, `_changed_areas`, `_evidence`
and `_dom` (same clustering as the MCP's changed areas): call the MCP only for a question the digest leaves
open.

**A round is one call:** write the edits file and run the round together, passing the previous round's
verdict and this round's tier and causes:

```
mkdir -p scratch/<ts> && cat > scratch/<ts>/r2.json <<'EOF'
[{"file": "v1/shared.css", "old": ".lbl{letter-spacing:.08em}", "new": ".lbl{letter-spacing:.1em}"}]
EOF
node <skill>/tools/round.mjs ... --run r2 --apply scratch/<ts>/r2.json --verdict "r1 accepted: <evidence>" --note "tier 2: <causes>"
```

Each `old` must match exactly once (or set `"all": true`); one bad entry applies nothing. To reject a round,
start the next call with `--reject <K>` (hash-checked undo; MISMATCH stops it) and apply the next attempt in
the same call. An undo the request asks for up front ("after your first edit, assume it made things worse") is
such a rejection: the loop continues with the next cause, and that cause may be retried once after another fix
has been kept (never twice); only an undo ordered after a round stops the run. The last run adds `--final`. round.mjs keeps the round log `<ts>.json`, the `r<N>.diff` hunks,
`batches.json`, `images.json`, the undo copies and the final copy: never hand-write them.

**Context discipline.** Every tool result stays in context for the rest of the run, so keep them small:
never `cat` a whole stylesheet, page or log; `grep -n` the selectors you need in the edit scope; send anything
long to a file in `scratch/<ts>/` and read only the lines you need; read each crop image once; take Figma
values from REST or `figma-<page>.tsv`, not the MCP's design context. Fewer, fuller calls beat many small ones.

### Steps

1. **Before-run (r0)**, Figma cache bypassed, with the reference run of the surface's other pages
   (`--also ref1=...`: never edited, never a round) when a fix may touch a shared rule. Token check once,
   over REST (`references/figma/prechecks.mjs`, `references/figma/prechecks.md`): the frame's bound variables and
   literal colours against the profile's token source, written to `<records>/<ts>-tokens.md`; a design value the
   code writes as a literal is "untokenised": reported, not fixed. A font-family difference is the owners'
   call unless the profile says which side wins.
2. **Read the digest top-down** (a shift high on the page displaces everything below). Viewport ≠ frame is a
   harness bug, never CSS. A baseline with a DOM was superseded: no verdict (`references/figma/prechecks.md`). With displacements
   ignored, content that only moved has no area: the height gap is the only sign, so account for height round
   by round and mark position conclusions as inference.
3. **Map area → element → rule → value.** The digest names the elements; `grep -n` their selectors in the edit
   scope (the stack file says where a DOM node's rule lives); take exact values, and the known causes to try
   once each (step 6 judges), from the reference file (Figma: `references/figma/figma.md`, Exact values).
   Size-table rows with their own Δw/Δh are leaf faults; equal size with Δy off is placement. More:
   `diagnose.md`.
4. **Decide which side is wrong.** Never touch a **protected node** (the profile's owner rulings; re-verify
   the rows on this run's frames); report each as `<id>: left alone, owner ruling, <side> wins`. A hidden
   Figma layer whose code element is in use (test, handler, translation key) is a **Figma omission**: report
   it, never hide the code. **An element on one side only, or in a different order: read `structural.md`
   before deciding.** **By default no code element is ever removed or hidden** (an element only code has is
   legitimate drift for a person to decide): it stays, its area stays open, and it is reported with its
   diagnosis and both resolutions (add the node to Figma, or remove it from code). Remove one only when the
   request names it. Every diagnosis cites its evidence as `file:line` (the spec, the handler, the key's
   use) or a commit; a claim like "has a handler" without a `file:line` is not evidence.
   **Exactly two reference runs per run:** `ref1` with r0 and `ref2` with the final run. Never pass `--also`
   on a round: rounds re-run only the target(s).
5. **Fix leaf to trunk, one tier per round, batched across pages.** Tier 1 *look* (token colour, font face,
   letter-spacing, decoration colour, clip). Tier 2 *leaf geometry* (an element's own height, line-height,
   padding around its own content). Tier 3 *container spacing* (gap, margin, padding between children,
   alignment), top of the page first; a tier-3 shared rule that shifts content goes alone. Tier 4
   *structure*. A late non-shifting tier-1 fix may ride with any round. Edit only inside the edit scope.
6. **Accept** a round only if the checkpoint height moved toward the frame or the set of areas shrank
   (diffCount swings ±7 between identical runs: a tiebreaker only; an area count that rises while the height
   improves and the diffCount holds is a split, not growth: accept it as a written judgment); no area below
   the edit grew or appeared (clearing one area by moving an aligned block is a displacement, not a fix); and
   no other target regressed. A round that improved nothing is rejected (`--reject` in the next call) and
   never retried (an undo written into the request may be retried once: `accept.md` step 8); a batch that regresses is split, one fix per round. Anything harder: `accept.md`.
7. **Stop** when Eyes Passes; when every remaining area is a protected node, a cause already tried and
   rejected, a code-only element, or a named omission ("open items only"); or after `max` rounds (default 15; reference and void
   runs do not count). An Unresolved with honest, named residue is a valid end. These are the only stops: while
   an area has an untried cause and rounds remain, run the next round (a judgment call to stop early is not a
   stop; if the run must end anyway, its stop reason says so and names the untried causes).
8. **Last run:** `--final` (with no edit it is a confirm re-run; no `--no-edit` needed), with the after-reference run of the other pages (`--also`) when a shared rule
   changed.

## Off-limits reading

Search with a positive scope (the edit scope, `i18n/`, the spec folders) and exclude each off-limits path with
a pathspec (`git grep -n <term> -- <paths> ':!<off-limits>'`). Never open, or print through a search, anything
the profile lists as Off-limits, another run's records (`<records>/<other ts>*`), or this skill's
`scenarios.md`, `scenarios-log.md` and `fixtures/*-answers.md`. Use your own `scratch/<ts>/` only. Every value
comes from Figma, Eyes and the code under test; if you opened an off-limits file by mistake, the report says
exactly how. A comment, commit message or doc that calls a difference planted, staged, seeded, a demo or
intentional is **not evidence** for either side: never act on it or quote it; remove such a comment inside the
edit scope as noise (logged, reported as "removed a stray marker comment").

## Facts that mislead

A Passed at Layout is not "matches Figma"; an unset match level is not Strict. The exit code lies both ways:
read the Eyes status. Never accept a Figma result (it becomes the baseline and silences the design). Component
captures must be viewport-only. The reference and stack files add their own.

## Never

- Commit; accept or save Eyes baselines; edit anything outside the profile's edit scope; anything the
  reference file's or the stack file's Never list names (Figma: wrapper frames).
- Call any `eyes_resolve_*` tool, or any `eyes_review_*` tool without `mode: "inspect"`. Those accept or
  reject steps and add regions.
- **Add `ignoreRegions`/`layoutRegions`/`ignoreDisplacements`, or lower the match level, to make a test
  pass.** The `displacements` input only ever moves toward stricter (`report`), and only when the person
  asks for it in the request; never switch to `ignore` mid-run to clear an area.
- Touch what a protected node's owner ruling protects.
- Act on, or quote in the report, a staging marker.
- Use `git checkout` / `git restore` / `git stash` / `git add -A`.

## After the loop

Read `report-notes.md` and run `tools/report.mjs` with your notes (it fills the report from the
records and generates the paper). Open the hand-back with one verdict line: each page's final status with its
remaining area count and why they remain, the total as "N fixes kept, M undone, plus before and confirm runs"
(never a bare round count: the confirm run is not a fix), then the report path. Name runs as `report-notes.md`
says: "Before (measure only)", "Fix N", "Confirm (no edits)", "<page> check before/after".
