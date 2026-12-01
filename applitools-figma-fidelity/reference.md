# Reference for runs: worked examples

Step numbers below are the full loop's: 1 run, 2 steps, 3 areas, 4 map, 5 decide, 6 fix, 7 re-run, 8 accept, 9 log, 10 record (the runbook in SKILL.md numbers them differently: decide is its step 4, accept its step 6).

Read by runs of this skill (SKILL.md points here). The test scenarios are in `scenarios.md`, which a run never reads.

Figma MCP calls (call order, node ids, which read tool): `references/figma/mcp.md`.

## Worked example: one Unresolved page step to its fix

Illustrative: a real fix from one project's build. The numbers belong to that build; the reasoning is what
carries over.

1. **State going in** (after round 3): the page is Unresolved, **1 area**, checkpoint **1440×1013**, against
   the frame's **1440×1001**.
2. **`eyes_inspect_steps`.** The viewport equals the frame, and the checkpoint is 12 px taller. So this is
   real drift, not a harness bug: something on the page is 12 px too tall (step 2, "viewport = frame, checkpoint taller/shorter").
3. **Map to a rule.** The page has three rows of inputs. 12 px over 3 rows is 4 px per row. The checkpoint
   DOM gives the input rule `height:48px`.
4. **Figma value.** REST on the field: its 64 px height = 13 (label) + 7 (gap) + **44** (input).
5. **Edit**, saving the undo copy first: `height:48px` → `44px`. This is a chain drift (other rows depend on
   it), so it went in alone (step 6).
6. **Re-run the page and the other page that uses the rule**: **the page Passed, 1440×1001**; the other page
   went from 3 to 2 areas. Accepted (step 8: the size reached the frame and no area grew).

Earlier rounds of the same run show the pitfall in the other direction. Restoring a card's padding took the
page from 1005 → **1013**, *away* from the frame, while its areas went 17 → 1. That was correct: the padding
put back 8 px that the input drift had been hiding. Judge the areas, not only the height.

## Worked example under `displacements: report`

A covered fix. Round 2 of a three-page run applied eight correct non-shifting fixes to one page. Areas went
from 14 to 17 and the height did not move, because a higher displacement (the top bar and eyebrow) still
marked the same regions. A literal reading says to split the round and redo eight fixes one per round. Instead,
for every fix the checkpoint DOM box (`eyes_inspect_dom` rect) was compared with the Figma value it had been
off by: all eight now matched, and no area below grew for a nameable reason. The round was accepted on that
written judgment, and the report said acceptance rested on box evidence, not the area count. The next round
fixed the displacement and the page went to 1 area.

## Parallel pages

Three pages in one round: each page's topmost shifting fix goes in together and the three tests run in one
invocation. A fix to a rule shared by two of the pages is one cause for both: it goes in alone (or with
non-shifting fixes), then both pages are re-run.
