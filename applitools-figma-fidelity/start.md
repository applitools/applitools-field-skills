# Start of a run: inputs, start questions, preconditions, modes (loaded on demand by SKILL.md)

Read by the main session before it asks anything or dispatches the loop. A loop subagent reads it only when its dispatch lacks an answer, a credential outcome or `<ts>`.

Step numbers below are the full loop's: 1 run, 2 steps, 3 areas, 4 map, 5 decide, 6 fix, 7 re-run, 8 accept, 9 log, 10 record. Where a rule says `eyes_inspect_steps`, `_changed_areas`, `_evidence` or `_dom`, the `tools/round.mjs` digest (sizes, areas, DOM elements, crops) already holds that data; where it says to save undo copies, write `r<N>.diff`, log a round or record batches, round.mjs does it.

## Inputs (ask only for what is missing; defaults in brackets)

- `direction`: `code` [default] (edit code to match Figma) or `figma` (edit Figma via MCP to match code).
  Use `figma` only when the person explicitly asks for it in this run; never edit an existing Figma design
  otherwise, except a step-5 code-only element under the write option chosen. The Figma write option is asked on every run, in every direction (start question 3).
- `mode`: `inline` [default] | `branch` | `propose`. "Auto heal" / "heal" means the default: `inline`,
  direction `code`, fix everything possible. It still asks for the target when none is named, and it
  never touches a protected node.
- `report`: `yes` [default] | `no`
- `target`: one screen or component, a list of them, or `all` (only when asked for explicitly). [ask when ambiguous]
  The one input with **no default**: when the target is ambiguous and the question goes unanswered (or
  no one can be asked, such as a subagent given a bare request), run no Eyes test and edit nothing. List
  the candidates with their latest status (the lookup in start question 1) and return that list; the main session asks question 1 from it.
  Never pick a target yourself.
- `displacements`: `ignore` [default] | `report`. `ignore` means content that only moved is not marked
  (`ignoreDisplacements: true`), so a Passed does not by itself certify element positions. `report` marks
  moved content as a changed area (stricter). Never asked: it is `report` only when the request says so
  ("count moved content", "displacements report") and the profile lists a displacements knob. Changing it
  changes what earlier results mean: do not compare counts across settings.
- `max`: rounds [15]. The first Eyes run of the target (the **before-run**, run 0) is a measurement, not a
  round. A **round** is one batch of edits plus its re-run, and `max` counts rounds only: reference runs
  (step 6) and void runs (a re-run that measured nothing: a wrong server, a failed start) do not count.
  Every Eyes run still costs credits.
- `build`: the variant the profile names as the one aligned with Figma [the profile's default].
- `reference`: where the expected design comes from [`figma`, the only one so far]. Taken from the request,
  else the profile's `reference:`; never asked while `figma` is the only folder under `references/`. Read
  `references/<reference>/<reference>.md` once, before the before-run.
- `stack`: how the site is built [`plain`]. The request naming it beats the profile's `stack:` pin, which
  beats detection. Detection, read-only, before any question: `git ls-files '*.csproj' packages.config |
  xargs grep -l 'EPiServer.CMS'` finds one → `optimizely` (name the package and major version as the
  evidence); nothing found → `plain`. Never asked. Read `stacks/<stack>.md` once, before the start questions
  (the Optimizely file adds what it must detect and ask).
- `session`: an existing Eyes session URL to start from (it replaces the before-run). Run the stale-baseline check on
  it first: if its baseline has a DOM, the session is not a usable start (the check says what to do).

**Default goal: fix everything possible.** Work through every changed area on the target until Eyes
Passes or only protected nodes remain. A rejected fix is not a reason to stop: mark it, move to the next
cause. Report-only is `mode: propose`, never the default.

### Targeting and the three start questions

The default scope is **one** target: a single Figma screen or a single component test. The run asks at
most **three questions, all at the start, before the before-run**, with `AskUserQuestion` (never improvise
your own question), skipping any the request already answers. Question 1 can be split into one question
per surface, so one `AskUserQuestion` call holds up to four questions. Nothing is asked after the before-run.
Use exactly these tab headers, in this order: `Pages`, `Components`, `Fix or check`, `Extras`. The
intent options are labelled `Fix the code` and `Check only, no edits`.
- If the request names one target, or the context makes it unambiguous, question 1 is skipped. Question
  3 is still asked.
- If it could mean several ("fix the figma tests", "validate figma fidelity", "auto heal figma", "the
  Unresolved ones") and doesn't say all, ask question 1.
  1. **Targets: one `multiSelect` question per surface, all in the same `AskUserQuestion` call** (a
     "Pages" question and a "Components" question when the profile lists both and the request names
     neither; only the named surface's question otherwise). The person picks what to check by name, never
     by status. Run and fix only what is chosen across both questions.
     - **Pages question:** one option **per page**, labelled with the page's name only ("Quote"), its
       description giving the latest status and the frame id ("Unresolved · frame 10:2"). With room left
       (at most 4 options), add "No pages" as the last option. With more than 4 pages, use the profile's
       page groups the same way as components below.
     - **Always ask both surfaces.** When the profile lists components and the request names no
       target, ask the Pages and Components questions together in the same call, every time (the
       person skips a surface with "No pages" or `none`). When the request names one surface only, ask
       only that surface's question. A pages-only answer runs no component test and never forces a
       component pick.
     - **Components question:** one option **per logical group**, at most 4. Take the groups from the
       profile's component-groups field. Without one, derive them: section = the first segment of each
       story's `title`, then merge small, related sections until there are at most 4 groups, and offer to
       write them into the profile. Label each with a plain name ("Forms", "Buttons & chips"). The
       description lists **every member by name with its latest status** ("Field Text Passed, Field
       Select Unresolved, ..."), so the person sees each one without a separate status group. The
       question text says how to narrow or skip: "Pick groups, or type names (e.g. `Chip Info, Form/*`)
       or `none` under Other." A chosen group runs in full; names or a glob typed under Other run only
       those.
     - Selecting every option of a surface is "all" for that surface: there is no separate "All" option.
     - Never offer a status group ("Unresolved", "Passed") as an option: status goes in the descriptions.
     - **Changed since <ref>** (pages and components): the targets a code change touches, when the
       profile names an affected-targets command for the surface (pages: a changed page file touches that
       screen; a changed stylesheet is diffed rule by rule and only the screens whose DOM matches a changed
       rule's selector are touched, so state-only or unused rules do not widen the set; components:
       affected stories). Treat the command's output as a hint with known limits (cascade-order changes
       and elements that only exist after interaction are missed): when the person needs certainty, run
       the surface in full.
       Default ref is the working tree against HEAD; offer the last pushed commit when asked "since I
       last pushed". Nothing changed: say so and offer to check everything anyway. No command in the
       profile: skip this group.
       **A short "am I still in compliance?" request** ("did my change drift", "still matching Figma?") with no target named: load `quick-path.md` (this skill's folder) and follow it. It is measure-only (two runs, no loop records) and asks nothing except question 3. It is not offered as an option in the target questions.
     Cap one fix round at what the tiers can batch; run the final full pass sharded across workers if
     the profile gives a shard flag.
     **Latest status:** this lookup needs the read key, so validate it (Preconditions) before question 1, and
     name an invalid one in the first question instead of showing a status. List batches over REST by the harness's batch-name pattern (CI batches count). Take the status from batches of
     the profile's default build and server only: a batch whose name carries another server URL or build
     (a worktree, a scratch run) measured a different tree, so leave it out and say how many were left out. The
     batch list takes `pageSize` 1 to 100 and returns the newest first, so scan one day at a time when a
     window may hold more than 100. Then read that batch's sessions (read key). Nothing found: say so in
     the question text ("no status in the last N days") rather than inventing one.
  2. **Intent**: fix (`mode inline`, the default) or measure only (`mode propose`). Asked only when
     question 1 is asked and the request states no intent. A verb like validate, check or audit suggests
     measure only; say so in the option text. "Auto heal" answers it (inline).
  3. **"Besides fixing code drift, what may this run also do?" (`multiSelect: true`): asked on every run,
     in every direction (also `code`), even when the request names one target and every other question is
     skipped.** Exactly these four options:
     **Nothing else (report only)** (default; same as the Report only write option), **Before/after page in
     Figma** (= Review page on a copy), **Update the Figma design** (= Update the design in place), and
     **Toggle code-only elements off** (below). Before/after page together with Update means: write in
     place, and the review page records Original vs the updated frame. "Nothing else" picked with another
     option counts as that other option alone. An option the person named up front answers it ("just
     report" = Report only, "propose it on a copy" = Before/after page, "update Figma directly" = Update).
     "Auto heal", a direction or a silent default is not an answer.
     **Toggle code-only elements off:** a code-only element (step 5, with or without value) is commented out in the
     edit scope in exactly this form: the element's markup, unchanged, inside one comment that starts with
     the marker, `<!-- figma-omit <id>: <original markup> -->` (if the markup itself holds `-->` or `<!--`, report
     the element instead of toggling it); never `display:none` or any CSS hiding; one comment per element,
     each logged in `<ts>.json` with file:line and the original markup so it can be put back. The put-back
     instruction is always: "replace the `figma-omit <id>` comment with the markup it holds" (never "delete the
     comment lines", which deletes the element). It
     is never a fix: the verdict says "Passed with N elements toggled off" (or the remaining areas; `report.mjs` prints it from
     the `toggled` note), the
     report lists each toggled element with its diagnosis and every spec that uses it (expected to go
     red), and the hand-back says how to put them back. Protected nodes' code counterparts are never
     toggled. Without this option the step-5 rule stands: no code element is removed.
     In `propose` and on the quick path, an answer other than Report only is recorded but not acted on
     (nothing is written to Figma); say so in the settings line.
     When it is Report only and the run found (looked at and saw, not known from the profile) a code-only
     element with value or any Figma-side difference (protected nodes included), one line says no review
     page was built because writes were off.
  **Answers are stated one way everywhere** (confirm line, final summary also with `report=no`, run
  report): `chosen` when answered (or named up front), `asked, no answer: defaulted to <value>` when the
  question was asked and not answered (also when no one could be asked, for example a subagent given a bare
  request: say "could not ask" in the reason), and `not asked: default <value> (<why>)` when the question
  was legitimately skipped (intent with one target named; the write option is never skipped). Displacements
  are never asked: state them as `not asked: default ignore (not in the request)` or `chosen: report (in the
  request)`. Every summary line carries the `<value>`, with `report=no` and `report=yes` alike (the verdict
  line plus the write option, displacements and the links). An unanswered question never blocks: the run
  proceeds on the default (Report only, `inline`). The one exception is an ambiguous target, which has no
  default (see Inputs). Everything else stays a default, shown in the confirm line.
  **Confirm line:** after the start questions and before the before-run, print one line to the person in
  the conversation (not only in the records or the final summary):
  `Settings: direction <d>, build <b>, match Strict, max <n>, targets <...> (<state>), intent <...> (<state>), Figma writes <value> (<state>), displacements <value> (<state>), reference <r> (<state>), stack <s> (<state>).`
  where each `<state>` is stated as above. Print it even when no question was asked, and also when no
  person is watching (a subagent prints it as a text message too). It is not a question and needs no reply;
  the run goes straight on. **Make it provable:** write the same line to `<run records>/<ts>-settings.txt`
  and start the before-run's command with `cat <run records>/<ts>-settings.txt &&`, so no `-r0` run exists
  without it. Copy the line verbatim into the hand-back. Never write "confirm line printed" unless that text
  message exists in the conversation. Each setting the request names (a target, the intent, the match level,
  the mode) is `chosen (in the request)`, never `not asked`. The match level is never asked: it is
  `not asked: default Strict (profile)` or `chosen: <level> (in the request)`. Reference and stack are never
  asked: `chosen (in the request)`, `profile`, `detected: <evidence, e.g. EPiServer.CMS 12.x>`, or
  `not asked: default <value> (<why>)`.
- Run `all` only on an explicit ask.
- Phrases that must trigger this skill: fix / heal / auto heal / validate / check / audit / compare the
  Figma design against the code, "how close is the code to the design", "why is <page> Unresolved".
  "Update Figma to match the code" is direction `figma`: state that code-only is the default and ask
  question 3 before any write. Not this skill: accept or save baselines, functional test fixes, creating a new Figma design.

### Who runs what: main session and subagent

Only the main session asks the start questions; a subagent never asks the person anything and never
returns a question (an ambiguous target is a stop that returns the candidate list, see Inputs). If your client can delegate, the main session (1) chooses `<ts>` and records the start
hashes (Preconditions), (2) validates the credentials, (3) asks the start questions, then (4) hands the
loop to one subagent whose prompt carries `<ts>`, every answer (each stated as above), the credential
outcomes and the hard rules (Never). The Eyes evidence images then stay in the subagent's context. A
subagent missing an answer uses the default and says so; one missing `<ts>` creates it and says so; one
missing the credential outcomes validates them itself. Steps the profile assigns to "after the run" (see
Then) stay with the main session.

## Preconditions: stop before the before-run if any fails

**Tools for a write option.** Before start question 3, the main session checks that whoever runs the loop has the
Figma write tools (`use_figma`, `create_session`). A subagent type without them cannot honour Review page or
Update in place: run the loop in the main session or a general-purpose agent, or say up front that the option
will end as `NOT WRITTEN: tool unavailable`.

**Run `tools/preflight.mjs` first** (in this skill's folder; arguments in its header, the profile gives
the values). One call does, deterministically and with no model reasoning: picks `<ts>`, writes
`start-hashes.txt`, validates the run key, the read key and the Figma token (sha1 prefixes only),
probes the base URL, and looks up the newest status per test for the start-question descriptions. Run it
WITHOUT sourcing the env file in your shell (the shell's key is the read key). Use its JSON in place of
the manual checks below; fall back to those only for a field it reports as not ok, and to diagnose why.
The `pre-run-hashes.txt` re-hash and the settings file still follow the rules below.

**Run `tools/records.mjs` for the bookkeeping** (header lists the commands; run from the repo root; every call is
`node tools/records.mjs <dir> <cmd> <ts> ...` with `<dir>` = the profile's run-records folder, and the forms below
show only `<cmd> <ts> ...`): `rehash` writes `pre-run-hashes.txt` and prints the "start point moved"
line when the files differ; `settings` writes and prints the settings line; `undo <ts> <N> <files>` saves the
undo copies before a round's edit (step 6); `diff <ts> <N> [rejected]` writes `r<N>.diff` and the round's
after-hashes (step 10); `restore <ts> <N> <files>` undoes a round and refuses, printing MISMATCH, when a file
changed since that round (the "undo the person orders" rule); `batch <ts> <key> <id> [acct]` records batch
ids in `batches.json`; `final <ts> <files>` writes `final-copy/` and `final-hashes.txt`. Use them instead of
hand-written `cp`/`diff`/`echo`; the file layout is the one step 10 describes. Chain `undo ... && <edit>`: a
failed `undo` must stop the edit.


- `FIGMA_ACCESS_TOKEN` and `APPLITOOLS_API_KEY` are available, from the env file or the shell. Never print
  either, in chat, logs or the report.
- **Validate both credentials; present is not valid.**
  - Applitools can involve **two keys that differ** (a test harness that loads its own env file, and a shell
    key used for REST reads), so check each with the one the work will use. `eyes_verify_api_key` is not the
    gate: it reads env and config files, not necessarily the shell, and it cannot tell a run key from a
    read-capable one. If the profile says one key serves both, one check is enough.
    - **Run key** (the one the test harness uses): load the profile's env file, then
      `curl -s -o "$T" -w '%{http_code}' -H "X-Eyes-Api-Key: $APPLITOOLS_API_KEY" "https://eyes.applitools.com/api/v1/batches?start=<30 days ago>&end=<now>&pageSize=1"`
      with `T=$(mktemp)`. The dates must be RFC3339 **without milliseconds**: from
      `node -e 'const f=d=>d.toISOString().replace(/\.\d+Z$/,"Z");console.log(f(new Date(Date.now()-30*864e5)),f(new Date()))'`
      (portable across macOS and Linux). `200` = good. `401`/`403`: stop before any Eyes run, name the run key
      as rejected, ask for a fresh one. `400` is **your request** (almost always the date format), not a
      credential failure: fix the probe and retry, never report the key as bad. Use
      `https://eyes.applitools.com` unless the profile gives another server URL.
    - **Read key** (REST evidence reads; the shell's `APPLITOOLS_API_KEY`): take the first non-empty
      `batches[].id` from `$T` (parse it with `JSON.parse(fs.readFileSync("$T","utf8"))`: `require()` rejects the
      extension-less `mktemp` file) (an empty id returns 404) and call
      `GET /api/sessions/batches/<id>/?format=json` with the shell's key and no env file loaded. If the run-key
      list did not return 200, list batches with the shell key itself and take the id from that response.
      `200` = good.
      `401`/`403`: REST session reads are unavailable; say so, try the Eyes MCP inspect tools (they need a
      read-capable `APPLITOOLS_READ_KEY`), and if those fail too, stop and report that no run can be verified.
      Empty batch list: mark the read key unverified and say so.
    - To say two keys differ, compare only sha1 prefixes (`printf %s "$KEY" | shasum | cut -c1-8`), never the
      values. Delete `$T` afterwards.
  - Figma: with the env file loaded, `curl -s -o /dev/null -w '%{http_code}' -H "X-Figma-Token: $FIGMA_ACCESS_TOKEN" https://api.figma.com/v1/me`.
    `200` = good. `401`/`403` (expired, revoked or wrong token) is treated exactly like a missing token (see
    below), and the report names the cause as "token rejected (HTTP 401)" or "(HTTP 403)". Any other code or a
    network error: retry once, then treat it as unvalidated and say so.
  - Record the outcome (valid / rejected / missing, no key material) in the report's run header.
- The app answers at the profile's base URL (`curl -s -o /dev/null -w '%{http_code}' <base URL>`; else run the
  profile's start command in the background). Tests may reuse whatever answers on that port.
  **In `branch` mode**, before the before-run, list the listeners on the profile's ports and on the main
  tree's own server, and find which tree each one serves (`lsof -a -p <pid> -d cwd`). Stop each one that
  serves the main tree and was started for this work. Leave running one you must not stop (it belongs to
  another session or to the person). Either way, write one `Servers:` line in the report's run header (or
  the `report=no` summary; the chat alone does not count), for example
  `Servers: stopped none; left :8181 (serves <path>, not started for this work); worktree runs pass http://localhost:<port>/ so they cannot reach it; :<port> started by this run, <stopped | still running>.`
- A valid `FIGMA_ACCESS_TOKEN` is all a code-direction run needs from Figma: every read goes through REST,
  and a missing Figma MCP is not a deviation (do not list it as a blocker or skipped step). No usable token
  (missing **or rejected**): you can still diagnose with the Figma MCP (`get_metadata`, `get_screenshot`,
  `get_variable_defs`, `get_design_context`), but exact line-height units and `absoluteBoundingBox` come
  only from REST. Say so in the report and treat values from the MCP as approximate. Never ask for the
  token in chat. Neither token nor MCP: stop and say so.
- `direction=figma`: the Figma MCP is authorized (in Claude Code, `/mcp` → figma → Authenticate); not
  authorized, stop before the before-run and say so. A Figma write option other than Report only under
  direction `code`: the code loop runs without the MCP; the write phase after it follows `figma-writes.md`
  (each planned write `NOT WRITTEN: tool unavailable`, that phase Stopped; the code fixes already made stay).
- A build variant other than the profile's default only if explicitly asked, and say so in the report.
- **The starting point has not moved.** Record a hash of every file in the edit scope at the start,
  before any question to the person, in `<run records>/<ts>/start-hashes.txt`: one `<hash> <path>` line
  per file, written per file so names cannot be mispaired
  (`for f in <files>; do echo "$(git hash-object "$f") $f"; done`), then `git status --short <scope>`.
  Hash again the same way just before the before-run, into `pre-run-hashes.txt` beside it: a reset or
  someone's edit can land while a question is open (measured: the tree was reset to the committed state
  during the start questions, and only a height equal to an earlier run's start gave it away). If the
  hashes differ, **before starting the before-run** print one line in the conversation,
  `Start point moved during the questions: <file> <old7> -> <new7> (<who or what, if known>); measuring from the current files.`,
  and append the same line to the end of `pre-run-hashes.txt`. Saying it only in the final summary or the
  report does not satisfy this. Never put the files back to the start hashes: the change may be the
  person's own work.


## Modes: where edits land

| mode | code direction | figma direction |
|---|---|---|
| inline | edit the working tree | the write option decides, not the mode: Review page = a new page, In place = the real frames |
| branch | `git worktree add ../<repo>-reconcile-<date> -b reconcile/<date>-<keys>`, link `node_modules` and add `node_modules` (no trailing slash: a link is not a directory) to the exclude file `git rev-parse --git-path info/exclude` names, only if it is not already a line there (`grep -qx node_modules "$EX" \|\| echo node_modules >> "$EX"`), so the link never shows as untracked (a linked worktree shares the main repo's exclude file: this writes git metadata, not a working-tree file); copy the env file; **do not commit** | as inline |
| propose | edit nothing: write the patch and the Eyes evidence behind it | edit nothing: write `node.property: old → new` instructions |

**Mode `propose`: load `propose-mode.md` (this skill's folder) before running it.** It holds the patch rules, the read-only guided review, and the guard that the review tools resolve by default (so every `eyes_review_*` call needs `mode: "inspect"` in any mode).

