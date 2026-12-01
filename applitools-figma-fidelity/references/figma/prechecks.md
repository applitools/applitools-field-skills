# Figma pre-checks: token check and stale-baseline check (reference `figma`; loaded on demand by SKILL.md)

The two pre-checks of `checks.md` for a Figma reference. Both are **hints, not verdicts** (see `checks.md`).

**Token check (always, REST).** Before the first Eyes run, on the node Eyes compares against (the override
node when `FIGMA_NODE_OVERRIDE` is set), run from the repo root:

    node <skill>/references/figma/prechecks.mjs --key <fileKey> --id <nodeId> --page <page> \
         --dir <run records>/<ts> --css <profile's token source> --out <run records>/<ts>-tokens.md

Run it from the repo root: it reads `FIGMA_ACCESS_TOKEN` from the env file there (or the shell) and never
prints it; do not source the env file. It writes two tables: every variable the frame binds (design value, properties, nodes, the code token with
the same value) and every colour the frame writes as a literal. Read the file; add the code value and
selector file:line for each row you act on. What REST can and cannot say:
- **Variable names** need `/v1/files/<key>/variables/local`, which Figma serves only on an Enterprise plan to
  a token with the `file_variables:read` scope. Without it (HTTP 403, the usual case) the table carries
  variable ids and matches code tokens **by value**, and its header says so; quote that in the report. Two
  code tokens with the same value are both listed: pick by the selector's role, or report the ambiguity.
- A bound variable with **no code token of that value** is a finding (a missing or drifted token), reported
  with the nodes that use it; the Eyes areas on those nodes decide whether it is visible.
- Only bound properties and solid colours are in the tables. Type values are per node in the cached
  `figma-<page>.json` (`style`: family, weight, size, letter-spacing, `lineHeightUnit`); `figma-<page>.tsv`
  has only size/line-height px.
- **Optional, Figma MCP connected:** `mcp__figma__get_variable_defs` on the same node adds the variable
  names. It reports letter-spacing as percent of the font size (`13` is `.13em`) and line-height with no
  unit: confirm both against REST before you edit. Never block the run on the MCP.
- No usable token: the MCP's `get_variable_defs` is the only source; say the values are approximate.
- Record any design value that code writes as a **literal** instead of a token reference. These are
  untokenised values, not drift: they go in the report, never into the loop.
- A font-family difference is a decision for the owners: report it, do not edit it, unless the profile
  says which side wins.

**Stale-baseline check (always, one per target).** Eyes keeps its own copy of the Figma frame as the
baseline, and it can lag the file. Before blaming the code, compare the two:
1. The frame's true size and image over REST: `prechecks.mjs ... --png <run records>/<ts>/figma-<page>.png`
   prints the size (`absoluteBoundingBox`) and writes the frame at scale 1. (No usable token:
   `mcp__figma__get_screenshot` with `maxDimension` ≥ the frame width; compare `original_width`/`original_height`.)
2. `eyes_inspect_steps` on that session: the baseline image size, and `eyes_inspect_image` on the
   baseline step.
3. Different size, or visibly different content (a moved block, a changed label) → the baseline is
   **stale or the design changed**: report it and re-run Eyes with the Figma cache bypassed before any
   code edit. Same size and content → proceed.
4. **A baseline with a DOM has been superseded.** A real Figma baseline has **no DOM** (`domId: null` on
   the baseline step says so; no `eyes_inspect_dom` call is needed then). If the baseline step
   carries one (`eyes_inspect_dom` returns it, or `eyes_inspect_dom_diff` is anything but `no-baseline-dom`),
   someone accepted or saved a page run as the new baseline: the Figma frame is **no longer the baseline**,
   and a Passed (or a diff) against it measures the code against an earlier version of itself, not against
   Figma. Report it as "Figma baseline superseded by an accepted run" and do not use that result as a
   verdict. A cache-bypassed re-run does **not** undo this: the auto-baseline links the latest accepted baseline and
   only a changed frame (or a new test name) replaces it. Score against the live node instead
   (`FIGMA_NODE_OVERRIDE` with the real node id, or the profile's equivalent), which builds a fresh baseline
   from the live frame under its own test name. Restoring the Figma baseline is the owner's call (never save or accept one
   yourself). Where the baseline has no DOM and the sizes match, still compare the Figma screenshot and the
   baseline image pixel-wise: a per-channel difference above 32 anywhere (smaller ones are encoding noise)
   means the design changed since it was stored.
The size, content and pixel-wise comparisons with Figma (3 and 4) may be skipped only when this run's own
before-run bypassed the Figma cache (the baseline was re-exported seconds ago); say so in the report. A
before-run counts as cache-bypassed only when the Figma token was valid (HTTP 200) **and** the test command
really honours the bypass knob (the spec, or the profile, shows where the knob reaches the SDK). With a
missing or rejected token the SDK cannot re-export the frame: a run that succeeds anyway used a cached
frame, so never skip 3 and 4 and never write "cache bypassed" or "re-exported" in the report. The
DOM check (4) is never skipped.
A mismatch is a finding, not a fix: never save or accept a baseline to make it go away (see Never).
