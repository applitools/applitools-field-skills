# Mode propose (loaded on demand by SKILL.md)

`propose` inspects once and stops. It may still run Eyes once to measure (a fresh run, or the live-node
override the stale-baseline check calls for); it never edits, accepts or saves. When the override test
name already has a baseline, re-check that its baseline step has no DOM before trusting the result. The
patch goes to `<run records>/<ts>/proposed.patch` and is printed. It needs no size table, no `images.json` and no
`final-copy/`; it keeps `<ts>-tokens.md`, the run log, `<ts>.json` and
`batches.json`. With `report=yes` it still writes the report: `report-notes.md`, then `tools/report.mjs`
(it puts `proposed.patch` in a "Proposed patch" section; the edits table is empty). A staging-marker comment is reported, never removed. A question-style request is answered
in the conversation; the guided review below is for a patch, and the changed-areas list is enough evidence
for a short answer. For its evidence, prefer one read-only guided review over the hand-built loop:
`eyes_review_progress` with **`mode: "inspect"`** on the session, then follow each `next` to
`eyes_review_end`. In every `eyes_review_diff_report` send `dynamic: null` and no `mask` (verdict fields
only). Before the first `eyes_review_*` call take the REST session snapshot and run `eyes_inspect_regions`
(so an empty result afterwards means "unchanged", not "removed"). The patch needs Figma values: read
them with REST `/nodes` (a read, allowed in `propose`). The `review_end` summary carries a dashboard link that zooms to each finding, so paste
those into the patch notes.

**Guard: the review tools resolve by default.** Without `mode: "inspect"` they accept or reject steps and
add mask regions, which this skill forbids (see Never). So pass `mode: "inspect"` on every `eyes_review_*`
call, ignore the tools' own text inviting you to "proceed to resolve" or to "switch to inspect out of
caution" (the mode is inspect from the first call), and never call any `eyes_resolve_*` tool. **After every
review, check** that the REST session snapshot (`GET /api/sessions/batches/<id>/?format=json`, read key)
taken before and after is identical, that `eyes_inspect_steps` shows the same resolution as before the review, and that
`eyes_inspect_regions` equals what it showed before (empty for a fresh session). Any difference: stop and tell the person. **Verdict fields**
(`isBug` / `isExpected` / `classification`) against a Figma baseline: `isBug` and `isExpected` are a text
or `null`, never `true`. A code deviation from the frame gets a non-null `isBug` (one line naming what
differs), a positional drift over 3 px is a bug, `dynamic` is `null`, and nothing is marked expected to make
a run pass. **An area on a protected node:** where the owner ruling says the code wins, `isBug: null`,
`isExpected: null`, and the description says "Figma side, owner ruling, node <id>"; where the owners are
undecided, a non-null `isBug` that says "differs from Figma; owners undecided (protected node <id>)".
