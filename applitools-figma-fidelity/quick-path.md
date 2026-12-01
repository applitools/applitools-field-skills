# Quick path: "am I still in compliance?" (loaded on demand by SKILL.md)

Step numbers below are the full loop's: 1 run, 2 steps, 3 areas, 4 map, 5 decide, 6 fix, 7 re-run, 8 accept, 9 log, 10 record (the runbook in SKILL.md numbers them differently: decide is its step 4, accept its step 6).

**A short "am I still in compliance?" request** ("did my change drift", "still matching Figma?")
with no target named uses this group, the quick path (its own intent: measure only, two runs, a temporary restore with a hash check, no loop records beyond a scratch folder), without asking
anything else except question 3: run the affected targets at Strict and report each status and changed-area count.
**A target that is not Passed does not by itself say the change caused it:** it may already have
been drifted. Run the same target once more on the committed code as a control, **without touching
the person's tree otherwise**: copy each changed file to an undo folder, write its `git show
<ref>:<file>` version over it, run, then copy the person's version back and check the hashes
(step 7's undo pattern; never `git stash`). Report the delta in areas and diffCount, and read it
as follows: a diffCount difference within the run-to-run swing (about ±7, step 8) is noise; the
change's footprint is where the area *geometry* differs (measured: a one-rule edit left both runs
Unresolved at 16 areas, and only the areas around the edited rule were re-shaped).
**An area count cannot show every drift:** with displacements ignored, a sideways move is not
marked, and an already-marked block hides a new difference. So also compare each changed rule's
new value, and each changed visible text, with the Figma value for the same node (Figma REST
`/nodes`: spacing, size, colour, characters, as the checkpoint DOM sees it) and say which side the
person's value moved toward. Run the control with the same cache setting as the change run (bypass
neither or both), and put the person's pages and the control in separate invocations. With no session
given, the stale-baseline check uses the change run's own session. The pre-checks' token table is
skipped here.
**Scope of the quick path:** it keeps the stale-baseline check (a superseded baseline voids the
verdict) but not the loop's records, report or paper; answer in the conversation (`report=no`)
unless the person asks for a report. Say in one line that a fix run is available; ask nothing.
This path is for a request that asks about a change; it is not offered as an option in the
