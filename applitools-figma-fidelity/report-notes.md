# Writing the report with tools/report.mjs (loaded by SKILL.md after the last run)

The script fills every section the records hold: chips, edits table (final-copy file:line, old → new, fix),
figures (Figma frame, before checkpoint, before and final diff per page, checked to be PNGs), timing,
one line per run, height accounting, undone fixes, settings line, credentials (from `preflight.json`), token table,
starting-point facts, git state, report name and numbering, and the paper.

**Run names on every person-facing surface** (hand-back, report, notes): r0 is "Before (measure only)"; each edit round rN is "Fix N", with one sentence on what changed, why, and the result (areas and height before → after, then kept or undone); the last run with no edit is "Confirm (no edits)", never counted as a fix; ref1/ref2 are "<page> check before/after" with why they ran. The total reads "N fixes kept, M undone, plus before and confirm runs". The suffixes (r0, r1, ref1) appear only in parentheses, for traceability; file names and records keep them. You write only the judgment, in
one notes file (markdown strings), then run it once:

```
cat > scratch/<ts>/notes.json <<'EOF'
{ "title": "...", "short": "...", "differed": { "<file:line as round.mjs printed it>": { "what": "...", "design": "..." } },
  "protected": "...", "startPoint": "...", "mcp": [["<server>", "<tool>", "<calls>", "<what for>"]],
  "notShown": "...", "questions": "...", "notCovered": "...", "codeOnly": "...", "toggled": [], "omissions": "...", "blast": "...", "rejectedWhy": "...", "refWhy": "..." }
EOF
node <skill>/tools/report.mjs --records <records> --ts <ts> --reports <report folder> --notes scratch/<ts>/notes.json --figma-key <key> --scope "<edit scope>"
```

What each note must say (plain language for a design lead and an engineering lead; no internal vocabulary,
no owner or agent names, no wording from code comments or commit messages; every number traceable to the
records, Eyes or Figma):
- `title`: a plain title ("Keeping the Quote page true to its Figma design"). `short`: what the page is for,
  the question, what the skill did, and whether the end state is Passed or what remains (the script adds
  the before/after numbers).
- `differed`: per edit hunk, what differed and the design value (with its Figma source).
- `protected`: **every** protected row in the profile as `<id>: left alone, owner ruling, <side> wins` (or
  `none yet: owners undecided`), adding `not on this target, not re-verified` for rows on other frames; then
  the specs the profile says go red on a correct fix.
- `startPoint`: how the baseline freshness was judged (the script states cache bypass, baseline DOM, sizes,
  sessions); add the protected-row re-verification and anything you checked.
- `mcp`: your own MCP calls per server and tool (count them from your own calls; `[]` when you made none).
  The tools' REST calls are counted for you: preflight, prechecks, round and report append every Eyes and
  Figma request to `<records>/<ts>/calls.jsonl`, and the report prints them as a table with the MCP tool
  each one stands in for, and proves from the log that every call was a GET. The script adds that no MCP
  call resolved, accepted or added a region unless `mcpNote` says otherwise.
- `notShown`: causes with no area of their own, and position conclusions marked as inference.
- `questions`: Figma-side defects for a designer as `node.property: current → proposed (reason)`, omissions,
  structural calls with their evidence (`file:line`, commit), stray marker comments removed (count and file).
- `notCovered`: other pages, suites and outputs sharing the edited rules, as "would be expected to move".
- `codeOnly`: **every** code-only element, one bullet each, kept or not: its label, exactly `Figma omission` (has
  value) or `code-only drift, removal candidate` (no value); the four diagnosis parts, each as `file:line`, a
  commit, or `searched \`<command>\`: no hit` (a part with none of these is not evidence); and both
  resolutions (add to Figma: parent node, position, label, style; or remove from code).
- `toggled` (only under Toggle code-only elements off): one object per toggled element,
  `{"id", "at": "file:line", "diagnosis", "specs": "file:line list, or none found by <command>", "putBack"}`;
  the script then prints "Passed with N elements toggled off" instead of a bare Passed.
- `omissions`: Figma-only elements (node ids) and the node to add for each code-only element with value.
- `blast`: specs expected to go red: `grep` the spec folders for each edited property's old value and the
  edited selector or label, listed as `file:line`; a hit on another property is "same value, other property,
  not affected".
- `rejectedWhy` (optional): why each undone fix was undone, beyond its verdict, naming it "Fix N".
- `refWhy` (optional): why the page checks before/after ran, when it is not the default (a fix may touch a
  rule the surface's other pages share).
- In `short` and every other note, use the run names above, never "round N" or a bare suffix.

Then open the hand-back with the verdict line and end it with the two `file://` lines the script prints,
a one-line note that the `.html` is the self-contained, shareable copy, and: *a deck and a paper can both be
made from this report.* `report.md` holds the full report rules; read it only for `report=no`, a run without the records, or a section the script reports it could not fill.

