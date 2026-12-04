# Creating Autonomous tests with Claude Code, no repo needed

**Who this is for:** teams that want Claude to write, check and create Applitools Autonomous
tests for their site without a codebase, CI or an editor.

**How it works:** the user describes a test in plain English. Claude writes it as a small
Playwright spec in a local folder. The user can run that spec on their own machine first, then
Claude pushes it to Autonomous as a new test. The spec stays behind as a readable record they
can re-run, re-push or compare later.

```text
describe → spec written locally → (optional) run locally → push to Autonomous → run + read result
```

**Last verified:** 2026-12-04, Claude Code 2.1.269 (headless `claude -p --model sonnet`),
macOS 26.6.2, Node 24.20.0, against https://demo.applitools.com, with the skill as released in
v0.3.0 (copied into the folder). The marketplace install (Setup step 3) was verified with v0.2.1.
Writing, a local run, creating, running in Autonomous with its result, a conditional create, and
an editor edit picked up by the diff all worked. The verification machine had extra permission
rules set, so a fresh setup may ask for more approvals.

## What you need

| Item | Why |
|---|---|
| Claude Code (desktop app or terminal) | Runs the skill and its scripts. The plain claude.ai chat has no shell, so it can't reach the Autonomous API. |
| Node.js 20.6+ | The skill's scripts run on Node, and `node --env-file` (used for local runs) needs 20.6+. Verified on 24.20.0. |
| The `applitools-autonomous-sync` skill | Installed from the `applitools-field-skills` plugin marketplace, or copied into the folder (Setup step 3). |
| An Applitools API key for the Autonomous app | Creates and runs the tests. The local run sends its checkpoints to Eyes with the same key. |
| Optional: Playwright, the Eyes Playwright SDK and a browser | Only for running the spec locally before the push. |

## Setup (once)

1. Install Claude Code and sign in.
2. Make an empty working folder, for example `~/autonomous-tests`, and open Claude Code in it.
   No `package.json` or git repo is needed for writing, pushing or diffing.
3. Install the skill from the `applitools-field-skills` marketplace, for this folder only:

   ```sh
   claude plugin marketplace add applitools/applitools-field-skills --scope project
   claude plugin install applitools-autonomous-sync@applitools-field-skills --scope project
   ```

   Measured 2026-12-04 (Claude Code 2.1.269): both exit 0, write `.claude/settings.json` in the
   folder, and a new session there finds the skill and runs its scripts from the plugin cache.
   Drop `--scope project` to install for every folder. In the desktop app, the same commands are
   `/plugin marketplace add …` and `/plugin install …`. `claude plugin marketplace update
   applitools-field-skills` picks up new versions.
   Alternative: copy the skill folder to `<folder>/.claude/skills/applitools-autonomous-sync/`.
   Claude Code picks it up in that folder with no other step.
4. Put the key in a `.env` file in that folder:

   ```sh
   APPLITOOLS_API_KEY=<your key>
   ```

   Or, if your shell already exports `APPLITOOLS_API_KEY`, skip the file: the skill's scripts use
   the environment variable first and fall back to `./.env`. Never paste the key into the chat.
   Playwright does not read `.env` (see Daily use step 3).
5. Stop Claude from reading the key file. Add a `permissions` entry to `.claude/settings.json`
   in the folder (the step 3 install already created the file; keep what it wrote):

   ```json
   {
     "permissions": { "deny": ["Read(./.env)"] },
     "extraKnownMarketplaces": { "…": "kept from step 3" },
     "enabledPlugins": { "…": "kept from step 3" }
   }
   ```

   With a copied skill folder instead, the file holds only the `permissions` entry.

   Measured 2026-12-04: without it, when a local run could not find the key, Claude opened
   `.env` with its Read tool and wrote the key into a shell command. The permission check blocked
   the command, but the key was already in the session transcript. With the rule, the Read is
   refused. The rule does not stop a `node` script from reading the file, which the skill's own
   scripts need.
6. Optional, for local runs:

   ```sh
   npm init -y
   npm i -D @playwright/test @applitools/eyes-playwright
   npx playwright install chromium
   ```

   The spec imports `@applitools/eyes-playwright/fixture`, so `@playwright/test` alone is not
   enough (measured: `Cannot find module '@applitools/eyes-playwright/fixture'`).

7. Ask Claude to **"check my Autonomous setup"**. It runs the skill's setup check and shows:
   where the key was found (environment variable or `./.env`) and that the Autonomous API
   accepted it, whether the `Read(./.env)` rule from step 5 is in place, and whether local runs
   (step 6) are set up. The key itself is never printed.

## Permissions

Claude runs the skill's scripts with `node`. In the desktop app or an interactive terminal,
allow `node` commands when asked. For a headless run, these flags were enough:

```sh
claude -p "<request>" --model sonnet --permission-mode acceptEdits --allowedTools "Bash(node *)"
```

Put the request before `--allowedTools`: that flag takes several values, so a request after it is
read as another tool name and Claude exits with `Input must be provided either through stdin or as
a prompt argument` (measured 2026-12-04).

`acceptEdits` lets Claude write the spec; `Bash(node *)` lets it run the scripts. Commands with
a pipe (`node … | tee`) or `set -a; source .env` are refused under that rule; Claude retried
without them. The Eyes key cannot reach a local Playwright run this way unless the run is started
with `node --env-file=.env …` (Daily use step 3).

## Daily use

1. **Describe the test.** For example: "Create an Autonomous test for https://demo.applitools.com:
   log in with any username and password, check the dashboard shows the Financial Overview,
   and open one menu item."
2. **Read the spec Claude writes.** It saves a file in the folder, named after the test, such as
   `my-login-test.spec.js`. Each step is an `eyes.run('<sentence>')` or `eyes.check(...)` line.
   A line tagged `// port-only` is never pushed, so a check tagged that way does not reach
   Autonomous; ask Claude to remove the tag if you want it saved.
   Claude writes the steps without seeing the page, so it can name a menu item or button that
   doesn't exist (measured: an invented "Report" item). The local run in step 3, or the first
   Autonomous run, is where that shows up.
3. **Optional: run it locally.**

   ```sh
   node --env-file=.env node_modules/.bin/playwright test my-login-test.spec.js --headed
   ```

   Measured: exit 0 on both test specs. A plain `npx playwright test` fails with
   `MissingApiKeyError` because Playwright does not read `.env`. The local run uses your account's
   Eyes and NLP features and records its checkpoints in Eyes under the test's title. If anything
   fails, tell Claude what you saw.
4. **Push it.** "Push this to Autonomous as a new test in the `<app name>` application." Claude
   lists the apps, shows a plan (one row per step) and should wait. Say "apply" to create the test.
   Measured 2026-12-04: when asked "show me the plan first" it waited; on a plain "push this" it
   once planned and created in one turn. The skill now tells it to stop after the plan; if you
   want to be sure, say "show me the plan first".
   It returns the new test id and editor link and adds them as a header comment in the spec.
   - Claude may offer `--open <url>` so the test gets a proper opening page. With it, every later
     diff shows that page as `+A openpage` (only in Autonomous). That row is expected.
   - The server stores a secret step as `***`, so `Type secret …` shows as `~` changed on every
     diff unless the spec line is tagged `// autonomous: Type secret *** in the "<field>" field`.
   - Run settings (browsers, devices) are copied from the app's most recently updated test.
5. **Run it.** "Run it in Autonomous and tell me the result." Claude starts one run, waits for it
   (about 35 s for a short test on three browsers), and reports the run id, status
   (`PASSED`, `FAILED`, `UNRESOLVED`), NLP steps and checkpoints passed, any failed step with its
   error, and the results link. Measured 2026-12-04: the status it reported matched an independent
   read of the same run id. `UNRESOLVED` means the steps ran and a visual difference waits for
   review in the dashboard. To check an earlier run, give Claude its results link or run id; the
   test itself does not hold a readable id of its last run. Don't trust a run status from Claude
   that doesn't quote a run id. *(Needs skill v0.3.0 or later; on older versions, start runs
   from the dashboard.)*
6. **Later changes.** If someone edits the test in Autonomous, ask "What changed in the
   Autonomous test since my spec?" to see the differences, or "Update my spec from Autonomous"
   to pull them in. Before any edit, the diff of a freshly created test shows only the two
   expected rows from step 4 (`+A openpage`, `~ Type secret`) and a version note: a run in
   Autonomous bumps the test's version, so the spec header lags behind (the push handles that).
7. **Conditions.** Ask in plain English ("if a cookie banner is visible, dismiss it"). Claude
   writes a real `if` block in the spec, and the push saves it as an Autonomous if-step with the
   click as its branch step (measured: `subtype: "condition"`, `condition_type: "if"`, branch
   linked by `parent_step_id`).

## What a local pass doesn't prove

- Some Autonomous steps have no direct Playwright equivalent: NLP-only steps, calls to
  reusable flows, and Autonomous-side variables. The local spec may stub or skip them. A local
  pass means "the clicks and checks I could run work", not "Autonomous will pass".
- A local run's checkpoints are compared in Eyes against the local run's own baselines, not
  Autonomous's. The Autonomous run is the real verdict.
- Autonomous has no loops, and its conditions are its own if-blocks. Ask for those in plain
  English and let the skill map them.

## Security

- The key stays in the local `.env`. The skill's scripts read it from there; it never needs to
  appear in the chat. Add the `Read(./.env)` deny rule (Setup step 5) so Claude doesn't open
  the file itself.
- Error bodies from the Autonomous API can echo the key. The skill's scripts redact them. Don't
  paste raw API errors into tickets or chats.
- Autonomous's cloud runner visits the pages under test, and so does the user's own browser
  for local runs.

## Known limits

- The `--open` page and the secret step leave two expected rows in every diff of a created test,
  so "in sync" is never a clean exit 0.
- Claude once tagged a post-click `Verify` as `// port-only`, so the saved test checked less
  than the spec. Read the spec before the push and ask Claude to remove such a tag.
- The local run needs an account with Eyes NLP enabled for `eyes.run`; an account without it was
  not tried.
- Tests are deleted in the dashboard: the API has no test delete route.
