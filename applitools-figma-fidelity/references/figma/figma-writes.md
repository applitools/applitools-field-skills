# direction=figma and Figma writes (loaded on demand by SKILL.md)

Step numbers below are the full loop's: 1 run, 2 steps, 3 areas, 4 map, 5 decide, 6 fix, 7 re-run, 8 accept, 9 log, 10 record (the runbook in SKILL.md numbers them differently: decide is its step 4, accept its step 6).

**Legitimate only** when the write option for this run is Review page on a copy or Update in place, and
only for a value where the code is the **agreed truth**: (a) the profile's owner ruling says the code
wins and the row protects nothing (a protected node is never written, see the guard); (b) the request names the node or part ("the header", "the new Export button") and says Figma
should match the code there; or (c) a code-only element with value (step 5): at Review page it is added
to the Proposed frame without being named, at In place only when the request names it. A general request
to update Figma does not by itself make the code the truth for parts it does not name. Every other
Figma-side value is reported as "not a legitimate Figma write (no agreed truth)", with a suggestion to run
direction `code`; never ask about it. A Figma write is never a fallback for a rejected code fix, and never
a way to make Eyes pass. Under direction `figma`, "fix everything possible" means every item that passes
this check and nothing else, and a named part means that part of the target frame. Figma-side candidates
come from the Eyes changed areas of the code against the frame, so an Eyes run precedes any Figma write.

**Figma write options** (start question 3: every run, every direction, before any subagent starts):
1. **Report only** (default). Nothing is written to Figma and no review page is built. The report (with
   `report=no`, the summary) lists every Figma-side item as a `node.property: old → new` instruction, and
   every code-only element with value as a node to add, so a designer can apply them by hand. The option
   never changes the direction: in direction `code` it governs only the Figma side of step 5.
2. **Review page on a copy**: write without asking, but only onto the review page (below); the real
   frames are untouched. With zero eligible writes, build nothing and say so in one line.
3. **Update the design in place**: write without asking to the target frame (the real frame, or the
   override node when `FIGMA_NODE_OVERRIDE` is set: then only that node). The next cache-bypassed run
   re-baselines from the edited frames: say so.

Options 2 and 3 are a grant **for this run and for the targets chosen**, never carried to a later run or
another file. They never loosen the write order below, and never allow a wrapper frame. **An ambiguous
item is reported, not written**, at either option: two candidate nodes, a copy change ("a copy change"
means editing **existing** text; a new element's label taken verbatim from the code is not ambiguous), a
new node whose style has two equal candidates or none, and **a write to a master with instances outside
the target frame** (it changes every instance, including frames other Eyes tests use as baselines). Each
goes into the report as an instruction with the reason it was not written and, for a master, the list of
instances (the blast radius). A subagent inherits the option in its prompt; with none given it works at
Report only.

**Real-frame check around any write (options 2 and 3, and whenever an override node is the write target).**
Before the first write and after the last, record the **real** target frame's node count, id list and a
property hash (fully loaded tree: confirm the count first; `fixtures/figma-hash-walk.js` in this
folder (`references/figma/`) computes count, id-list hash and property hash in one read-only `use_figma` call), and, for information only, the file's `lastModified` (it also moves with the run's own writes, so it proves nothing by itself). Hash the node written (the override node, if one is set) the same way. The real frame must be identical before and after. A difference means someone else
edited the file during the run (the run's own writes are guarded to the target node): stop writing, say so
in the report (stop reason "file changed outside this run"), never repair it and never
re-baseline against it.

**A new node's style and fill:** take a text style and a variable from the siblings that carry the same
role (same font, size, colour) in the target frame; when the code only has raw CSS, pick the one style
whose values equal the CSS and name it in the log. Two equal candidates or none: report that item, do not
write it.

**Figma tooling for any write (options 2 and 3):** `figma:figma-use` is loaded, but its instruction to load
`figma:figma-generate-design` and search the design system first does NOT apply here: this skill
overrides it (no design-system search, no wrapper frame, no generated layout).

**Before every write, in this order** (call order in `mcp.md`, this folder: `create_session` for the file key
before any Figma file tool, reads included; `figma:figma-use` loaded before the first `use_figma`):
1. **Protected-node guard** (below): a protected target stops that write; report it.
2. **Legitimacy**: the value is the agreed truth (above). Otherwise report it and do not write.
   **Not ambiguous**: two candidate nodes or parents, a copy change, or a style with two or no candidates
   means report it and do not write (see ambiguous items above).
3. **Master and instances**: list the instances of a master; one outside the target frame means report
   it with that list, do not write it (see ambiguous items above).
4. **Log** one entry per write to `<run records>/<ts>-figma-changes.json` (the one Figma-changes log, here
   and in the report) before touching the node (for an added node, the parent's id and "(new child of <parent id>)" first, the
   new id filled at read-back), with the fields `node id`, `node name`, `property`, `old`,
   `new`, `write option`, and `read-back value` (filled after step 6).
5. **Set** the one property (for an added node: create it with every logged property, one log entry per property).
6. **Read back by value**, with the tool that carries the property: `get_metadata` only for id, name,
   position and size; fonts, fills, padding and spacing through a `use_figma` read or `get_design_context`.
   For an added node read back parent and index, characters, font, size, line height, fill and any
   variable or text-style link. Set the values first and the text-style link LAST (measured: setting font, size or line height after the link clears it even when the values are equal), then read back both.
   A **value** mismatch stops that write **and the run** (stop reason names the node and
   both values). Never retry blind. A **lost link** (a variable or style a sibling real node has but the new
   node lacks) is logged as its own read-back entry and reported; it does not stop the run (values alone
   can pass while the link is lost, so always check it).

**Write tool unavailable** (the option was granted but `use_figma`/`create_session` is not in the tool list): record each
planned write as `NOT WRITTEN: tool unavailable`, skip the score run, build no review page, and end the run Stopped
with that reason; never try another route.

**Zero eligible writes:** the real-frame check does not apply (nothing is written); say so in one line.

**A Figma write the host denies** (a permission prompt refused, or a policy check that blocks the call):
do not retry it and do not route around it (no other tool, no split call). Read back to confirm nothing
applied, record each planned write of that call as `NOT WRITTEN: permission denied` in
`<ts>-figma-changes.json`, skip the score run, leave any review page as it is, and end the run Stopped
with the denied write named in the stop reason.

**Protected-node guard.** A protected node is any node an owner ruling anywhere in the profile protects;
it is wrong in Figma *on purpose*, and a figma-direction run would "fix" it by copying the code. Each
protected row states **what** is protected: the node as a whole, or a named property only (unstated means
the whole node). An edit to another property of a property-protected node is allowed, in code and in
Figma. Stop and report instead of writing when the write touches what is protected, including a reorder
of the parent when a node's position in its parent's child order is protected. If the live file already
agrees with the code there, there is nothing to write. A clone of a frame keeps every protected node
exactly as in the original.

**The review page (option 2 only),** on a new page named `Reconcile <date>-<HHMM>` (unique per run),
whatever the code mode. It holds, per target, two sibling frames side by side: **Original** (an untouched
clone of the target frame: the override node when one is set, else the real frame) and **Proposed** (the same clone with the writes), with the changed nodes marked.
Clone the **whole frame** with `use_figma` only (`clone()`), never loose symbols, and do not run the
`figma:figma-generate-design` workflow (no design-system search, no wrapper frame). Nothing on the page is a baseline.
- **Everything on the page is a live Figma design, never a picture**: zero images. Every layer stays
  selectable and inspectable. Never place a screenshot, an Eyes checkpoint or diff image, or any image fill
  on the page. A changed area is marked with native shapes (an outline rectangle at the changed node's own
  bounds, a numbered badge) and the notes are text layers. If a clone cannot be made, stop and say so in
  the report; do not substitute an image. The images belong in the run report, not in Figma.
- **Layout of the page (a reviewer reads it top to bottom).** Per target, one row: a title above each
  frame ("Original" / "Proposed: <what changes>"), the two frames side by side with a fixed gap, and
  **directly under the Proposed frame, one change-notes block, left-aligned to the frame and as wide as
  it** (never beside it, never over the artwork). The block is one auto-layout text frame, in this
  order: a heading "Changes in this proposal", then one entry per write, numbered to match a numbered
  marker on the changed node ("1", "2": small badges or outlines on the Proposed side only), each entry
  `n. <node name> (<node id>): <old> → <new>` plus a one-line reason (what it does, tested or not, why the
  code is the truth). Fixed type sizes (title 24, heading 18, entry 14), consistent spacing, no
  overlapping text, and a muted colour for the reason line. Rows are spaced so notes never run into the
  next target. **Everything that is not artwork (titles, notes, badges, outlines) is a sibling of the
  Proposed frame on the page, never a child of it**, because a child would be rendered and scored. Badges
  and outlines may overlap the frame as siblings; verify by re-running the override score (it must be no worse than the control run, see Score the proposal).
- **Score the proposal (options 2 and 3 alike: at option 3 the node written is scored, the override node
  when one is set):** re-run the target with `FIGMA_NODE_OVERRIDE=<key>=<proposed id, dashes>` (the
  profile's knob). Eyes compares the code with the Proposed frame under its own test name, so the real
  frame's baseline is never touched. Judge the score against a control run on the untouched frame: the Proposed frame
  is expected to match the control except where the writes changed it (Passed only when the code has no
  other drift). Report the remaining code-side areas as not legitimate Figma writes, with a suggestion to
  run direction `code`. A plain re-run against the real frame proves only that it is unchanged; say so.
- **Report it:** each "Figma changes" entry carries deep links (`figma.com/design/<key>?node-id=<id>`) to
  the Original, the Proposed and the real frame, the old and new values, the Eyes result for the Proposed
  frame, and a plain-words line on what to look at. Say the page is a review surface the person should
  delete when done (never delete it yourself).
- **Applying it is a later run.** Nothing on the review page reaches a real frame in this run, and no
  question is asked about it. The report says how to apply it: a new run whose request names those nodes
  and "Update the design in place" (or a designer copies the Proposed values by hand).
