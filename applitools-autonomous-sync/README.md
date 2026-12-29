# applitools-autonomous-sync

A Claude Code skill that imports an Applitools Autonomous test into Playwright code
(`eyes.run()` sentences or locators), and keeps that port in sync when the Autonomous
test is edited. It can also push spec edits back to the saved test.

Author: Barry Solomon, Applitools

## Install

Copy this folder to `.claude/skills/applitools-autonomous-sync/` in the target repo
(or `~/.claude/skills/` for every repo). Needs Node 18+ and Claude Code.

No repo? [docs/AUTONOMOUS_WITHOUT_A_REPO.md](docs/AUTONOMOUS_WITHOUT_A_REPO.md) sets up an empty folder
where Claude writes, pushes and runs Autonomous tests.

## Use

Set `APPLITOOLS_API_KEY` (environment or `./.env`), then ask Claude, for example:

- "What Autonomous tests do we have, and which are ported?" (every run starts with this list and asks what to do)
- "Port this Autonomous test to Playwright: <autonomous.applitools.com editor URL or test id>"
- "Sync tests/quote.spec.js with its Autonomous test. What changed?"
- "Push my spec edits back to the Autonomous test" (shows a plan first, writes only after you say so)
- "Export the Checkout app so its tests are in git" (read-only; secrets written as `***`)
- "Run it in Autonomous and tell me the result" (starts one run, waits, reports that run's id, status and results link)

The scripts can also run alone:

    node scripts/list-autonomous-tests.mjs [--filter name] [--json]
    node scripts/fetch-autonomous-test.mjs "<editor URL | test id>" --out def.json
    node scripts/diff-autonomous-test.mjs  "<editor URL | test id>" tests/my.spec.js
    node scripts/export-autonomous-app.mjs "<application URL | app id>" [--out autonomous] [--history] [--check]
    node scripts/find-init-flow.mjs        "<application URL | app id>"  # the flow that loads the probe library (SKILL.md §8)
    node scripts/run-autonomous-test.mjs  "<editor URL | test id>"      # or --result "<results URL | run id>"
    node scripts/check-setup.mjs                                        # key (env var, else ./.env), .env guard, local runs

`scripts/autonomous-js.mjs` is not a command: specs import a copy of it for `js('<label>', \`code\`)`,
a labelled JavaScript step (SKILL.md §3).

## Things to know

- The skill reads and writes the test definition over an **undocumented** Autonomous
  REST route. It is not a supported API and can change without notice.
- Reads are free. Writes need `--push --apply`, are version-locked, and never touch
  Eyes baselines.
- Checkpoints that are added, renamed or removed in a sync come back Unresolved on their
  first run. That is a changed test, not an app regression.
- Autonomous tests are lists of steps. An if/else is saved as linked steps; in the spec it is a real `if` block with `// condition: <saved wording>` on the `{` line, and it pulls and pushes like any other step. A loop, callback or untagged `if` around a step, or step text built from variables, is reported by the diff, and `--push` refuses until it is flattened or tagged `// port-only`.
- `--create` makes a new saved test from a spec; reusable flows are `// flow: <name>` lines and are created first.
  It reads the first test whose title contains `eyes.run`. For any other title, add `--test "<part of the title>"`;
  without it the script stops with `no test title matching /eyes\.run/`.
- Known limits: only the test body is scanned, so steps inside a helper function defined elsewhere are not seen, and a checkpoint whose options are a variable is compared by name only. Read the push plan before `--apply`.
- A saved test can go stale against a live site (renamed labels, removed fields). The port
  runs the saved wording first, rewords only the steps that fail, and reports them as bugs
  in the saved test.
- A new port's first green run can come back Unresolved instead of New, because earlier
  failed runs saved an empty baseline. Accept it once.
- URL-list tests are fetched and ported by hand (the diff script exits 2 on them).
- Error bodies from the route echo the API key. The scripts redact them; if you curl the
  route yourself, redact before sharing output.
