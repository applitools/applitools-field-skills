# Diagnosis: area to element to rule to value (loaded on demand by SKILL.md)

Steps 3 to 5 in full: mapping, exact Figma values, systematic causes, the size table, protected nodes and omissions.

Step numbers below are the full loop's: 1 run, 2 steps, 3 areas, 4 map, 5 decide, 6 fix, 7 re-run, 8 accept, 9 log, 10 record. Where a rule says `eyes_inspect_steps`, `_changed_areas`, `_evidence` or `_dom`, the `tools/round.mjs` digest (sizes, areas, DOM elements, crops) already holds that data; where it says to save undo copies, write `r<N>.diff`, log a round or record batches, round.mjs does it.

## Who does what: two MCPs, one loop

| Step | Question | Tool | Why this one |
|---|---|---|---|
| Verdict | Does the page match the Figma frame? | Eyes (Strict), read via `eyes_inspect_sessions` / `_steps` | Pixel truth at the real viewport; the status, never the exit code |
| Where | Which areas differ? | `eyes_inspect_changed_areas` + `eyes_inspect_evidence` | Diff, baseline and checkpoint crops in one call |
| Which element | Which DOM node / CSS rule is it? | `eyes_inspect_dom` / `_dom_search` | The checkpoint carries the DOM; the Figma baseline has none |
| Design values | What does the design say, exactly? | REST `/nodes` (units, `absoluteBoundingBox`, bound variables via `prechecks.mjs`); Figma MCP only with no token | Only Figma knows the intended value |
| Baseline freshness | Is Eyes' stored Figma baseline fresh? | REST frame image (`prechecks.mjs --png`); Figma MCP `get_screenshot` with no token | The live design, not Eyes' stored copy |
| Judgment | Which side is wrong? | You | Neither tool decides this |
| Write to Figma | `direction=figma`, or a step-5 code-only element under the write option | Figma MCP (`figma:figma-use`) | The only write path |

Eyes finds *where*; Figma says *what it should be*; neither alone closes the loop.


## Loop steps 3 to 5 (full text)

3. **`eyes_inspect_changed_areas`**, then **one** `eyes_inspect_evidence` call with every area (≤7 per
   call). If the client can't render the inline images, composite each area's diff, baseline and checkpoint
   into one labelled PNG with `sharp` (`tools/composite.mjs` in this skill's folder; its header gives the
   usage) and Read that single image: side by side (`--side`) when the area is narrower than ~700 px
   **before any upscaling** (`--scale=N`), **stacked** (diff, baseline, checkpoint, top to bottom) when
   wider. Every panel carries a text label (DIFF / BASELINE / CHECKPOINT) so you cannot swap them.
   - **Read** the areas top-down: a vertical shift high on the page displaces everything below it, so the
     lowest areas are often pure displacement and say little about their own cause. **Fix** leaf to trunk
     (step 6). Build the size table (end of step 4) from your first area mapping.
4. **Map area → element → rule.** Figma baselines have no DOM: `eyes_inspect_dom_diff` returns terminal
   `no-baseline-dom`, so don't call it for mapping (ignore `domDiff` in evidence too; the one use is the
   superseded-baseline check in the stale-baseline step). Use the checkpoint `domId` with
   `eyes_inspect_dom` (+ the area rect) or `eyes_inspect_dom_search`, then find the selector in the edit
   scope. Each `dom_search` match prints ~1KB of computed style (there is no rects-only option), so keep
   predicates narrow (a named class **and** a `rect.top` band), never "every element above y=500". If a
   search returns more than ~10 matches, narrow it and search again; prefer `eyes_inspect_dom` with the area
   rect when you already know the region.
   Get Figma's exact values from the REST API (the profile's file key): with the env file loaded,
   `curl -s -H "X-Figma-Token: $FIGMA_ACCESS_TOKEN" "https://api.figma.com/v1/files/<key>/nodes?ids=<id>" > <scratch>.json`
   (never echo the token), then read padding, `itemSpacing`, `lineHeightUnit`, child order and
   `absoluteBoundingBox`. Compare **absoluteBoundingBox y/height** against the checkpoint DOM rects to find
   which box gains the pixels. A text decoration (an underline, strike) or per-character weight may sit only in the node's
   `styleOverrideTable` / `characterStyleOverrides`, not in `style`: read both when a text looks different.
   `lineHeightUnit: INTRINSIC_%` → CSS `line-height: normal`. A rule that sets
   no line-height inherits the body's, the commonest cause of a page that is too tall; `FONT_SIZE_%` →
   unitless ratio (`lineHeightPercentFontSize/100`).
   **Whole-pixel line boxes:** Figma lays text out on whole-pixel line boxes (`round(lineHeightPx)` per
   line: 12.3→12, 19.575→20, 22.5→23, 29.7→30), while a browser's `normal` can differ (10.5px Roboto → 13).
   Apply this **only when measured**: a size-table row (or a direct box measurement) shows a text block's
   height differing from its Figma `absoluteBoundingBox` height, by a whole pixel or a fraction, and the
   residual accumulates down the page (several blocks, or a displacement that never closes). Then set `line-height` to Figma's rounded
   px value, not `normal` or the ratio. It is not the default for every `FONT_SIZE_%` value, and a sub-pixel
   box difference is not by itself evidence of text-width rounding: measure the box before naming a cause.
   The box can match while the **glyph sits 1 px off** inside it (Chrome rounds ascent and descent separately):
   then use e.g. `line-height:25px;padding-top:1px`, and confirm by ink position (see sub-element offsets below).
   When a baseline crop is hard to read (a thin rule, an anti-aliased edge, a hidden layer), render the
   Figma node itself over REST (`/v1/images/<key>?ids=<node>&scale=2`, or `get_screenshot` with no token) and read it
   next to the checkpoint crop. Example: a card can draw a corner-cut notch even though the instance that
   makes it is hidden.
   Two more systematic causes: Figma text boxes drop the **trailing letter-spacing** that CSS adds after
   the last glyph (nav links and button labels come out about 1.7px wider per box; use `margin-right:-<ls>`
   or `padding-right:calc(<pad> - <ls>)`); and a frame with `clipsContent` hides its children's drop
   shadows. Fix it by clipping the same way, preferring `clip-path` on the element's own box removed on
   `:focus` (on a container, `:focus-within`) over `overflow:hidden` (which cuts focus rings; check the focused state at the frame width),
   keep it if step 8 accepts, and note it in the report for a designer.
   **Size table (required before the first fix of any tier, once per target; it drives the fix order).**
   The one exception: a target whose evidence is a single area on a single element. Figma builds a layout from the leaves
   up: leaf sizes decide container sizes, and container sizes decide positions. So find the wrong leaves
   first, by **size, not position**. One REST `/nodes` call on the frame (`depth` as needed) gives each node's
   `absoluteBoundingBox` width and height, padding, `itemSpacing` and `lineHeight`. Match each Figma node to
   its DOM element by text, name or order, and confirm the pair by height and position only: never put a
   Figma TEXT node's width against a block DOM element's (the block fills its container: false deltas of
   +300 to +900 px). Take the element's rect width and height from the checkpoint DOM
   (`eyes_inspect_dom`), and write `<run records>/<ts>/sizes.md`: node | Figma w×h | DOM w×h | delta | element
   and rule. A row with a delta in its **own** width or height is a leaf or container fault; a row whose size
   matches but whose position is off is placement. Match only what you can pair with confidence: unpaired
   nodes go in a "not matched" list, never guessed. Filling the table is the one sanctioned use of a small
   local script: flatten the checkpoint DOM JSON into `selector | rect w×h` rows in a scratch directory
   (`dom_search` has no rects-only mode and costs ~1 KB per match).
   **Sub-element offsets** (a glyph or icon off by a pixel inside a correct box, alignment inside a stretched
   block) are invisible to DOM boxes and area counts. A second sanctioned scratch script: with `sharp`, measure
   the ink rows/columns (or centroid) of the same crop in the baseline and the checkpoint and compare them
   (`tools/ink.mjs` in this skill's folder). Inherited `text-align:center` centring text inside a stretched
   flex child is a common one (a 4 px offset). Without a Figma token the Figma sizes come from the MCP
   and are approximate: say so and keep deltas under ~2 px as "within tolerance".
5. **Decide which side is wrong.** Figma self-contradictions still get **one code fix attempt each**
   (kept if step 8 accepts), and are also reported for a designer. Only these are never touched:
   - **protected nodes** (any owner ruling in the profile, where one side is the agreed truth; only what
     the row protects, see the protected-node guard in "direction=figma"):
     name each in the report as "left alone: owner ruling", with the node id and the side that wins ("none
     yet: owners undecided" when the profile names no winner). What a row protects includes its code-side
     counterpart (a Figma stroke's matching clip-path or border). A node
     is protected only because the profile lists it, never because a comment or commit says so (see
     "Staging markers are not evidence" below). Re-verify before a run each row's protected property with the read tool that carries it (copy and strokes
     through a `use_figma` read or REST `/nodes`; `get_metadata` shows only id, name, position and size);
     what cannot be verified stays protected. The live file wins over the profile's list only where it
     was verified. Re-verify only the rows on the target frames of this run; rows on other pages are
     not read and stay protected as listed.
   - **Figma omissions** (hidden layers whose code element is in use: referenced by a test, a handler or a
     translation key): never hide or delete them in code to clear the area; name the node ids in the report
     as omissions for the designer. The same rule applies to any hidden Figma node whose code element is
     exercised by a test.
   Systematic Figma-side causes to try once and expect step 8 to judge:
   - masters and frames with an INSIDE stroke: **compare insets, not padding numbers.** Read `strokeAlign`,
     `strokeWeight`, `strokesIncludedInLayout` and the four paddings from REST `/nodes`. Figma's content
     inset is padding + stroke weight when `strokesIncludedInLayout` is true, and padding alone when it is
     false (the stroke then overlaps the padding). The CSS inset is border + padding. Pair the two insets,
     then confirm with the checkpoint DOM box against `absoluteBoundingBox`. A Figma padding that already
     equals CSS border + padding, with the stroke included, double-counts the border: a systematic Δ-2 (for
     a 1 px stroke) on buttons, chips and tiles. The code fix is often rejected by step 8 (it can wrap a
     label elsewhere); report the double count for a designer either way;
   - screen frames drawn at code size, so a component fix to match its master worsens the page.
