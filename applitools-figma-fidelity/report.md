# Report, hand-back and after the run (loaded on demand by SKILL.md)

Read once, after the last run, before writing the report or the `report=no` summary.

Step numbers below are the full loop's: 1 run, 2 steps, 3 areas, 4 map, 5 decide, 6 fix, 7 re-run, 8 accept, 9 log, 10 record. Where a rule says `eyes_inspect_steps`, `_changed_areas`, `_evidence` or `_dom`, the `tools/round.mjs` digest (sizes, areas, DOM elements, crops) already holds that data; where it says to save undo copies, write `r<N>.diff`, log a round or record batches, round.mjs does it.

**With `report=yes`, write the run report** `<report folder>/<report name>.md` (one file, where
`<report name>` is `<ts>-figma-fidelity-run` (the run id, so two runs never share a name), or `<ts>-figma-fidelity-run-<N>` for a second report of the same run (an unnumbered file counts as number 1, so the next is `-2`) with the highest existing
number plus one (never reuse a gap); never overwrite an earlier run's report), from the bundled template
`report/report-template.md` in this skill's folder. Follow its sections; keep claims to what the record
shows. For each page, save the Figma frame (REST `/v1/images`, as `report.mjs` does; `get_screenshot` only with no token) plus the before checkpoint and
the before and final diffs (`eyes_inspect_image` / `eyes_inspect_image_diff` return file paths) under
`<report folder>/assets/<date>-fidelity/` and **show every image inline** with image syntax and a relative
path. A bare link does not count. Downscale anything over ~600 KB. Name every image you could not fetch.
**Check each fetch before saving it:** a failed fetch can return an error body (a short JSON 404) that gets
saved as a `.png` and then inlined as a broken image. Confirm the file is an image (its header, or a size
above a few hundred bytes) and otherwise name it as missing.
Include the **MCP activity** section: the REST calls the tools logged in `<records>/<ts>/calls.jsonl`
(grouped by route, with the MCP tool each stands in for), then the MCP calls you made per server and tool
from your own tool-call record, and state that no resolve/accept/region/baseline call was made.

**Open the hand-back with one verdict line**, before any detail: each page's final status with its remaining
area count and why they remain (for example "Home Passed; Sign in 1 area and Checkout 2 areas left, all
protected nodes; 4 fixes kept, 1 undone, plus before and confirm runs"), then the report's name, or with no
report the records folder. **Run names on every person-facing surface** (hand-back, report, notes): r0 is "Before (measure only)"; each edit round rN is "Fix N", with one sentence on what changed, why, and the result (areas and height before → after, then kept or undone); the last run with no edit is "Confirm (no edits)", never counted as a fix; ref1/ref2 are "<page> check before/after" with why they ran. The total reads "N fixes kept, M undone, plus before and confirm runs". The suffixes (r0, r1, ref1) appear only in parentheses, for traceability; file names and records keep them. A Stopped run's
verdict names the stop (what failed, in which fix) and says "not diagnosed" for areas never examined. When a
subagent ran the loop and returned without a verdict or with an error, the main session writes a Stopped
verdict from the round log. **One order for the hand-back:** the verdict line first; the `file://` links
and the shareable note come only at the very end, followed only by the deck-and-paper line below.

**Only when a report exists:**
- **Always generate the paper** after the report is final, using the generator bundled with this skill:
  `node <skill folder>/report/report-paper.mjs <report folder>/<report name>.md --header=applitools`
  writes the `.html` beside the `.md` with every local image inlined as a base64 `data:` URI (one
  self-contained file), the Applitools icon, palette and a one-line chip row (chips come from the template's
  first-line `<!-- chips: … -->` comment). Check the output for `not inlined` warnings and fix the path. The
  report is customer-readable: no internal vocabulary (see the template).
- **Give the person the report as a link they can open**: end the hand-back with the absolute path of the
  `.html` (and the `.md`) as a `file://` URL, one per line, e.g.
  `file:///Users/me/proj/docs/reports/2026-10-14-figma-fidelity-run-7.html`, plus a one-line note that the
  `.html` is the self-contained, shareable copy. Say it even when the report folder is gitignored.
- Close the hand-back with: *a deck and a paper can both be made from this report.* A deck is a Slides
  artifact built from the report by the main session.

## Then

- Components in scope only: apply the profile's post-fix hooks (for example, remove a resolved known-drift
  flag, refresh a recorded frame size). A known-drift **reason** that no longer matches the evidence (it
  names a cause the run disproved, or misses the one that remains) is a finding: report it with the
  evidence; the hook may not rewrite it.
- **Steps the profile runs after the loop** (for example, carry the fixes into another build variant): the
  main session does them after the report, never inside the loop, and reports them in their own section.
  For a carry-forward, port **by value**: apply a fix only where the other variant still has the old value,
  leave that variant's own differences alone, and never apply the loop's diff mechanically, because the
  other variant's lines differ and a structural hunk (a moved or added element) can duplicate content.
  Decide **per property**, not per rule: a variant's own difference covers only the property that differs.
  A property in the same rule that still equals v1's old value is ported (a variant's own font family does
  not make the rule's line-height its own). Report one row per accepted declaration change (selector,
  the real CSS property name, old value, new value, the variant's value, verdict: ported / already correct /
  variant's own; split shorthand pairs and two properties of one rule into two rows), one row per
  structural edit, and one row per non-design edit (a removed marker comment: "not applicable"), so that
  every accepted edit appears exactly once. **Judge a structural edit by the variant's rendered order**
  (its page DOM or a screenshot, shadow roots and CSS `order` included), never by where the markup sits in
  the source: an element a component renders counts as being where the component sits.


## Report (`report=yes`) and summary (`report=no`)

Fill the same run report (one file, `<report folder>/<report name>.md`, not a second
per-target file) with: the credential check outcomes; the **settings**, each as `chosen` or
`asked, no answer: defaulted to <value>` or `not asked: default <value> (<why>)` (match level, the `displacements` setting and that a Passed under
`ignore` does not certify positions, the Figma write option and, when it applies, the no-review-page line of
start question 3); per-target Eyes status, sizes and changed-area
count/diffCount before → after, with session URLs; the reference-run results; every edit (file:line,
old → new) and its verdict; rejected edits and why; protected nodes left alone: **every** protected row in
the profile, on this target or not, as `<id>: left alone, owner ruling, <side> wins` (or `none yet: owners
undecided`), adding `not on this target, not re-verified` for rows on other frames; Figma-side issues for a
designer (node ids), each as a `node.property: current → proposed (reason)` instruction, never as a
question (an item no owner has ruled on is `undecided: <node>.<property>: <Figma value> vs <code value>`,
without a question mark). Every Figma-side observation is either such an instruction or an "item not
written to Figma and why" line; never "none" plus a loose note;
Figma omissions (code-only elements with value: diagnosis and the node to add); items not written to
Figma and why (no agreed truth, ambiguous, master with instances elsewhere); code omissions (Figma-only elements, node ids); what remains (with the zoom links from
the `review_end` summary when an inspect review ran); the token table, with **untokenised values**:
design values that code hardcodes as literals. They match today, but they won't follow a token change;
**blast radius** (the profile's list is a starting point, not the answer):
- code: suites whose baselines will move, specs expected to go red, and any mirror of a changed token (a
  mobile or PDF target). **Specs expected to go red:** grep every spec the profile names a folder for (and
  any other test folder in the repo) for each edited property's old value and for the edited selector or
  label, and list each hit as `file:line`. A spec that asserts the old value **on the edited property or
  selector**, including one gated on the build, goes red; a hit that asserts the same value on another
  property is listed as `same value, other property, not affected`. Add specs the profile's list misses and say the list is stale;
- figma: every instance of an edited master, including the frames the Eyes tests use as baselines.

`report=no`: a summary in the conversation holding, in this order and with nothing between the verdict
line and the runs (settings, checks and token tables come after the records folder line, or not at all):
the verdict line; Before (measure only), then each Fix N in one sentence (what changed, why, areas and height
before → after, kept or undone), then Confirm (no edits); the page checks before/after with why they ran; protected nodes
left alone (every profile row, written as in the report); the
write option and displacements, each as `chosen`, `asked, no answer: defaulted to <value>` or `not asked:
default <value> (<why>)`; the Figma-side instructions and Figma omissions; at Review page or In place, each Figma write (node id, property, old → new, read-back
value) and the real-frame check result; the specs expected to go red (found by the grep in the report's
blast radius, each as `file:line`); what was not done; and the records
folder. `propose`: print the patch (`proposed.patch`) or the instructions, and (with `report=yes`) the report path.

