# Figma fidelity: project profile

Copy this file to `.claude/figma-fidelity-profile.md` in your project and fill it in. The
`applitools-figma-fidelity` skill reads it before the first run, so it never has to guess how your
project is built, tested or protected. Anything left blank is asked for once, in plain words, and the
skill offers to write the answer back here.

Keep it short and factual. It describes your project; the skill holds the method.

## 0. Reference and stack

- `reference: figma` (where the expected design comes from; `figma` is the only one so far).
- `stack: <plain | optimizely>` (how the site is built; leave blank to detect, a value here beats
  detection). For `optimizely`, add the discovery findings `stacks/optimizely.md` asks for (D1 to D15),
  each with its evidence (file:line or command output) and marked `detected` or `asked`.

## 1. Figma

- **File key:** `<fileKey>` (from `figma.com/design/<fileKey>/…`; for a branch URL use the branch key).
- **Frames under test** (name → node id; ids use a colon, URLs use a dash):

| Name | Node id | Page or story it is compared with |
|---|---|---|
| `<Screen>` | `<123:456>` | `<route or story key>` |

- **Protected nodes**: nodes the owners have ruled on, where one side is the agreed truth (or the owners
  have not decided yet). The skill never "fixes" these in code and never writes to them in Figma. Give the
  ruling and which side wins. Only this list makes a node protected; a code comment does not.

| Node id | What is protected (whole node, or one property) | What differs | Which side wins |
|---|---|---|---|

- **Known Figma omissions** (hidden layers whose code element is in use): node ids and the code that uses them.

## 2. How Eyes runs

The skill needs an Eyes test that compares each Figma frame (baseline) with the live page or component
(checkpoint). Give the commands; `{name}`, `{round}`, `{date}` and `{time}` are filled in by the skill; the batch name it builds is `<ts>-r<N>`, with `<ts>` = `<date>-<HHMM>-<3 random chars>`.

- **Page test command:** `<npx playwright test … -g "{name} matches" …>`
- **Component test command (if any):** `<…>`
- **Component groups (for start question 1):** at most 4 named groups, each listing its stories by
  title, every story in exactly one group (for example "Forms: `Form/Field`, `Form/Radio`"). Without
  this field the skill derives groups from the story titles and offers to write them here.
- **Environment knobs the harness reads** (list only those that exist): a run or batch name
  (`<ENV_VAR>`), a match level (`<ENV_VAR>`, the skill always sets Strict), displacements
  (`<ENV_VAR>=report` for strict, unset for ignore), a Figma cache bypass (`<ENV_VAR>=0`).
- **Where the Eyes batch URL appears in the output:** `<e.g. "DiffsFoundError … See details at: <url>">`.
- **Credentials:** `APPLITOOLS_API_KEY` and `FIGMA_ACCESS_TOKEN` come from `<.env | shell | both>`. If the
  test harness reads a different Applitools key than your shell exports, say which one each uses.

## 3. Serving and building

- **Base URL and start command:** `<http://localhost:3000/ — npm start>`
- **Rebuild step before a component run, if any:** `<npm run storybook:build>`

## 4. What the skill may edit

- **Edit scope** (paths the skill may change): `<e.g. src/styles/**, src/pages/**>`
- **Read-only** (never edited; other variants, platform code): `<paths>`
- **Design-token source** (for the round-0 token diff): `<e.g. src/styles/tokens.css>`
- **Optional local meter** (a cheap per-component delta script) and any known limitation: `<command or none>`

## 5. Blast radius

Suites and artefacts whose baselines move when a shared rule or token changes (page suites, regression
tiers, component suites, PDF output, a mobile token mirror). The skill names these in the report.

- `<suite or file>` — `<why it shares the rule>`

## 6. Report

- **Report folder:** `<docs/reports/>` (the skill writes `<ts>-figma-fidelity-run.md`, named after the run, or `…-run-<N>` when that name is taken, plus the `.html` paper and images here).
- **Run records:** `<logs/reconcile/>` (undo copies, per-round log, batch ids).

## 7. Off-limits (never read by the skill)

Files that would hand the skill the answer: generator scripts, answer keys, earlier runs' fixed copies
and reports, and any notes kept for people that are not part of the work. The skill never opens these.

- `<path>`

**Exclusions for every repo-wide search** (one pathspec list the run pastes into each `git grep`, covering
every path above plus earlier runs' records and reports): `':!<path>' ':!<path>'`. Name the ports and
other builds a repo-wide search should reach (a native app, a desktop port, other build folders).

## 8. Project-specific rules (optional)

Anything else the skill must know: a font decision already ruled on, a copy mismatch the owners ruled
correct, a variant that is expected to keep differing from Figma.

## 9. Knobs the skill uses when the profile names them (add what your project has)

- **Node-override knob** (score a proposal on a different Figma node, plus the untouched control node): `<env var and format, or none>`. Without it, the "Review page on a copy" option cannot score its review page.
- **Affected-targets command** (the "did my change drift" quick path): `<command or none>`.
- **Batch-name pattern** (how to find a run's batch by name for the status lookup) and whether the batch list shows the account id: `<pattern>`.
- **Shard or parallel flag** for several targets in one invocation: `<flag or none>`.
- **Post-fix hooks** (regenerate a mirror, run a linter) and **after-run steps** (carry-forward to other builds): `<commands or none>`.
