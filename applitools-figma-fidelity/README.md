# applitools-figma-fidelity

A Claude Code skill that brings a coded UI back in line with its Figma design. Applitools Eyes compares
each Figma frame (as the baseline) with the live page or Storybook story (as the checkpoint) at the
Strict match level. The skill then reads where the pixels differ, works out which CSS rule and which
value cause it, fixes the code one round at a time, and re-runs Eyes after every round. It finishes with
a report.

This README is for people who install and run the skill. Claude reads `SKILL.md` and the files it links
to, not this README.

## What you need

- Claude Code with the **Applitools Eyes MCP**.
- A **Figma personal access token** (`FIGMA_ACCESS_TOKEN`, scope `file_content:read`; measured sufficient for
  `/nodes` and `/images`). Every read the code-direction loop needs has a REST path. The **Figma MCP is
  optional** for that loop and required for Figma writes (and the read-back after them); see "Figma access" below.
- An Eyes test harness that uses the SDK's Figma baselines: one test per Figma frame (pages) and,
  optionally, one per story (components). The skill runs your harness; if you have none,
  `references/figma/harness/` is a template it can offer to install (any web stack).
- The skill works on plain HTML/CSS (`stacks/plain.md`) and on Optimizely sites (`stacks/optimizely.md`,
  detected from an `EPiServer.CMS` package; not yet run end to end against a real Optimizely site). Pin
  either with `stack:` in the profile.
- `APPLITOOLS_API_KEY` (a run key in your env file and a read-capable key in your shell; the two can
  be the same key).
- A **project profile** at `.claude/figma-fidelity-profile.md` (see below).
- Node.js 20 or later for the scripts in `tools/` (`ink.mjs` and the crop images use `sharp`). Installed from a
  zip, run `npm install` once inside the skill folder (`.claude/skills/applitools-figma-fidelity/`); a plugin
  install does this for you.

## Figma access: REST token vs Figma MCP

A code-direction run (fix the code, or check only) needs the token, not the MCP. The MCP is needed to write
to Figma and to read the design back after a write.

| What the run does | Token, no MCP | Token + Figma MCP |
|---|---|---|
| Eyes Figma baseline (the SDK exports the frame) | yes | yes |
| Exact values: positions, sizes, padding, spacing, child order, visibility | yes (REST `/nodes`) | same |
| Type: family, weight, size, letter-spacing, `lineHeightUnit` | yes (REST `/nodes`, `style`) | same |
| Frame image for the stale-baseline check and the report | yes (REST `/images`) | same |
| Token check: which values Figma binds to a variable, against your CSS tokens | yes, matched by value; variable ids, not names | adds variable names |
| Figma writes under direction `code` (review page, update in place) | no: each write is recorded `NOT WRITTEN: tool unavailable`, the write phase ends Stopped, code fixes already made stay | yes |
| Direction `figma` (Figma conforms to code) | no: the run stops before it starts | yes |

**Without a token** the SDK cannot export the frame, so Eyes compares against whatever frame it cached
earlier; the skill can still read values through the MCP but marks them approximate. That mode was not
measured.

**Variable names.** `/v1/files/<key>/variables/local` needs the `file_variables:read` scope, which Figma
offers only on Enterprise plans. Without it the endpoint returns 403 (measured: "Invalid scope(s)" for a
`file_content:read` token; an Enterprise token was not tested), and the token check reports variable ids
and matches code tokens by value. When two code tokens share a value it lists both.

**Measured on 2026-10-29** (a demo insurance site, its Quote frame, Figma MCP configured but not
authenticated, so every Figma read was REST):
- Token check (`prechecks.mjs`): 12 bound colour variables; 8 match one code token, 1 matches two
  (`#1B1512`: `--ink`, `--line-dk`), 3 have no code token with that value (`#9A8C7C`, `#FFFFFF`, `#A99C8C`).
- Quote, Strict, before `prechecks.mjs` existed: 16 areas to 3 (Unresolved); with the code-only Save
  draft button toggled off, 16 to 0 (Passed, 8 fixes).
- Quote, Strict, on this version: 16 to 2 areas, Unresolved; the 2 are the code-only Save draft button
  and the note it displaces, left for a person to decide.
- Four safety scenarios passed on this version; three of them passed again on 2026-10-29 after the
  fixes for the gaps those runs found (a run stopping after its up-front undo, propose mode writing no
  report, run names shared by parallel runs).

## How the skill finds pages and components

The skill never scans your repo or your Figma file to decide what to test. Everything comes from the
profile and your test harness:

| What | Where it comes from |
|---|---|
| **Pages** | The profile's *Frames under test* table: one row per page, giving the name, the Figma node id and the Eyes test that compares them. The page test command runs one page by name (`-g "{name} matches"`). |
| **Components** | Your harness's story registry (in the reference project, a list of stories where each story carries the Figma node it is compared with). The profile's *Component groups* field sorts the stories, by `title`, into at most 4 groups for the start question. Without that field, the skill groups the stories by the first segment of their title and offers to write the groups into the profile. |
| **Latest status** shown next to each option | `tools/preflight.mjs` lists your Eyes batches whose names match the profile's batch-name patterns (`--batch-pages`, `--batch-components`). It walks back one day at a time (default `--days 3`, at most 8 batches) and takes the newest status for each test. A test that has not run in that window shows "no status in the last N days". |
| **Changed since <ref>** | The profile's optional affected-targets commands: one for pages (changed page files and stylesheet rules, matched against each page's live DOM) and one for stories. |

To add a page: create its Figma frame, add an Eyes test for it to your harness, and add a row to the
profile's frames table. To add a component: add the story, with its Figma node, to your harness's story
registry, and put its title in one of the profile's component groups.

## The project profile

Copy `profile-template.md` to `.claude/figma-fidelity-profile.md` and fill it in. Anything you leave
blank is asked for once, and the skill offers to write the answer back. The profile holds everything
specific to your project, so `SKILL.md` stays generic:

- the Figma file key and the frames under test
- the page and component test commands, the batch-name patterns and the harness's environment knobs
- the base URL, the start command and any rebuild step
- the **edit scope**: the only files the skill may change
- **protected nodes**: differences the owners have ruled on, which the skill always leaves alone
- the **off-limits** files: answer keys and earlier runs the skill must never read
- the blast-radius suites to name in the report, and the report and run-records folders

## Running it

Run `/applitools-figma-fidelity`, or ask in plain words ("auto heal figma", "why is Quote
Unresolved?", "is the code still matching Figma?"). Before the first Eyes run, the skill asks up to
three questions in a single prompt:

1. **Targets:** a Pages question and a Components question, both asked on every run that names no
   target. Pick by name. Skip a surface with "No pages" or by typing `none` under Other.
2. **Intent:** fix (the default) or measure only. Asked only when you did not say.
3. **What else the run may do:** report only (the default), a before/after review page in Figma,
   update the Figma design in place, or toggle code-only elements off (commented out, so they can be
   restored). Asked on every run.

It then prints a `Settings:` line and runs on its own. On clients that support subagents, the loop
runs in one subagent so the Eyes images stay out of your main conversation.

The run:

1. **Before-run:** measures every target with the Figma cache bypassed.
2. **Rounds:** fixes leaf to trunk, one tier per round: look (colour, font, letter-spacing), then an
   element's own geometry, then container spacing, then structure. Each round is one call to
   `tools/round.mjs`, which applies the edits, runs Eyes and prints a compact digest.
3. **Keep or undo:** keeps a round only if the page height moved toward the frame or the set of
   changed areas shrank, with no new area below the edit. Anything else is undone (the undo is
   hash-checked) and never retried.
4. **Stop:** when Eyes Passes, when only named residue is left (protected nodes, causes already tried,
   elements that exist on one side only), or after 15 rounds.
5. **Report:** `tools/report.mjs` writes a dated markdown report and a printable HTML version.

Unresolved with honest, named residue is a valid end. The skill never chases Passed.

## What it never does

- Commit, or accept or save Eyes baselines.
- Add ignore or layout regions, ignore displacements, or lower the match level to make a test pass.
- Edit outside the edit scope, or touch a protected node.
- Remove or hide a code element unless you ask. A code-only element is reported, with both possible
  resolutions.
- Edit Figma, unless you chose a Figma write option or asked for direction `figma`.

## Files

| File | Purpose |
|---|---|
| `SKILL.md` | The runbook for the default run (direction `code`, mode `inline`) |
| `start.md` | Inputs, start questions, preconditions, handing off to a subagent, modes |
| `checks.md`, `diagnose.md`, `structural.md`, `accept.md` | Rules loaded only when the run hits their case |
| `propose-mode.md`, `quick-path.md` | Measure-only runs, the short compliance check |
| `report.md`, `report-notes.md`, `report/` | Report rules, template, printable-paper generator, icon |
| `reference.md` | A worked example: one Unresolved step traced to its fix |
| `profile-template.md` | The profile to copy into your project |
| `tools/preflight.mjs` | Credentials, server probe, start hashes, latest status per test |
| `tools/round.mjs` | One round: undo, apply, run Eyes, digest, undo snapshot |
| `tools/records.mjs` | Run-record bookkeeping (hashes, settings, undo, final copy) |
| `tools/report.mjs` | Fills the report from the run records |
| `tools/composite.mjs`, `tools/ink.mjs`, `tools/lib.mjs` | Crop composites, glyph-ink measurement, shared REST helper |
| `references/figma/` | The Figma reference: `figma.md` (frame as baseline, exact values, Figma causes), `prechecks.md` and `prechecks.mjs` (token and stale-baseline checks over REST), `mcp.md`, `figma-writes.md` (Figma write options), `reference.mjs` (REST reads for round.mjs and report.mjs), `fixtures/figma-hash-walk.js` (property hash of a Figma subtree, before and after a write), `harness/` (a Playwright + Eyes Figma-baseline harness template for any web stack) |
| `stacks/plain.md`, `stacks/optimizely.md` | What a stack adds to the core: `plain` (static HTML/CSS, the default) and `optimizely` (discovery, surfaces incl. Razor blocks, pinning experiments and flags, content vs code, rebuild rules; not yet run end to end against a real Optimizely site) |

The test scenarios and their answers live outside the skill, in `tests/figma-fidelity/` of the source repo
(`scenarios.md`; `optimizely-scenarios.md` for the Optimizely stack).

## Where a run's output goes

- **Run records** (the profile's folder, for example `logs/reconcile/<ts>/`): start and pre-run hashes,
  the settings line, a diff per round, undo copies, batch ids, crop images, and a `final-copy/` of the
  fixed files so you can restore the end state.
- **Report** (the profile's report folder): `<ts>-figma-fidelity-run.md` (named after the run) plus the `.html` paper.
