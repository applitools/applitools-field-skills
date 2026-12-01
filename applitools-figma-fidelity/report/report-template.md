<!-- chips: Run: <date> | Target: <page or story> | Result: <Eyes status as returned: Passed|Unresolved|Failed|New|Aborted|not run; with several targets the least conclusive, each target's status beside it> at <match level> | Eyes runs: <n, sessions incl. reference and control runs> | Time: <s> s | Displacements: <ignored|reported> -->

# <Plain-language title, e.g. "Keeping the <Page> page true to its Figma design">

*Applitools Eyes and the Applitools Figma fidelity skill · <scope> · <date>*

Audience: a design lead and an engineering lead who have not seen the skill. Plain language, no filler.
Every number must trace to the Eyes session status (read over MCP or REST), the run record under
`<run records>/<ts>/` or the Figma data. Do not add a number you cannot trace. Do not use internal
vocabulary (owner or agent names, labels from code comments or commit messages); say "design-vs-code
difference".

## The short version

One page: what the page is for; the question (does the code match the design frame?); the answer at the
start (status, changed-area count, page height against frame height); what the skill did; the answer at
the end (status, size, time). State the match level and the displacements setting. Say whether the
changes are left uncommitted in the working tree.

## What differed, and what was changed

| # | What differed | Design value | Code value (before → after) | File:line | Fix |
|---|---|---|---|---|---|

Line numbers refer to the fixed copy kept in `<run records>/<ts>/final-copy/`, not to the committed file.

## Figma changes (direction `figma` only; omit otherwise)

One row per write: node name and id, property, old → new, write option, read-back value, deep link
(`figma.com/design/<key>?node-id=<id>`) to the Original, Proposed and real frame (Review page on a copy), the override
score and control result, and "code-side areas left: <n>, not Figma writes". In this direction the
"Reviewing or reverting" section tells the person to delete the review page or restore the node from the
logged old value, instead of undo folders.

## Figures

| Design frame | Code before | Eyes diff before | Eyes diff / code after |
|---|---|---|---|

Images inline with relative paths (`![alt](assets/<date>-fidelity/x.png)`); a bare link does not count.

## Timing

Per-run table: Before (measure only) (r0), each Fix N (rN), kept or undone, Confirm (no edits), and the
<page> check before/after (ref1, ref2), the last three not counted as fixes, with their results. The total
reads "N fixes kept, M undone, plus before and confirm runs". Label the basis honestly: "Skill start to Passed" differs from "first Eyes session to
last"; give both when they differ.

## What the changed areas alone did not show

Name the displacements setting. With `ignore`, content that only moved is not marked, so a Passed does
not certify element positions, and Strict has passed a visible token-colour change (measured 2026-10-13). Equal page and frame
height is consistent with correct positions but does not prove them (shifts can cancel; a sideways move changes no height); mark any position conclusion as inference. Show the height
accounting fix by fix (e.g. "moved by 6, 6, −8, −12 px"), never a DOM story you cannot trace to the
record. Say which causes had no area of their own, and mark inference as inference.

For each fix kept on box evidence (covered fixes), repeat its per-fix evidence table from the round
log: `fix | evidence kind | checkpoint rect or composite path | Figma value | delta`.

## Questions a run like this raises

For the people who own the design and the code: Figma-side defects (node ids), omissions, copy
mismatches, structural calls the skill made and the evidence it used (tests, i18n keys, git history),
orphaned keys, clip decisions. Framed as questions, never as instructions. List any stray marker
comments removed (count and file, not their wording) and files noticed outside the edit scope.

## MCP activity

Count the MCP calls the run made (from your own tool-call record) per server and tool, with what each was
used for. State the totals and whether any call resolved, accepted or rejected a step, added a region, or saved
a baseline, with the source of that statement: the tool-call record plus the before/after REST session
snapshot and `eyes_inspect_regions`. If the snapshot was not taken, say "not checked". Say which work went through the test runner or REST instead of MCP.

| Server | Tool | Calls | What it was used for |
|---|---|---|---|

## Settings this run used

State each setting as `chosen`, `asked, no answer: defaulted to <value>` or `not asked: default <value>
(<why>)`: match level, displacements, Figma write option. The match level is `not asked: default Strict (profile)` or `chosen: <level> (in the request)`; a setting the request names is `chosen (in the request)`. At Report only, say in one line that no review page was built because writes were off, when
the run found a code-only element with value or any Figma-side difference (protected nodes included).

## Left alone under an owner ruling

Each protected node with its node id, what the ruling protects (the whole node or one property), and the
side that wins. Then the specs expected to go red because of a correct fix (from the profile).

## What this run did not cover

Other suites and pages that share the edited rules and were not re-run (name them, including any page or output that shares the edited rules); "would be expected to move", never "will".

## Reviewing or reverting the changes

State the `git status` and `git log @{u}..` result at report time (for example "uncommitted, not pushed, checked <time>"). Copy files from the per-round undo folders
(`<run records>/<ts>-undo/r<N>/`, where each file's earliest copy holds its state before any edit); do not suggest `git
checkout`, `restore` or `stash` (they would also discard the person's own uncommitted edits in the same
files). Do not mention internal reset procedures.

## How the starting point was checked

Whether the baseline was confirmed fresh, and how; if it was not checked or is superseded, say so and give no verdict. How it was confirmed (live render vs the copy Eyes holds); session URLs a reader can open are required; no
bare ids a reader cannot open.

## Run header: credentials

One line each, no key values: Eyes run key (HTTP status), read key (HTTP status, a different key from the run key or not), Figma token (HTTP status or "MCP only: values approximate").

In `branch` mode add a `Servers:` line: which listeners were stopped and which were left (port, the tree each serves, why), why the worktree runs cannot reach the ones left, and the worktree's own server and whether it is still running.

The confirm line (`Settings: ...`) exactly as it was printed before the before-run.

## Token table and untokenised values

The `<ts>-tokens.md` table (token, design value, code value, selector, file:line) and every design value code writes as a literal instead of a token.

## Rejected edits

Each rejected edit (rejected, or rejected by request): file:line, what it did to the areas, why it was rejected.

## Code omissions and Figma omissions

Code-only elements with value (node to add, diagnosis, and what the write option did with it: instruction, added to the Proposed frame, or written in place) and Figma-only elements (node ids).

## Blast radius

Suites and artefacts whose baselines move because of the edited rules (from the profile), as "would be expected to move".

## After the run: carry-forward

One row per accepted declaration change and one per structural edit; every accepted edit appears exactly once. Decide per property: a build's own difference covers only the property that differs.

| Selector | Property | Old | New | Other build's value | Verdict (ported / already correct / build's own) |
|---|---|---|---|---|---|
