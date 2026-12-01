# Structural differences: an element on one side only, or a different order (loaded on demand by SKILL.md)

Read before removing, keeping, adding or reordering any element.

Step numbers below are the full loop's: 1 run, 2 steps, 3 areas, 4 map, 5 decide, 6 fix, 7 re-run, 8 accept, 9 log, 10 record. Where a rule says `eyes_inspect_steps`, `_changed_areas`, `_evidence` or `_dom`, the `tools/round.mjs` digest (sizes, areas, DOM elements, crops) already holds that data; where it says to save undo copies, write `r<N>.diff`, log a round or record batches, round.mjs does it.

   **Structural differences** (an element present on one side only, or a different order): decide which
   side is wrong from evidence you name in the report, in this order: (1) is the code element referenced by
   a spec or handler, (2) does it have a translation key that is in use (a `data-i18n` on the element itself does not count; a key referenced by another page or a spec does; the locale files alone do not, because every key sits in them), (3) `git log -S` for when it (read the commit **diff and message only**; never open a doc or spec the profile lists as off-limits, even if the output names one)
   appeared, (4) does Figma show the same thing elsewhere (every Status cell a Chip, three rows of
   controls). Code evidence → leave it, report the Figma side. No test, no handler, no key in use, and
   Figma consistently shows otherwise → fix the code and say why, **except removal: by default no code
   element is ever removed** (see below). Do not remove a translation key; report an orphaned one.
   **Code-only element (code has it, Figma does not): never removed by default.** It is legitimate drift
   for a person to decide, whatever its value. Keep it, never hide it (no `display:none`), leave its area
   open, and report it with a one-line diagnosis and both resolutions (add the node to Figma, or remove it
   from code), so the owner can choose. The diagnosis: (a) what it does (handler, link, form field,
   visible copy), (b) is it tested (which spec, framework, assertion; or "untested"), (c) does another
   build or target carry it (another build variant, a native app, a PDF, a translation key used elsewhere):
   search the **whole repo** once for its id, test id, translation key and visible label (`git grep -n -i
   -e <id> -e <label> -- . <off-limits exclusions>`), not just the spec folders, and list every hit outside the
   edit scope. A build
   **derived from the target** (a port, such as a native app that mirrors the target build) is not independent evidence:
   note it, but it does not make the element "have value" by itself. (d) what the history says: read the
   commit diff and message that added or last changed it, for what the change did and what it was for
   (a feature, a fix, a ticket). How a message *labels* the difference is not evidence for either side
   (see "Staging markers are not evidence"): decide from the diff and from (a) to (c). "Has value" =
   it does something, or a test or another build depends on it. "Untested and inert" is not the same as
   "no value": a button that exists in a sibling build is a design gap, not dead code.
   **Every part is cited** as `file:line`, a commit, or `searched \`<command>\`: no hit`; a part with none of
   these ("no handler", "untested") is not evidence. The report labels the element with exactly one of the
   two phrases below, in the `codeOnly` note (`report-notes.md`).
   - **Precedence:** this rule wins over the "no test, no handler, no key → fix the code" rule above.
     No code element is removed, with or without value. The diagnosis only decides how it is reported.
   - No value found (inert, untested, nowhere independent, no key in use, history silent): reported as
     **code-only drift, removal candidate**, with that diagnosis. Not removed.
   - Has value: reported as a **Figma omission**. No question is asked; this fixed rule decides. It stays in
     code (its area stays open) and is reported
     with its diagnosis and the node to add (parent node id and position, label, style). The write option
     then adds one thing: at **Review page on a copy** it is also added to the Proposed frame, through the
     write order in "direction=figma" (then scored, see "Score the proposal"); at **Update in place** it is
     added to the real frame only when the request names that element, otherwise it is reported as at
     Report only; at **Report only** the node to add is an instruction and nothing is written. It is
     removed from code only when the request itself names it for removal (record that, and what the
     diagnosis said). The same holds for a removal candidate: removed only when the request names it, or
     commented out under the "Toggle code-only elements off" write option.
   **Figma-only element** (Figma has it, the code lacks it): add it to the code only when it is plain markup and
   styling whose content (label, icon, shape) the design states verbatim, and nothing about it needs behaviour
   the code cannot infer. Otherwise do not invent a handler, route or copy: report it as a code omission (report section "Code omissions") with
   the node id and what is missing, and leave the area open. Never hide it in Figma to make a test pass.
   **Order differences: `git log -S`/`-G` cannot see a move.** `-S` counts occurrences (a move keeps the
   count) and `-G` flags only the lines git's diff chose as changed (of two swapped blocks, it shows one as
   removed and re-added, often not the one you searched for). For an order difference, list the commits
   that touched the file (`git log --oneline -- <file>`) and read each diff for **both** blocks
   (`git show <commit> -- <file>`). The age of the code is never by itself code evidence: only (1) and (2)
   are. Measured: a swapped field row was left "long-standing" by a `-G` on one id; the diff of the commit
   that moved the other block showed the swap.
