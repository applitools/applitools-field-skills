# Pre-checks and reading a run (loaded on demand by SKILL.md)

Full rules behind the digest lines of `tools/round.mjs`: token check, stale-baseline check, and what sizes and heights mean (steps 1 and 2).

Step numbers below are the full loop's: 1 run, 2 steps, 3 areas, 4 map, 5 decide, 6 fix, 7 re-run, 8 accept, 9 log, 10 record. Where a rule says `eyes_inspect_steps`, `_changed_areas`, `_evidence` or `_dom`, the `tools/round.mjs` digest (sizes, areas, DOM elements, crops) already holds that data; where it says to save undo copies, write `r<N>.diff`, log a round or record batches, round.mjs does it.

## Pre-checks (before any edit)

Both are **hints, not verdicts**: they say which rules to suspect, Eyes decides, and neither drives an
edit on its own. The token check is free; the stale-baseline check needs a session: it uses the `session`
given, else it runs right after the before-run and before any edit.

**Token check and stale-baseline check (always):** the reference's own pre-checks, `references/<reference>/prechecks.md` (Figma: `references/figma/prechecks.md`).

**Local meter (optional).** If the profile names a cheap per-component delta script, use it as a hint
only. Check its stated limitations first: a hardcoded viewport that is not the frame size, false insets
on centred containers, and a floor above ~2% make its numbers suspect.


## Loop steps 1 and 2 (full text)

1. **Run Eyes at Strict** (the before-run is skipped if `session` was given), with the profile's page or
   component command, the match level Strict, the displacements setting, and a run-unique batch name:
   `<ts>-r0` for the before-run, `<ts>-r<N>` for round N's re-run, `-ref<N>` for the
   N-th reference run, `-ctl<N>` for a control run (quick path or Figma-direction control) and `-ovr<N>` for
   an override score run, each prefixed with `<ts>` (`<date>-<HHMM>-<3 random chars>` from `tools/preflight.mjs`: a
   name without the time collides with earlier runs the same day, one without the random part with a
   parallel run started in the same minute). Redirect output to `<run records>/<ts>-<suffix>.log`.
   Read the status, never the exit code: a harness may exit 0 on a diff. Map each printed session URL to its page by `sessionName` with `eyes_inspect_sessions` (a multi-page log does
   not say which URL is which page, and the order changes between runs). Take the session URLs from the
   profile's batch-URL pattern; a story marked as known drift may print only a batch URL, so list it with
   `eyes_inspect_sessions` (`format: "scenarios"` is the small one).
   **A Passed run may print no URL at all** (the diff error is what carries it). Then find the batch by its
   run-unique name: list batches over REST (`GET /api/v1/batches?start=…&end=…`, the window around the run)
   and match the name, then read its sessions with `GET /api/sessions/batches/<id>/?format=json` (read key).
   This is also why the batch name must be run-unique.
   **Each surface has its own displacements setting.** A pages spec and a component spec can differ (one
   may always mark moved content). Read what the surface you run actually sets and state that in the
   report, not only what the request said.
   **A harness change mid-run** (spec, config, SDK patch) changes what the counts mean. Note from which
   round it applied, treat that round as the new starting measurement for the targets it affects, and
   never compare area counts across it.
2. **`eyes_inspect_steps` first** (pass the full session URL including the account id, or it fails; take
   the id from this run's own printed URL, as the profile says). Compare checkpoint size, baseline (Figma frame) size and the
   environment viewport.
   - viewport ≠ frame → harness/SDK bug, **not CSS drift**. Fix the harness (report it if it is outside
     the edit scope), never CSS.
   - baseline image ≠ viewport (a frame with an unclipped drop shadow renders larger than its box): the
     SDK sizes the viewport from the frame's `absoluteBoundingBox`, but the image comes from its render
     bounds. That is a Figma-wrapper issue for the report.
   - a page whose card is **vertically centred** (a sign-in page) pins the height at the viewport too, and a
     shorter card shifts the whole box by half its height change, so the area count can jump (9 → 19 in one
     round) without a regression. Track the card's **top and height** from the checkpoint DOM instead.
   - a page shell with `min-height:100vh` (or similar) pins the checkpoint height at the viewport, so a remaining
     content-height gap of a few px can be invisible in the height; trust the size table, not the height, to
     finish. Take the content height from the main/wrap element's DOM height, not the page height.
   - viewport = frame, checkpoint taller/shorter → the content really is taller/shorter: real drift,
     usually the cumulative sum of the vertical offsets below.
   - **Compare heights before trusting the area list.** With `displacements: ignore`, a block that only
     moved gets no changed area (measured: a 12 px shift of a whole intro block marked nothing). The
     height gap is then the only sign. Account for it round by round (sum the per-round height changes)
     and mark that as inference. A Passed under `ignore` at Strict says no area exceeded Strict's tolerance:
     it says nothing about positions, and Strict has passed a visible token-colour change (measured
     2026-10-13). Equal height is supporting evidence for positions, not proof (shifts can cancel, a sideways move
     changes no height).
