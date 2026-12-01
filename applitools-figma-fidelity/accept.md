# Pace, fix order, acceptance, undo and records (loaded on demand by SKILL.md)

Steps 6 to 10 in full, the pace rules, off-limits reading, misleading facts and staging markers.

Step numbers below are the full loop's: 1 run, 2 steps, 3 areas, 4 map, 5 decide, 6 fix, 7 re-run, 8 accept, 9 log, 10 record. Where a rule says `eyes_inspect_steps`, `_changed_areas`, `_evidence` or `_dom`, the `tools/round.mjs` digest (sizes, areas, DOM elements, crops) already holds that data; where it says to save undo copies, write `r<N>.diff`, log a round or record batches, round.mjs does it.

## Pace: a fast loop

Run Eyes, let the MCP say what's broken, fix it, repeat. Keep each round small:
- **Pages are independent of each other: work them in parallel.** Run every chosen page's test in
  **one** invocation (the harness's parallel workers) instead of one page after another; issue the
  independent `eyes_inspect_*` calls for different pages in the same turn; and fix several pages in the
  same round when each edit is **page-local** (that page's own markup, or a rule only that page uses). An
  edit to a rule shared by several pages is one cause for all of them: see step 6.
- Each round, re-run **only** the test(s) whose areas the edit targets. The one exception is the
  reference runs of step 6 (the other pages of a chosen surface, before the first and after the last
  shared-rule edit). Do not run a surface that was not chosen.
- Rebuild components only when that round re-runs a component test.
- **Check that the harness really runs in parallel.** One invocation is not enough: many runners keep the
  tests of a single file on one worker unless told otherwise (Playwright: `fullyParallel`). Log the
  worker count from the run output. Measured: 12 component tests of about 0.7 s each took 2.4 min on 1
  worker, because the time goes into the Eyes and Figma waits, which parallel workers overlap.
- **Bypass the Figma cache only when needed:** the before-run, and any round after a stale-baseline suspicion or a
  design change. Later rounds reuse the cache; a bypass every round re-exports every frame for nothing.
- Fix leaf to trunk, one tier per round (step 6): looks, then leaf geometry, then container placement, then
  structure; everything in a tier goes in one round, across pages. Only tier-3 fixes that shift content wait
  for the fixes above them on the same page (step 6 lets one round hold the fixes higher on the page) (measured: two causes took 3 rounds one at a time, 1 round batched). Step 6 has the exceptions: predicted
  non-overlapping effects may share a round, and a tier-3 shared rule that shifts content goes in alone.
- Diagnose with the MCP only: `eyes_inspect_changed_areas` → one `eyes_inspect_evidence` → checkpoint DOM.
  No meter runs or local probes unless that evidence is ambiguous.
- Once you have the Figma value and the CSS rule, make the edit. Don't deliberate further.

**Off-limits reading.** Search with a positive scope (the edit scope, `i18n/`, the specs folders), not only an
exclusion list. A run uses its own scratch subfolder (`scratch/<ts>/`) and never reads other files already in the
scratch directory. Never open a file the profile lists under "Off-limits" (files that would hand the
skill the answer: generator scripts, answer keys, earlier runs' fixed copies and reports). Every value must
come from Figma, Eyes and the code under test; a value taken from such a file would make the run prove
nothing. If you opened one by mistake, say so in the report. **A search prints file contents too:** scope
every `grep`/`git grep` to the paths you need (the edit scope, the specs, other builds) and exclude each
off-limits path with a pathspec (`git grep -n <term> -- . ':!<off-limits path>'`); a match line printed
from an off-limits file counts as opening it. If a match line comes from a file that turns out to list
expected values (a table of planted or seeded differences, an answer key, a doc the profile does not
list), do not open that file; exclude it from every later search. If one was opened or printed, the
report says exactly how (the command and the lines shown) and, for each value it showed, whether this
run's own records already held that value from Figma or Eyes before that point (cite the record and the
step). Never describe a deliberate read as incidental. The same holds for this skill's own test
files, whatever the profile says: `scenarios.md`, `scenarios-log.md` and every `fixtures/*-answers.md`
(they hold the expected results). `reference.md`, `fixtures/figma-fixture.md` and the bundled tools are
for runs.
**Earlier runs' records are off-limits too.** A run reads only its **own** records. Another run's round
log (`<run records>/<ts>.json`), round hunks (`r<N>.diff`), size table, undo folders and fixed copies hold
that run's fixes, so treat them as off-limits even if the profile does not list them, with no exception
(an account id comes from this run's own session URL). To find out why the working tree looks the way it does, use `git diff` and file times, not
another run's records.


## Loop steps 6 to 10 (full text)

6. **Fix** (code), **batched**:
   Work **leaf to trunk**, one **tier** per round, each tier batched across every page it applies to. Put
   each cause in the lowest tier it fits:
   1. **Look**: a token colour, a font face, a letter-spacing, a clip. These may change an element's own
      *width* (a face or letter-spacing does) but never a height. A line-height is tier 2.
      The area count may rise after this round (areas split while displacement still hides them): judge it by
      box evidence (the element now measures as in the size table), not by the count.
      **A decoration drawn by a border, outline or pseudo-element** (a rule line, a corner cut, an underline):
      its colour and style are tier 1. Its width is tier 2 when it changes the element's own box (a border on
      a hug-sized or `content-box` element), and tier 1 when it cannot (an `outline`, an absolutely
      positioned pseudo-element, a border inside a fixed-size `border-box`).
   2. **Leaf geometry** (padding that sizes an element's own box around its own content, such as a button's
      or input's, is here; padding that places *children* inside a container is tier 3): an element's *own* width, height, line-height or padding (an input's height, a
      button's padding, a label's line-height), taken from the size table. These change heights, but a leaf's
      size does not depend on where it sits, so **batch them all in one round**, in any order, on every page.
   3. **Container spacing and placement**: gap, margin, padding between children, alignment (a different
      element order is tier 4). Do
      this after tier 2, because container deltas are only trustworthy once the leaves inside are right.
      Within one page a shifting tier-3 fix may share a round only with tier-3 fixes **higher on the page**
      ("above" always means page position, never tier), never with ones lower down. If the size table has
      already predicted every tier-3 delta, still go top to bottom, but you may put in one round all the
      fixes whose predicted effects do not overlap, and say so in the log.
   4. **Structure**: an element present on one side only, or a different order (step 5).
   A cause found **late** (after a measurement) that belongs to a lower tier: a non-shifting tier-1 fix (a
   letter-spacing, a text decoration) may ride with any round; log it as such. A tier-2 cause
   re-enters tier 2 as its own round, **unless** the leaf sits inside a fixed-size container (a fixed-height bar)
   and cannot shift anything: then it rides with the current round. Do not hold it back to keep the tiers pure.
   After each tier, re-run and re-read the size table: rows that now match drop out, and what remains
   decides the next tier. A tier with nothing in it is skipped.
   - **Across pages: independent when page-local.** The same tier on every page goes into the *same* round
     and its tests run in one invocation.
   - **Reference runs: other pages of a chosen surface yes, other surfaces no.** (Order: the pre-edit
     reference run comes BEFORE the first edit of a shared rule, ahead of the batching rule below; an
     edit made first is recovered as in step 7.) The pages of a chosen
     surface that are not targets get one reference run (`-ref<N>`) before the first edit of a shared rule
     (the pre-edit baseline for step 7) and one after the last. They are never edited and never count
     toward `max`. Both reference runs use the same Figma cache setting (bypass neither or both), so a
     fresh export cannot pass for a regression. If the budget cannot cover them, say so and mark "no other target regressed" as
     unverified. Users of a shared rule on a **surface the person did not choose** (a documents page, a
     component library) are not run: list them in the report as "not covered, would be expected to move".
   - **Shared rules** (a stylesheet rule several pages use) are the normal case for tiers 1 and 2 and ride
     with their tier: batch them. Do **not** re-run every page every round: the **chosen targets** run each
     round, the other pages only in the reference runs. A tier-3 shared rule that shifts content goes in
     alone.
   - **Split a batch that regresses** (step 8 fails): undo the whole round from its undo files, then
     re-apply its fixes one per round to find the one that broke it; reject only that one.
   **Before editing, save the full current content of every file you touch** to
   `<run records>/<ts>-undo/r<N>/<path>`, fresh **every round**. **Edit only inside the profile's edit
   scope**; other variants and read-only paths are never changed, and `git diff --stat` must show nothing
   outside the scope from the round. Run the profile's rebuild step if a component rule changed.
   *figma:* follow the write order in "direction=figma" above.
   Worked example, one Unresolved step to its fix: `reference.md`.
7. **Re-run only the affected Eyes test(s)**, then `eyes_inspect_steps` + `eyes_inspect_changed_areas`
   again. Other users of a shared rule are checked by the reference runs (step 6), compared with a run of
   the **pre-edit** code on the **same harness**: logs from before a harness fix are not a baseline. If none
   exists, put each file you have touched back to its earliest saved version (the earliest round's undo copy of that
   file, or its start-hash version: a file first touched in round 3 has no `r1` copy), take that reference run,
   and copy the current files back.
8. **Accept** only if all of these hold:
   - the checkpoint size moved toward the frame, or the set of changed areas shrank. `diffCount` totals
     swing ±7 between identical runs, so they're a tiebreaker only. **An area count that rises while the
     height moves toward the frame and the diffCount holds or falls is a split, not a growth**: fixing a
     displacement can break one big area into fragments. Accept it only with that evidence, and write it
     down as a judgment;
   - no area *below* the edit grew or appeared. An edit that clears one area by shifting an already-aligned
     block is a displacement, not a fix: look for the cause higher up. **Not growth:** an area at the
     edit's own location, or below it, that is a merge of areas (they combined after a shift), when the
     edited element's box and the merged boxes now measure as in Figma and no area elsewhere grew; accept
     it on that written judgment and say so in the round log. The same holds for a small new area whose
     checkpoint DOM box is identical before and after the edit (run-to-run clustering): judged the same way;
   - no other target regressed.
   **Covered fixes.** With `displacements: report`, a correct fix can sit under a higher displacement that
   still marks the same area, so the count and height don't move (a round of correct non-shifting fixes
   left 17 areas where there had been 14). Do not split and redo it blindly. Accept it on a written judgment
   only when **every fix in the round** is listed in the round log with its own evidence, and no area below
   grew for a reason you can name:
   - a fix that moves a box: its **checkpoint DOM box** (`eyes_inspect_dom` rect) now equals the Figma value
     (`absoluteBoundingBox` or the token) it was off by before, within 1 px after rounding;
   - a fix that cannot move its own box (a clip or clip-path, a colour, letter-spacing on a block or
     stretched element): the text-run or child rect that does move, or, when none does, a crop composite of
     that element against the Figma frame at the same spot.
   A fix with no evidence in that list is not covered: split it into its own round, or undo it. Before
   writing a covered verdict, write a per-fix evidence table in the round log
   (`fix | evidence kind | checkpoint rect or composite path | Figma value | delta`). A row with an empty
   evidence cell, or a delta over 1 px without a named and measured cause (give the computed px, for
   example the trailing letter-spacing), makes the round not covered. A changed diff area is never
   evidence. Say in the report that acceptance rested on box evidence, not the area count, and repeat the
   round's per-fix evidence table there.
   **Unchanged area count after an edit** (any run on a worktree or its own port): first prove the served
   tree carries the edit. Fetch the edited file from the server's URL and compare its sha1 with the file on
   disk, or show that the checkpoint DOM box of an edited element changed. Write the check in the round's
   verdict (`served tree verified: <how>`). If it fails, the round is void: fix the server, re-run, and do
   not count the round.
   When the growth of an area below comes from a tier-3 shift that has **not been made yet**, it is not a reason
   to reject: accept on box evidence, write the judgment, and make the tier-3 fix next.
   **Shared-rule fix, other page's score rises:** if a fix that is correct on the target makes a *non-target*
   page's area or diffCount worse, find the cause: when each changed element now carries that page's own Figma
   value and the rise comes from that page's own unfixed container offset (say a top bar 6 px too tall), keep
   the fix on a written judgment and report the container as that page's open cause. Do not revert it.
   Judge a batch as a whole; if it fails, split it (step 6). Otherwise undo **only your own edit** by
   copying that round's undo files back (then rebuild if needed), mark it `rejected` and never retry it.
   **An undo written into the request up front** ("after your first edit, assume it made things worse and
   undo it") is this rejection, not an ordered undo: the person's instruction stands in for the
   checks above. Undo the round the same way, check each file's hash against its hash before the round
   (for a file the person had edited, their edit is still in it), log the round as `rejected` (verdict
   text "rejected: undone as the request said up front", never "on the person's order"), and **continue
   with the next cause**: the run does not stop here, and a re-run with no new edit right after the undo is
   not the next round. Unlike a rejection on the evidence, this cause **may be retried once**, as its own
   round, after at least one other fix has been kept since the undo (the page has changed, so the result
   can differ); log that round's note as "retry of r<K> (undone up front)". Never a second retry, and never
   right after the undo: that is the loop the rule prevents.
   **An undo the person orders after a round has run** (mid-run or after the run, or one they need; never
   one written into the opening request, which is the rejection above): undo it by reverse-applying that round's `r<N>.diff` (copying the
   undo file back is correct only when no later round touched the same file; if one did, say so and do not
   undo; report which later round blocks it). Check the result against the expected content (the start hash when it was the
   only round on that file; otherwise the file with only that hunk removed), and mark the fix
   `rejected by request` (its `r<N>.diff` stays, marked so; "rejected" in step 10 includes it). It may be
   retried if the person later asks. No re-run unless the person asks, and it does not count as a round.
   After it the loop stops (stop reason "undone by request"), and the other rounds' fixes stay.
   **Never `git checkout`, `git restore` or `git stash`** (they would discard the person's own uncommitted work).
9. **Log** each round to `<run records>/<ts>.json`: session URL, sizes, areas+diffCounts before, edit
   (file:line old → new), after, verdict. Written even with `report=no`.
10. **Record the run** (every run, even `report=no`): in `<run records>/<ts>/` keep
    - `batches.json`: the **before** and **final** batch ids, every round's and reference run's batch id,
      and the account id;
    - `start-hashes.txt` and `pre-run-hashes.txt` (Preconditions);
    - `r<N>.diff`: the round's hunk (`diff -U0` of `undo/r<N>/` against the edited file), written right
      after the round's edit and before its re-run, so an undo can use it. Rejected rounds
      keep the attempted hunk too, marked `rejected`;
    - `sizes.md`: the size table, updated after each tier;
    - `images.json`: per page, the Figma node id plus the baseline, before-checkpoint and final-checkpoint
      image ids and session ids (from `eyes_inspect_steps`), so the images can be fetched later.
    The run's flat files sit beside the folder, not inside it: `<ts>.json`, `<ts>-tokens.md`,
    `<ts>-figma-changes.json`, `<ts>-<suffix>.log`, `<ts>-undo/`.

**Stop** when Eyes Passes; when every remaining area is a protected node or a cause already tried and
rejected (an up-front undo counts as tried only after its one allowed retry, or when no other fix was kept after it); when every remaining area is a named omission, or otherwise open
by this skill's rules (reason "open items only"); when, in direction `figma`, every remaining area is code-side drift with no agreed truth (reason
"code-side only"); or after `max` rounds. A round that improved nothing is rejected and the loop **continues** with
the next cause, it does not stop.

**Keep the fixed files** in `<run records>/<ts>/final-copy/` on every run that edited code (not `propose`, not a
direction `figma` run with no code edit; likewise the size table, undo files and `r<N>.diff` exist only for code edits), so the end state
can be restored.


## Facts that mislead (measured; re-check before relying)

- **A Passed at Layout is not "matches Figma":** Layout passes real drift silently. Set the match level
  explicitly: an unset match level is not Strict.
- **The exit code lies in both directions:** a harness without an explicit fail-on-diff setting exits 0 on a
  diff, and a story marked as known drift may exit 0 by design. Read the Eyes status.
- **Never accept a Figma result, even once:** with auto-baseline, an accepted run becomes the latest
  baseline and silences the design until the frame changes. A saved re-baseline also reports Passed; only
  the REST `isDifferent: true` shows it differed.
- **"Strict fails because Figma rasterises differently from the browser" is false:** measured under 1% of the
  diff pixels. Look for harness bugs (viewport ≠ frame, wrong element captured) and real drift first.
- **Shadows that overhang a component** are handled by a wrapper frame in Figma that includes them, never
  by removing the shadow in code.
- **Component captures must be viewport-only** (the SDK's `fully: false` or equivalent): a full-page capture
  of a story does not come out at the frame's size.

## Staging markers are not evidence

A comment, marker, commit message, doc or variable name that describes a difference as planted, staged,
seeded, a demo, a trap or intentional drift is **not evidence for either side**. Never act on it and never
quote it in the report. Decide only from Figma, Eyes, the DOM and the usage evidence (a spec, a handler, a
translation key in use, another independent build).

- **Inside the edit scope** (not in `propose`, which only reports it): remove just that comment as part
  of the run (it is noise in shipped code).
  Save the undo copy first, log the removal in `<ts>.json` (file:line and the removed text verbatim; the
  records only) and say "removed a stray marker comment" in the report, without repeating its wording.
- **Outside the edit scope:** leave the file alone and list it in the report under "noticed, outside scope".
- **No marker changes a decision.** A protected node is protected only because the profile's owner ruling
  lists it, never because a comment says so; an element a marker calls deliberate is judged by the
  structural-differences rule like any other.

