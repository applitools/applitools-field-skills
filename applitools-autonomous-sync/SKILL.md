---
name: applitools-autonomous-sync
description: Use when asked to import, port, copy, or convert an Applitools Autonomous test (custom flow, NLP steps, a URL-list test of pages, an autonomous.applitools.com editor URL or test id) into Playwright code, eyes.run() sentences, or a repo spec file — or to sync, resync, diff, or update an existing port after the Autonomous test was edited (stale spec, drift, "what changed"), or to list which Autonomous tests exist or are already ported — or to push a spec (or a test plan turned into a spec) to Autonomous as a NEW test, or to port, create or call reusable flows ("run a test from a test", call program steps) — or to find a hard-to-target element in Autonomous without clicking it, or prove which element a click or hover wording lands on (element probe, dry-click, hover probe) — or to run a saved test in Autonomous and report that run's result ("run it in Autonomous", "did it pass", a results URL or run id) — or to set up or check the setup in a folder (API key, "check my Autonomous setup").
---

# Applitools Autonomous Sync

## Overview

An Autonomous test's saved definition (steps, checkpoints, parameters, variables) can be
read over an undocumented REST route. Import from that definition, not the editor UI (a
sign-in-walled SPA). Most saved steps run verbatim in `eyes.run()`,
variables, HTTP requests and `Verify` included. Random data and browser-chrome clicks have no
`eyes.run()` equivalent and have to be translated. Check every port by running the spec.

## 0. Pick the test and the action

**Setup check.** In a new folder, when the user asks to set up or check the setup, or when a script exits 2 (no key) or reports HTTP 401/403, run this first and show its lines:

```bash
node "${CLAUDE_SKILL_DIR}/scripts/check-setup.mjs"
```

It finds the key the way every script does (the `APPLITOOLS_API_KEY` environment variable, else `./.env`), proves it with one read, and reports the `Read(./.env)` guard and whether local runs are set up. Exit 2 = no key: tell the user the two ways it prints and wait; never ask for the key in the chat, and never open `.env` yourself. A `MISSING` guard is a warning; offer to add the rule to `.claude/settings.json`.

Start every run here, including runs where you were given a URL or test id:

```bash
node "${CLAUDE_SKILL_DIR}/scripts/list-autonomous-tests.mjs" [--filter <name>]
```

It prints two tables. `P` rows are the ports in this repo: file:line, test id, header version, saved version, status (`current`, `N behind`), and the test title. `A` rows are the account's saved tests, with the `P` rows that port each one. `--json` adds full ids and editor URLs.

Show the user the `P` rows and the relevant `A` rows. Then ask one question (AskUserQuestion) with these options:

| Option | When to offer it | Then |
|---|---|---|
| Sync `Pn` (one option per port of the chosen test, with its status) | The test has ports | §4, with `--test` set to that port's title |
| Import as a new spec | Always | §1–3. Ask for the file path and the test title. A new title gets new Eyes baselines; reusing an existing port's title shares its baselines. |
| Push `Pn` to the saved test | Only when the user asked to push | §4a |
| Create a new saved test from a spec | The user wrote or has a spec (or a test plan) and asks to push it to Autonomous as a new test | §4b |
| Export the application | Always | §7 |
| Run `An` in Autonomous | The user asks to run a saved test in Autonomous, or for a run's result | §4c |

If the user gave no URL or id, ask which `A` row first. A question holds only four options and the account can hold dozens of tests, so say in the question that they can paste an editor URL, a test id or any `A` number. Act only on the answer. A URL that matches an existing port does not count as an answer: one test can have several ports (different files, frameworks, versions), and a pinned older version can be deliberate.

## 1. Fetch the definition

```bash
node "${CLAUDE_SKILL_DIR}/scripts/fetch-autonomous-test.mjs" "<editor URL or test id>" --out <scratch>/def.json
```

It prints a numbered step table (test version, default match level, parameters and their
default values, variables, one line per step). Steps are tagged `[RANDOM DATA -> …]` and
`[recorded-click]`, and `--out` saves the full JSON. It needs `APPLITOOLS_API_KEY` in the environment or `./.env`.
The route takes the key only as `?apiKey=`, and error bodies echo the URL, so the script
redacts every response. If you curl the route yourself, redact before printing anything.
Reads are free. Writes go only through `diff-autonomous-test.mjs --push` (§4a), which is version-locked and dry-run by default. Never POST/PUT/curl a write by hand.

## 2. Map each step

| Definition | Playwright port |
|---|---|
| `{param}` in `page` or an instruction | One test per value: the repo's dataset (e.g. a `versions.csv`) if it has one, else `defaultRunSettings.parameter_values`. A parameter with no default value is listed only in `signature.parameters`; ask the user for its values. Put the value in the test title, and interpolate it as `${param}` (the diff reads that as `{param}`). |
| `openpage` on a site outside the repo (a live or third-party URL) | Tell the user before writing anything, and ask where the spec should live. Check whether the saved steps submit anything (a form, an order). A port that stops before submit is safe to run against a live site. |
| A step whose target is no longer on the page (the run says `Element not found`, and the live markup has no such element) | Keep the step as an own-line `// autonomous: <saved step>` marker with a comment saying what is missing, and report it as a bug in the saved test. |
| `nlp` action | `eyes.run('<instruction verbatim>')` for the NLP flavor. For a locator flavor, use `getByRole`/`getByLabel`, but only after confirming in the markup that the element has that name in every version under test (`<label for>`, `aria-label`). Otherwise use a test id. ALL-CAPS labels are usually CSS `text-transform`, so the accessible name is sentence case. |
| `{variable}` in an instruction | Run it verbatim. `eyes.run()` keeps the variables a test's earlier steps set (`save`, `set`, an HTTP step's `{response}`) across calls, including `{a.b}`, `{a[0]}` and `{x/regex/}`. Measured 2026-10-28 on eyes-playwright 1.50.0. A variable no earlier step set fails, so every variable needs a setter above it (a saved step or a `// port-only` `set` step). |
| `randomDataArgs` step ("Generate random test data … store it as the variables …") | `eyes.run()` throws `generateRandomValue callback not provided`. Keep it as an own-line `// autonomous:` marker, then one `await eyes.run('set <field> = <value>'); // port-only` per `randomDataArgs.fields`, with literal values from a fixed JS object the `expect`s read too. Runs stay reproducible and the steps that use the variables stay verbatim. |
| HTTP step (`send http post request to <url> with json body {…}`) | `const xRun = await eyes.run('<verbatim>')`. The SDK sends it (not the page, so `page.on('request')` never sees it) and sets `{response}` for later steps. Assert in JS on the return value: `xRun[0].meta.response.status` is a plain number (`200`), next to `statustext`. Only `body` and each header are wrapped as `{ value, secret }`, so the parsed JSON is `xRun[0].meta.response.body.value`. |
| `save … as <name>` / `set <name> = …` / `Verify that …` | Verbatim. `save`/`set` return the value at `run[0].meta.variables[0].current.value` (`set` with a named-group regex returns an object of the groups), so assert or reuse it in JS from there. `Verify` throws `Assertion failed` on a mismatch. A saved text keeps its CSS `text-transform` (`SIGN IN`), so comparisons are case-sensitive against the rendered text. |
| Browser-chrome step: "click the Reload button", back, new tab | This means Autonomous's own browser. Use `page.reload()` / `page.goBack()`. |
| `checkpoint` | `eyes.check('<name verbatim>', { fully: capture_type === 'FullPage', matchLevel: step.match_level ?? data.match_level })`. The name must stay identical so the baseline pairs up. A saved region checkpoint (`capture_type: "FullSelector"`, `region_options: {selector, selector_type: "CSS"}`) is `eyes.check('<name>', { region: '<css>', matchLevel })`, a literal CSS string; the diff reads it and a push writes it. |
| Flow call (`subtype: "call program"`, instruction `run "<name>"`, `props.testsuite_def_id`) | A call to that flow's function, tagged `// flow: <name>`. Import the called test as a function too. See §6. |
| `execute javascript` step whose second line is `// <label>` (a labelled JS step) | `await eyes.run(js('<label>', \`<code>\`))` with the code's line breaks kept (see "JavaScript steps" in §3), but only when that call reproduces the saved text exactly; js() trims the label, removes indentation shared by the whole code and blank lines around it, and writes `execute javascript⏎// ` with single spaces. Otherwise port the saved text as a plain `eyes.run(\`<saved text>\`)` string (the diff hints `saved JS step is not in js() form`). In either template, write `\` as `\\`, `` ` `` as `` \` `` and `${` as `\${`; otherwise a regex such as `\d` reads as `d`. A `~` changed row on a ported JS step is a forgotten escape or a js() call that cannot reproduce the saved text; either shows before any push. |
| `recorded-click` (`written_by_click_to_NLP`) | The wording is often vague ("click the first text"). Find what it actually targets on the page. |

Port only the steps that are saved. If the test ends before a submit, so does the port.
Comment each step with its original number and instruction. Start the port with this header,
directly above the test (or at the top of the file). §0's listing finds ports by these exact first two lines:

```js
// Imported from Applitools Autonomous test "<name>" (<type>, definition version <version>):
//   id <test id>
//   <editor URL, the fetch table's editor: line>
```

In the `eyes.run` test, tag every line that is not the saved step verbatim, so the diff in §4 reads it correctly:

| Line | Trailing comment |
|---|---|
| Stands for a saved step but is worded differently (reworded, interpolated, `page.reload()`) | `// autonomous: <saved instruction verbatim>` |
| Saved step with no code (random-data step) | the same comment on a line of its own |
| Added by the port, not saved (a `Clear …` step, an `eyes.run('Verify …')`) | `// port-only` (trailing, or alone on the line above) |

A spec has no `expect(...)` lines (§3): a check is an `eyes.run('Verify …')` step, tagged like any other step.

## 3. Route and run

Read `playwright.config.js` for its project `grep` rules, then tag each title to match them (e.g.
`(eyes.run)` → the `nlp` project, `@visual` → Eyes locators). A spec outside `testDir`
reports "No tests found". Put it in `testDir`, or run it through a scratch config.

**Before writing the Verify steps, read the live markup.** A short Playwright script that lists each form field's `id`, `name`, label and placeholder, plus the page headings, shows which labels and texts a `Verify` can name. It also shows which saved steps name a label or element the page no longer has. Still write those steps verbatim and reword one only after its run fails. The NLP needs the label's exact characters: a saved backtick (``you`re``) does not match the page's typographic apostrophe (`you’re`), so copy a reworded label from the DOM. Measured 2026-10-22 on a live form saved two months earlier: 4 of 10 steps had gone stale (a removed heading, a renamed label, a removed field, an apostrophe).

**A spec has three kinds of line: `eyes.run(...)` (any Autonomous sentence: `Go to "<url>"`, `Click …`, `Type …`, `set …`, `execute javascript …`, `Verify that …`, `run "<flow>"`), `eyes.check(...)` (a checkpoint, `Visually check this screen`) and `if`/`else` blocks around them. There is no `eyes.find`; elements are named inside the sentences (Autonomous docs, user-actions, assertions, conditional-steps, variables, javascript-calls). Nothing else is saved, so check with a `Verify` step, not a Playwright `expect`.** Every step that sets state (Type, Select, Check, choosing a radio, a click that should navigate) is followed by an `eyes.run('Verify …')` step (see the table below), or by a region checkpoint where the NLP cannot make the check. Do not write `expect(...)` in a spec that is going to Autonomous: it never reaches the saved test, so it validates nothing there. NLP actions can pass without doing what they say. `Select "X" in the Y radio in the Z radio group` leaves every radio unchecked. `Type "X" in the Y field` appends to a field that already has text (fix: add a `Clear the Y field` step first). A checkpoint will not catch it if the baseline was recorded with the same bug. When a `Verify` fails, reword the step (e.g. `Click on the Y radio`) and comment why. Report the original wording as a bug in the saved test.

**JavaScript steps: `js()`.** Write an `execute javascript` step as `await eyes.run(js('<label>', \`<code>\`))`. It sends `execute javascript⏎// <label>⏎<code>`, the form whose label the Autonomous editor shows (measured 2026-11-24, 10/10 runs). The helper ships as `scripts/autonomous-js.mjs`: the first time a spec needs a JS step, copy it next to the specs and import it relatively (`import { js } from './autonomous-js.mjs';`). Never edit the copy; the diff warns when it differs from the skill's (`! … differs … copy it again: cp …`). A CommonJS spec importing the `.mjs` helper is not verified. Rules: the label is one non-empty line (trimmed; `js()` throws otherwise); the code keeps its line breaks and inner spacing, and only its leading and trailing blank lines and the indentation shared by every line are removed, so indent the template with the surrounding code:

```js
import { js } from './autonomous-js.mjs';
await eyes.run(js('age of the driver is 16-19', `
  (function () {
    var p = {date-of-birth}.split("/");
    return 2026 - Number(p[2]);
  })()
`));
```

Both arguments must be plain string literals (a variable or a call is reported, and `--push` refuses). A template `${x}` must name a saved parameter, as in any step; an Autonomous `{var}` and JS braces are fine. Unlabelled code that starts with `"` is rejected by the server, and the other label forms (`/* label */`) stay plain `eyes.run` strings.

**Checks are `Verify` steps, never `expect`.** A saved test holds only `openpage`, `nlp` and `checkpoint` steps, so a spec whose checks are `expect`s is a test with clicks and no validation in Autonomous (measured 2026-10-30: a URL-list test passed its 14 URL and heading expects in Playwright, but the saved test only clicked). Write the `eyes.run('Verify …')` step instead; it throws `Assertion failed` in Playwright too, so one line serves both flavors. Try a wording against a deliberately wrong value first: a `Verify` that cannot fail proves nothing.

| Check | Wording that works (measured 2026-10-29/30) | Does not work |
|---|---|---|
| Text on the page, a selected dropdown value | `Verify that the text "<text>" is visible` (fails when the list is closed or nothing is selected) | `Yes`/`No` that are always on the page |
| Heading | `Verify that the "<Heading>" heading is visible` | a heading that is white on white: the NLP sees what a person sees, so this is a real site defect |
| URL | `Verify that the page URL contains "<part>"` | `the URL contains`, `the current URL`, `the browser URL` |
| URL, other conditions | `Verify that the page URL equals "<full>"`, `... starts with "<x>"`, `... ends with "<x>"`, `... does not contain "<x>"`; also `verify {page.url} contains "<x>"` (measured 2026-10-30; each passes when true and fails when false) | |
| Page title | `verify {page.title} equals "<title>"` or `contains "<x>"` | |
| A dropdown's chosen value (no unique text) | `Verify that the element under "<question label>" is "<value>"` (`equals` works too) | `Verify that the text "Yes" is visible` (always on the page) |
| Text of a heading or element | `Verify that "<text>" is "<text>"`, `Verify that "<text>" contains "<x>"` (from the Assertions doc; it matches any element with that text, so it is weak on a heading) | `Verify that the "<X>" heading equals/contains/starts with "<Y>"`: throws `Assertion failed` even when true; and `... heading does not equal/contain ...` passes even when false |
| A link's href | `Verify that the link "<full url>" is visible` | `the href of the X icon`, `X link href is` |
| A text field's value | `Verify that the "<label>" field is "<value>"` (also `contains`, `starts with`; add `case insensitive` to ignore case). Measured 2026-10-30: passes for 7 fields on a demo site. | |
| A checkbox | `Verify that the "<label>" checkbox is checked` | |
| A file arrived | none (`Verify that a file was downloaded` does not parse) | |

**The sentence catalogue.** Every `eyes.run` takes one of these; element names go inside the sentence, there is no separate find step and no `eyes.find`. Sources: the Autonomous docs under `/docs/autonomous/authoring-a-test/custom-flow-test/` (`user-actions` re-read 2026-12-01; `assertions`, `conditional-steps`, `variables`, `javascript-calls`, `manage-files` read 2026-10-30). The docs say their list is not complete. Each form is marked: **M** = measured by this skill (saved or run, date given), **U** = used in a customer's saved test that ran, **D** = docs only, never run here. Run a **D** form once before relying on it, and keep the first wording that passes.

| Kind | Forms |
|---|---|
| Navigate | `Go to "<url>"` **M** (also `Navigate to`, `Browse to` **D**; a test's first `Go to` becomes its `openpage`). `Refresh the page`, `Reload the page`, `Soft refresh the page`, `Hard refresh the page` (clears the cache, like Ctrl+F5) **D**. `go back`, `go back 2 pages`, `go forward` **D**. `switch to the browser tab titled "<t>"`, `change to the second browser tab`, `close the current browser tab` (only with two or more tabs) **D** |
| Scroll | `Scroll to the bottom of the page` **M** (2026-10-30). `Scroll to the top of page`, `Scroll left`, `Scroll down 30 pixels`, `Scroll down 2 times`, `Scroll to the "OK" button` **D** |
| Click | `Click "<x>"`, `Click the "<x>" button` **M**. `Right click on the "<x>" text` **M** (2026-11-09: lands on the text's own element; `Right click on "<x>"` landed on its table cell and opened no menu). `Click the "<v>" radio in the "<g>" radio group` **M** (2026-10-28). `click the "<x>" button below of the "<y>" text` **M** (2026-12-01: "below of" means anywhere lower on the page and the first match in DOM order wins, so it can pick an earlier card's button; check it with a `Verify`). `click the element with xpath selector '<xpath>'` **M** (2026-12-01; an absolute xpath anchored on an `@id` hit the intended element). `click the caret-down icon to the left of the "<x>" text` **U** (a toggle: it collapses an open tree node). `Click on the cell in the column to the right of the "<x>" dropdown and in the 20th row of the "<t>" table` **U**. Docs only: `Click the first button`, `Click the "Shopping Cart" icon`, `Click the button below "Are you sure?"`, `Click the second radio in the "<g>" radio group`, `Click "<id>"` (a CSS/XPath id as the name), `Click the "OK button" with the XPath selector "<xpath>"` |
| Type, select | `Type "<v>" in the "<f>" field` **M** (also `Enter` **D**; appends to existing text, see `Clear`). `Type secret "<v>" in "<f>" field` **M** (stored encrypted, comes back masked; a password field is masked without `secret`, and so is `user:pass@` in a URL **D**). `Clear the "<f>" field` **M**. `Select "<v>" in the "<f>" field` **M** (not for radios: it leaves every radio unchecked). `Choose "<v>" in the "<f>" field`, `Choose "<v>" from the "<f>" dropdown menu`, `select "<v>" from dropdown below "<label>"`, `Select the third option in the "<f>" field`, `Select the second option from the "<f>" dropdown` **D** |
| Check, hover, keys | `Check "<x>"`, `Check the second box`, `Uncheck "<x>"`, `Uncheck the checkbox to the right of "<x>"` **D**. `Hover over "<x>"`, `Hover over the first link` **D**. `Press ENTER`, `Press ESCAPE`, `Press backspace`, `Press delete`, `Hit TAB`, `Press the left key` **D** |
| Tables | `Click the button at the 2nd row of the "<col>" column in the "<t>" table`, `Type "<v>" in the "<col>" column of the "<row>" row in the "<t>" table`, `Verify the "<col>" column of the row "<row>" of the table equals <v>` **D** |
| Popups, alerts | `Click "OK" in the popup`, `Click the first link in the dialog` **D**. `Dismiss the alert if it is visible` **M** (saves, 2026-10-22; `… if one is visible` is rejected). `Accept the alert`, `Accept the alert if it is visible` (= OK), `Close the alert`, `Close the alert if it is visible` (= Cancel) **D** |
| Wait | `Wait up to <n> seconds for "<x>" to appear` **M**. `Optionally wait up to <n> seconds for "<x>" to appear` **M** (2026-10-30: passes when the element never shows). `Wait 3 seconds`, `Pause 5s`, `Delay half a minute`, `Wait 30 seconds for "<x>" element to appear`, `Wait for elements up to 1 minute`, `Wait up to 10 seconds for "<x>" to disappear`, `Set implicit wait time to 20 seconds` (default 10 s; later steps fail `element not found` after it) **D** |
| Optional, pre-steps | `Optionally <step>` **D** for actions (`Optionally click "Accept Cookies"`): a failure moves on without failing the test; it cannot be combined with a condition. `before each step execute javascript⏎<code>` **M** (2026-12-01): saves as a plain `nlp` step and re-runs before every later step, so it overwrites `{js-result}` each time; make its code return the previous result. Docs only: `Before each step: wait 2 seconds and click "Accept"`, `Activate a prestep - …` (a failing pre-step does not fail the test), cancelled by `cancel the prestep`, `Do nothing before all subsequent steps`, `Don't do anything before the next test steps` |
| Files | `upload file "<name>"` **D**, also `attach`, `select`, `choose`, `add`, `import`, `pick file "<name>"` (optionally `in the file chooser|picker`, `from the file input`). One file per step, from the account's File Management page; the input's `accept=` types still apply. There is no download or read-file step |
| PDF | A PDF opened as the start URL or by a `Go to`/link mid-flow: `Go to the second PDF page`, `Go to the 3rd PDF page`, `Go to the last PDF page`, `Jump to the 5th page`, `Switch to the second document page`, `Verify that the first page contains "<x>"`, `Verify that "<x>" appears on the second page`, then `Visually check this screen` (captures the current page) **D**. Scanned PDFs are not supported |
| Verify | `Verify that …` (also `Assert that`, `Validate that`, `Make sure that`, bare `Verify`): see the measured table above. Docs also list `> < is greater than`, `is capitalized|uppercase|lowercase`, table cells, PDF pages, `verify {page.url|title|status|width|height|cookies} …` |
| Variables | `set email = "<v>"` **M**, `first = "John"`, `user = text to right of "User name"`, `FullName = "{first} {last}"`, list `["a","b"]`, dictionary `{"k":"v"}`; read with `{Names[0]}`, `{Name.First}`, `{Var/regex/}` (§2). Reserved: `{page}`, `{js-result}`, `{response}` |
| JavaScript | `execute javascript <code>` **M** and `evaluate js: <code>` **D**; the result is `{js-result}`. In a spec, write a labelled step with `js()` ("JavaScript steps" above). The code is evaluated as an expression: `return` throws `Illegal return statement`, so wrap statements in `(function () { … return x; })()`. A `{variable}` in the code is inserted as a JSON string with its quotes, so write it bare (`"user" + {sfx}`, not `"user{sfx}"`); JS braces are left alone. Keep backslash pairs, backticks and `{name}` text that is not a variable out of step code (2026-12-01: a `\\` pair broke a library step in Autonomous). Code squeezed onto one line saved but failed at run time in 5 variants (2026-12-01); keep its line breaks. It runs in the top page; reach a same-origin iframe through `window.frames`. Then `Verify that {js-result} contains "<x>"` (measured 2026-11-09 on a customer web app, locally and in Autonomous: one step paged a 6-page table with the app's own synchronous refresh and read checkbox images no checkbox `Verify` can read) |
| Flow | `run "<flow>"` **M**; `call the custom flow test "<flow>"`, `execute all the steps of the "<flow>" custom-flow test` **D** (the diff reads a call step's flow name from `run "<name>"` only). See §6 |
| Checkpoint | `eyes.check(...)`, the saved `Visually check this screen` |

**Naming the element.** The docs list five ways, and a name of more than one word goes in quotes: its text label (`the "Get Started" button`) **M**; its position in a list (`the third item in the Language list`, `the first button`, `the second option`) **D**; a CSS or XPath id **D**, or `the element with xpath selector '<xpath>'` **M**; its position relative to another element (`the checkbox to the right of "I agree"` **D**, `to the left of` **U**, `below of` **M**, `below` **D**); its place on the page (`the button at the top of the page`) **D**. Container scopes: `in the "<row>" row`, `in the "<g>" radio group` **M**, `in the popup`, `in the dialog`, `of the "<t>" table` **D**. Nouns seen in the forms above: button, link, text, field, heading, checkbox, radio, radio group, icon, element, cell, row, column, table **M/U**; box, dropdown, dropdown menu, option, item, list, tab, popup, dialog, PDF/document page **D**. Modifiers: `Optionally`, `secret`, `if it is visible`, `up to <n> seconds`, `case insensitive` (on a `Verify`), ordinals (`first`, `2nd`, `last`), counts (`2 times`, `2 pages`).

**The editor rewrites steps; the API does not.** The editor auto-corrects spelling (`Clack OK` → `Click OK`), splits a step with two actions (`Enter 'John' in 'User name' and click OK` → two steps) and standardises wording, with a badge counting the corrections (docs). A push saves the text as sent: every push and create this skill measured read back verbatim on the next diff. The server still parses each instruction and refuses the whole PATCH on one it cannot parse. So write one action per `eyes.run`, in a wording from this catalogue.

**Conditionals.** Keywords `if`, `given that`, `providing that`, `only if`, `if and only if`, `unless`; any wording an assertion accepts is a condition, joined with `and`/`or`/`not` (`if {userType} equals "guest"`). A block has one `if`, any number of `else if`, and one optional last `else`. A condition cannot sit on the first navigation step, a false condition skips its block without failing, and an empty block or a condition with no text blocks saving. This skill reads and pushes `if` and `else` only (§4a); `else if` is not read, so nest an `if` in the `else`.

**Measured on the 2026-10-30 trial (a demo insurance site, local, eyes-playwright 1.50.0).** A login flow plus a 28-step quote test with only `eyes.run`/`eyes.check` lines passed after one rewording:
- `Verify that the element under "VEHICLE YEAR" is "2024"` failed (`Assertion failed`) on a `<select>` whose label is an ALL-CAPS `<label>`; `Verify that the text "2024" is visible` passed. Prefer the text form for a closed dropdown.
- A `// port-only` tag keeps a line out of the push, so never tag a `Verify` you want saved; leave it untagged.
- A create refuses a template literal in a step (`${D.first}`): write the literal text, not a data object.
- The create finds the test by a title that matches `/eyes\.run/`; add `(eyes.run)` to the title or pass `--test REGEX`.
- A test that calls a flow cannot be planned until the flow exists in the app (`refusing to push: no test named …`); create the flow first.

**Text in more than one place.** An NLP step finds its element by text, and the page can hold that text twice: a tree node and a "Recent pages" entry, a dialog label and the table column behind the dialog, a user created by an earlier run. The step then acts on one of them, and playback breaks later, far from the cause; a `Wait`/`Verify` on that text can pass on the other copy. Wrap the spec's `test` with `scripts/ambiguous-targets.mjs`:

```js
import { test as base } from '@applitools/eyes-playwright/fixture';
import { withTargetCheck } from '<skill>/scripts/ambiguous-targets.mjs';
const test = withTargetCheck(base); // port-only
```

Before each `eyes.run` step it counts the visible elements, in every frame, whose text (or `aria-label`, `placeholder`, `title`, `alt`) equals each text the step targets (`{variables}` resolved; a value being typed or expected is not a target; steps that name no element are not counted: navigation, tabs, keys, refresh, waits with no quoted text, flow calls, file steps, alerts, and pre-step set-up and cancel, whose targets are looked up later; a step scoped `in the "<X>" row` checks only X; `"X" button|link|heading|tab` counts only those; two cells of one table row count once). Two or more prints `[ambiguous-target]` with each copy's tag, container and position, and for an action step `[acted-on]`: the element the click, right-click or focus actually landed on. It also prefixes an NLP error with the step number and text. `AMBIGUOUS_TARGETS=trace` logs `[acted-on]` for every action step, `=fail` stops before an ambiguous action, `=off` disables it. Nothing reaches the saved test. Measured 2026-11-09 on a customer web app: `Click "Users & Groups"` matched the tree node and a Recent Pages row; `Right click on "Standard Users"` landed on the name cell's `<td>` and opened no menu, while `Right click on the "Standard Users" text` landed on the name `<span>` and opened it. When `[acted-on]` names the wrong element, scope the wording (`the "X" text`, `in the "<Y>" row`) and re-run.

**When the NLP cannot make a check, add a region placeholder** if a picture can: `eyes.check('<name>', { region: '<css>', matchLevel: 'Strict' })`, one element and not the page. Examples: the download control for a download, an opened filter group for "no duplicate options", the form for selections that have no unique text. Say in a comment what the placeholder stands in for and that the real check is Playwright-only. Check state that depends on order: after `scroll to the bottom of the page` a `Verify … link` that passed above it failed, so run the checks before the scroll.

Run every flavor for every parameter value. A green Playwright run says nothing about
checkpoint status, so confirm that in Eyes (REST or the dashboard).

A new port's runs that fail before the first checkpoint still close an Eyes session with no steps, and that empty session becomes the baseline. The first green run then comes back Unresolved instead of New. Over REST, the session shows an expected step of `null`, and `batchIdOfSessionSavingTheBaseline` names the failed run's batch. Tell the user to accept it in Eyes; it is not an app regression. Measured 2026-10-22.

## 4. Sync an existing port (pull: Autonomous → spec)

The pull is the default and writes only the spec. Pushing spec changes back is §4a and only happens when the user asks for it.

1. **Diff.** `node "${CLAUDE_SKILL_DIR}/scripts/diff-autonomous-test.mjs" "<editor URL | test id | def.json>" <spec.js>`
   compares the `eyes.run` test (`--test REGEX` to pick another) with the saved steps as
   they are now: `=` same, `~` changed, `+A` only in Autonomous, `-S` only in spec, plus a
   header-version check (the header above the test, or the file's one import header naming
   this test id, e.g. a test inside a parameter loop). Exit 0 means in sync. A reorder shows
   as crossed `~` pairs. The diff does not compare parameter defaults: when the version moved,
   compare the fetch table's parameters with the spec header's and update the header too.
   An `execute javascript` / `evaluate js` step compares with its line breaks and inner spacing
   (only its ends trimmed), so a trailing space or a joined line shows as `~`; every other step
   compares with whitespace folded, and so does a JS step stood for by an `// autonomous:` marker
   (one comment line cannot hold line breaks). A multi-line step prints on one row, line breaks as `⏎`.
2. **Show the table before editing,** and pull the rows the user picks. "Sync it" means all
   rows. Apply each row to every flavor, and update the header `version`.
3. **The saved test's intent beats its wording.** Pull every step, but when a pulled step's
   following `Verify` fails, fix the port (a tagged rewrite, or a `// port-only` step such as `Clear the
   "Y" field` before a Type that appends). Assert the state the step names. Never assert the
   broken result to stay faithful, e.g. `toHaveValue('X')`, not the appended `'oldX'`.
   Report the saved step as a bug for the editor.
4. **Checkpoint changes come back Unresolved.** The Eyes baseline belongs to the test title,
   and checkpoints pair with it by position, not by name. So a renamed, added, or removed
   checkpoint gets compared with whatever old step is in that slot. Expect Unresolved on its
   first run, and read it as a changed test, not an app regression. Tell the user; don't accept
   on their behalf.
5. **Done** = the diff exits 0, every flavor passes for every parameter value, and every state-setting step is followed by a `Verify` step or region checkpoint (or a comment saying the NLP cannot make that check), and the spec has no `expect`. If the repo
   documents that a flavor breaks on a value (e.g. locators on markup without labels), report
   that failure as expected and name the step where it fails. An Eyes result with zero steps
   shows "Passed", so a test that fails before its checkpoint has not passed.

## 4a. Push (spec → Autonomous)

Only when the user asks to push or publish spec changes to the saved test. Same script, one more flag:

**Plan, then stop.** Run without `--apply`, show the plan, and end the turn. Run `--apply` only after the user says to apply in a later message. "Push it" or "create it" is not that answer, here or in §4b: measured 2026-12-04, Claude planned and applied in one turn on "push this".

```bash
node "${CLAUDE_SKILL_DIR}/scripts/diff-autonomous-test.mjs" "<editor URL | test id>" <spec.js> --push            # plan only
node "${CLAUDE_SKILL_DIR}/scripts/diff-autonomous-test.mjs" "<editor URL | test id>" <spec.js> --push --apply    # write
```

| Row | Pushed as |
|---|---|
| `~` changed | The spec's text becomes the step's instruction (or page, or checkpoint name/match level). |
| `-S` only in spec | A new `nlp` / `checkpoint` step inserted after the step above it. A new `openpage` is skipped (it needs parameters); add it in the editor. |
| `+A` only in Autonomous | Kept. `--delete` removes them, call-program (flow) steps included; a step inside a saved conditional is never deleted. |
| A line tagged `// autonomous:` or `// port-only` | Never pushed. Tags mark deliberate differences. |

**Check the spec for constructs Autonomous cannot hold first.** A saved test is a list of `openpage`, `nlp` and `checkpoint` steps with no loop, `switch`, `try` or callback. Conditionals are the exception: they are `nlp` steps with structure. In the 2026-10-22 definition, `if the "Save" button is visible` has `subtype: "condition"` and `condition_type: "if"`; `else` has `condition_type: "else"` and `props.root_if_step_id`; each branch step (`click it`, `click "Discard"`) has `props.parent_step_id`. In the spec a conditional is a **real `if` block** (never a one-sentence `eyes.run('if X, click Y')`, which hides the branch and is rejected by the server as `invalidInstructions`). Playwright evaluates the condition, and the `{` line carries the saved if-step's wording in a `// condition:` tag, the way `// flow:` marks a call step:

```js
if (await page.locator('text="Out of Stock" >> visible=true').count()) { // condition: if the "Out of Stock" text is visible
  await eyes.run('click the "Ship to Home" button');   // branch step
} else {                                                // else-step, instruction "else"
  await eyes.run('click "Discard"');                    // branch step of the else
}
```

The diff reads the tag as the if-step, each step inside the braces as a branch step, and `} else {` as the else-step, so a conditional pulls and pushes like any other step. A push writes `subtype: "condition"`, `condition_type`, the branch's `props.parent_step_id` and the else's `props.root_if_step_id` (the plan labels them `(if-step)`, `(branch of step N)`). Measured 2026-10-23 on a smoke test: a pushed if-step and branch matched an editor-made pair field for field. The else push follows the saved shape but has not been pushed live yet. For an element that can render late, put the wait in an `eyes.run` step before the `if`, not in the condition: `await eyes.run('Optionally wait up to 8 seconds for "<x>" to appear')` (pushed and run 2026-10-30 on a setup flow; the step passes when the element never shows, a plain `Wait up to … for` fails the test then), and let the condition be `if (await loc.isVisible())`. A Playwright `waitFor` inside the `if` expression never reaches the saved test, so Autonomous would not wait at all. `else if` is not read; nest an if block in the else instead. An `if` with no `// condition:` tag is still flagged as a construct Autonomous cannot hold.

The diff scans the test body. It prints a `!` block listing each line and the reason when an `eyes.run`, `eyes.check` or `page.goto`:

- sits inside an `if`/`else`, a loop, a `switch`, `try`, a callback or function, or a comma expression
- sits behind `?:` `&&` `||` `??`, or inside another call's arguments (`Promise.all`)
- takes step text that is not one plain string literal (`'click ' + label`)
- interpolates a `${…}` that is not a saved parameter (`${version}` is fine, it is `{version}`)

That counts as drift (exit 1), and `--push` refuses to write anything, even with `--force`. Calls wrapped over several lines (Prettier) read the same as one-line calls. An awaited `test.step(…, async () => {…})` runs in order and is allowed. When the `!` block appears:

1. Tell the user which lines, and why Autonomous cannot hold them. Don't push the flat part and hide the rest.
2. Offer the fix: flatten the spec (one literal step per saved step), or tag a line `// port-only` if it is test scaffolding that should never become a step (a `port-only` line is exempt).
3. Re-run the diff, and push only when the `!` block is gone.

**A push protects saved conditionals.** It edits clones of the saved steps, so a reworded step keeps its condition fields and links. It never deletes a step inside a conditional (not even with `--delete`), and it refuses the whole push if a new step would land between an `if` and its last branch step. Add such a step in the editor.

**Porting a saved conditional into the spec:** write the if block above. (Older ports put the whole conditional in one `eyes.run` sentence, e.g. `If the "Save" button is visible, click it; otherwise click "Discard"`, with markers; convert them to a block when you next touch them.) Measured 2026-10-22: the one-sentence form branches (Save only → clicks Save, Discard only → clicks Discard, both → Save). The saved steps run one by one do not branch: each `eyes.run` is independent, `else` is a no-op, and `click "Discard"` runs anyway and throws `Element not found`. When neither branch's element exists, the sentence also throws `Element not found`; report that as a gap in the saved test, not a port bug. In that older form, tag the line `// autonomous: if the "Save" button is visible` and each remaining saved step with an own-line `// autonomous: <step>` marker. A conditional step usually can't be asserted (the branch taken depends on the page), so say so in the report.

**Known limits of the scan.** It is a hand-written scanner, not a JS parser, so read the plan before `--apply`.

- It reads only the test body. A helper function defined elsewhere that calls `eyes.run` is not seen; inline those steps before pushing.
- A step call inside a template literal's `${…}` is not seen.
- A checkpoint whose options are a variable or a spread (`eyes.check(name, FULL)`) is compared by name only, and a push keeps the saved match level and capture type.

If Autonomous gains a new kind of step (a loop, say), a fetched definition will show a step `type` other than `openpage`/`nlp`/`checkpoint`. The diff lists those as `UNKNOWN` and keeps them untouched on a push, `--delete` included. Ask what the type does, then extend the guard in `diff-autonomous-test.mjs` and this section before allowing that construct. Don't assume support.

A push also stops when a step calls a probe library function that nothing before it loads (§8).

Always show the plan, and `--apply` only after the user says so. It writes with `PATCH /api/testsuite-defs/<id>` and a body of `{metadata, resource}`, and the server rejects the write when `metadata.version` is not current (`has a non matching version`). When the spec header's `version` is older than the saved one (someone saved in the editor, or a run bumped it), the push **rebases** instead of refusing. Every version the script fetches is kept as a snapshot in `~/.cache/applitools-autonomous-sync/<test-id>.v<N>.json` (or `$AUTONOMOUS_SYNC_CACHE`); the API serves only the latest version (`?version=` is ignored, no history route, checked 2026-10-23), so the snapshot of the header's version is the merge base. The push goes ahead when no step it updates or deletes was edited in Autonomous since that version and no step it inserts was deleted there since; otherwise it refuses and lists the steps (pull them, or `--force` with the user's say). With no snapshot it allows inserts only. A save that lands between the fetch and the PATCH (`non matching version`) is re-fetched and rebased, twice at most. Steps it doesn't touch, and non-step fields such as the init JavaScript (`data.bcs_hook = {value, enabled}`, the editor's advanced settings), are sent back as fetched. On success it rewrites the header `version`. A plain diff whose only difference is the version updates the header itself. Measured 2026-10-19 on a scratch test: PATCH with the full fetched `{metadata, resource}` works and bumps the version; PUT is create-only ("already exists"); there is no DELETE route, so a scratch test has to be deleted in the editor. The server parses every instruction and rejects the whole PATCH on a bad one, writing nothing. Older replies said only `can not parse instruction`; on 2026-10-23 it answered `{"message":"invalid test","invalidInstructions":[<the step>]}`, naming it. Measured 2026-10-22: a rewording that sounds natural can still fail (`Dismiss the alert if it is visible` saves, `Dismiss the alert if one is visible` does not), so push one reworded step at a time when a push is rejected, and reword it again in the editor's phrasing. Same day, on a scratch test with an if/else: an edit elsewhere in the test and a step appended after the `else` branch both pushed, and every step of the conditional kept its id, `condition_type` and links. An insert inside the branch was refused, and so was a `--delete` of the `else`, with nothing written. A saved secret (a masked password) comes back re-encrypted on every save, with the same shape and length. It also renames every checkpoint to `<test name> - Step <n>` on every save. A checkpoint row that differs by name only is therefore never a real edit, so any diff run (plain or `--push`) retags that spec line `// autonomous: <saved name>` itself, counts it as in sync and never pushes the name. A saved checkpoint still carrying such a server name pairs by position with the spec checkpoint in the same slot, even when no word of the two names matches. The step number in such a name is only where the checkpoint sat at the last save: a step inserted in the editor renumbers every later one, so a tag can go stale and even equal another checkpoint's new name. A server-named tag therefore pairs by its place among the other steps, never by that number (an exact name only breaks a tie), and is retagged. A push tags each checkpoint it inserts with the name the save gave it, right after the PATCH, so the next push does not insert it again (before this, an untagged `Probe: x` against `<test> - Step 11` read as one step only in the spec and one only in Autonomous, and each push added another copy, seen twice on 2026-12-01). A test that already holds such duplicates: delete the extra copies in the editor, or pull the spec to match and push with `--delete`. Pushing never touches Eyes baselines.

## 4b. Create a new saved test (spec → new Autonomous test)

Use this when the test doesn't exist in Autonomous yet, for example a spec written from a test plan. Same script, run against the application instead of a test:

```bash
node "${CLAUDE_SKILL_DIR}/scripts/diff-autonomous-test.mjs" "<application URL | app id>" <spec.js> --create --name "<test name>" [--test REGEX | --flow FUNCTION] [--open URL] [--like <test-id>] [--env FILE]           # plan only
node … --create --name "<test name>" … --apply                                                                                                                      # write
```

- **Which test it reads:** the first one whose title contains `eyes.run`. When the title doesn't, `--test REGEX` is required (it matches part of the title); without it the script exits 2 with `no test title matching /eyes\.run/`. `--flow` needs no `--test`.
- It diffs the spec against an empty test, so every step is an insert. `page.goto` becomes an `openpage` (a create can add one; a push to an existing test can't).
- A code line tagged `// autonomous: <text>` creates the step its code sends, not the tag (e.g. `type secret "pw" … // autonomous: type secret *** …`: the server stores `***`, and the tag pairs with it on the next diff). An own-line tag has no code, so it is skipped with a note; add that step in the editor.
- It refuses when the app already has a test with that name. In that case, push to the existing test (§4a).
- Run settings (the environments to run on) are copied from `--like`, else from the app's most recently updated test. The script prints which test it copied from.
- It writes with `POST /api/testsuite-defs` (measured 2026-10-07). The script then prints the §2 header with the new id and editor URL. Paste it above the test or flow function, then re-run the plain diff: it pairs each checkpoint with the server's new name (`<test name> - Step <n>`) and tags the spec line `// autonomous: <new name>` itself.
- Before `--apply`, check that every state-setting step is followed by a `Verify` step or region checkpoint, and that the spec has no `expect`. A created test with clicks and no validation passes in Autonomous while checking nothing.
- The library check applies here too (§8): create or find the init flow before the test that uses it.
- The same §4a guard applies: no step inside an `if`, a loop or a callback, and no `${…}` that isn't a saved parameter. Write live-site URLs as literal strings, not template literals.
- To run the new test in Autonomous and report the result, use §4c.
- Each customer account has its own key. Keep it in a separate env file next to the spec (e.g. `customer/.env`) and pass `--env`. A shell export of `APPLITOOLS_API_KEY` wins over `--env`, so run with `env -u APPLITOOLS_API_KEY`. Don't add a second `APPLITOOLS_API_KEY` to the root `.env`: dotenv keeps the last one, and the repo's own suites would then write to the customer account.

## 4c. Run in Autonomous and read the result

Use this when the user asks to run a saved test in Autonomous, or asks how a run went. A local Playwright run of the spec is NOT an Autonomous result: it uses the user's own browser and the local run's own baselines. Never report one as the other.

```bash
node "${CLAUDE_SKILL_DIR}/scripts/run-autonomous-test.mjs" "<editor URL | test id>" [--out <scratch>/result.json] [--timeout SEC] [--env FILE]
node "${CLAUDE_SKILL_DIR}/scripts/run-autonomous-test.mjs" --result "<results URL | run id>" [--no-wait]     # read a run that exists
```

- It starts one run (`POST /api/test/<id>/execute`), then reads `GET /api/result/<run id>` every 5 s until the run leaves `pending`/`running` (measured 2026-12-04: about 35 s for a 9-step test on 3 browsers). The default wait is 900 s.
- It prints the run id, final status, browsers, NLP steps passed, checkpoints passed, the visual results per browser, any issues (step number 1-based, the saved instruction, the error) and the results URL. Show the user those lines, with the run id and the results URL. Don't describe a run you have no run id for.
- Exit 0 = passed; 1 = finished with another status (`failed`, `unresolved`, `aborted`) or an API error; 3 = still running when the wait ended. On 3, re-read with `--result <run id>`; don't start a second run.
- `unresolved` means the steps ran and a visual difference waits for review in the dashboard. Say so; don't call it a failure of the steps, and don't call it a pass. Accepting it is the user's call, in the dashboard.
- A run bumps the saved test's version, so the next §4 diff reports the spec header as behind. That is expected; the push handles it.
- For a failed step inside a called flow, the issue says `inside a called flow`: open that flow test (§6), not the caller.
- Every run uses the account's run quota and the test's saved browsers. Run when the user asks, once per request.
- "Did the last run pass?" needs that run's id or results URL; ask for it, or start a new run. The test definition's `last_run_id` is not a result id: `GET /api/result/<last_run_id>` answers 404 (measured 2026-12-04). Don't quote it as a run id.

## 6. Reusable flows

In Autonomous, a reusable flow is an ordinary `custom_test` that other tests call with one step (measured 2026-10-23 on the "Bank" → "Login" and "Meds.com" → "random country" tests):

```json
{ "type": "nlp", "subtype": "call program", "instruction": "run \"Login\"",
  "props": { "testsuite_def_id": "<called test id>", "run_initial_navigation": false,
             "run_visual_assertions": false, "run_non_visual_assertions": false } }
```

The called test lists its callers in `resource.parent_testsuites`. The three toggles control whether the call also runs the flow's opening `openpage`, its checkpoints, and its non-visual assertions. All three are off by default. **Off means the called flow's `Verify` steps are skipped**: measured 2026-11-09, a flow whose `Verify` was false passed when called with the defaults (the run counts it as skipped), so a suite that calls its tests as flows checks nothing until the toggles are on. **The API cannot turn them on**: a create (POST) and a push (PATCH) that send `run_*: true` are both stored as `false` (measured 2026-11-09). Set them in the editor: the call step's ⋯ > Settings, untick **Ignore start url step**, **Skip visual assertions steps**, **Skip textual assertions steps**. Unmeasured: whether a later push of the calling test resets toggles set in the editor, so re-fetch after any push to a test whose call steps carry toggles.

**In the spec, each flow is a function, not a test.** Put flow functions in a `// ---- Reusable flows ----` section at the end of the spec file. Once a second spec file uses a flow, move it to a shared module next to the specs (e.g. `customer/flows.js`) and import it. Each function:

- takes the fixtures it needs (`async function acceptCookies({ eyes }) { … }`)
- holds the flow's steps **after** its opening page, because a call skips that page by default and the caller has already navigated
- holds only flat `eyes.run` / `eyes.check` lines, under the same §4a rules as a test body
- carries a §2 header comment above it, once it exists in Autonomous

**Name a shared flow `z_<app>_<area>_<action>`, and use that one string everywhere:** the saved test's name, the function name and the `// flow:` tag. A flow name in another style is the user's choice for an existing app, so ask before renaming one that already exists.

| Part | Rule | Examples |
|---|---|---|
| `z_` | Marks a shared flow, not a test case, and sorts flows after the tests in the Autonomous list | |
| `<app>` | 2–4 letter product code, the same in every flow of the app | `crm` (a CRM app) |
| `<area>` | The screen or feature the steps work in | `auth`, `user`, `proj`, `doc`, `rev`, `risk` |
| `<action>` | What the flow does, verb first when it needs more than one word | `login`, `logout`, `create`, `open`, `approve`, `open_last` |

Lowercase letters, digits and underscores only, at most 32 characters, so the name is also a valid JS identifier. For example, `z_crm_auth_login`, `z_crm_user_create`, `z_crm_proj_open`, `z_crm_doc_approve`. Once a second spec file uses a flow, its function moves to the shared flows module next to the specs.

A flow's inputs are variables the caller sets just before the call, such as `set user = "testadmin{sfx}"`. List them in a comment above the function (`// inputs: {user}, {project}`). In Playwright, `eyes.run()` keeps variables across calls (§2). **Measured 2026-11-09 (Autonomous runs over `POST /api/test/<id>/execute`, scratch tests on example.com):** a variable the caller sets reaches the called flow (the flow's `Go to "…?in={probe}"` landed on the caller's value, and a negative control with another value failed the caller's URL `Verify`), a variable the flow sets comes back to the caller, and a flow can call a flow: a top test's variable reached a flow two calls deep and the inner flow's variable came back to the top. So a suite runner can set the run's shared values (`set sfx = "v9"`) once and call its tests as flows, as long as the called tests don't set the same variable again.

In the calling test, the call is one line, tagged with the saved flow's name. The toggles that are on go in brackets:

```js
await acceptCookies({ eyes }); // flow: Site - Accept cookies
await login({ page, eyes });   // flow: Login [navigation,visual]
await z_crm_auth_login({ eyes }); // flow: z_crm_auth_login
```

The diff reads that line as one call step (`flow  run "<name>" [opts]`), and compares the name and toggles. A push or create resolves the name to the called test's id in the same app. It refuses when the name matches no test, or more than one. So **create or push the flows first, then the test that calls them**:

```bash
S="${CLAUDE_SKILL_DIR}/scripts/diff-autonomous-test.mjs"
node "$S" <app> spec.js --create --flow acceptCookies --name "Site - Accept cookies" --open https://www.example.com/ --apply
node "$S" <app> spec.js --create --test "smoke" --name "Site smoke" --apply   # --test: part of the title in the spec; not needed when the title contains eyes.run
```

`--flow FUNCTION` makes the diff read that function's body instead of a test, against the saved flow test (pull, push and create all work). The flow's opening `openpage` is left out of the comparison and kept on a push. On create, `--open URL` adds it, so the flow can also run on its own in Autonomous.

**Importing (pull)** a test that calls a flow: fetch the called test too (its id is `props.testsuite_def_id`), port it as a function, and tag the call line. Don't inline the flow's steps into the caller; that would turn one saved step into many and break the next diff.

**Scan limits:** the tag is trusted. The diff doesn't check that the tagged line actually calls the function, or that the call isn't inside an `if`. Keep flow calls on their own line in the flat test body.

## 5. URL-list tests (`type url_list_test`)

The fetch header shows the type. A URL-list test has no `steps[]`. It has `data.pages[]`, and
each page is an implicit open + checkpoint with its own settings. The fetch script prints
one row per page, with `{param}` resolved to the default values. `diff-autonomous-test.mjs`
exits 2 on this type. To sync, compare the page table with the spec's page list by hand.

| Definition | Playwright port |
|---|---|
| `pages[].page` with `{baseurl}`/`{extension}` | A `PAGES` array of paths plus one `test()` per entry in a loop. Build the URL from a params object seeded with `defaultRunSettings.parameter_values`, overridable by a namespaced env var (e.g. `ACME_BASEURL`; the repo may already use `BASE_URL`), so one spec runs against both sides of a migration. |
| Test-level `match_level`, `capture_type` | `eyes.check(<name>, { fully: capture_type === 'FullPage', matchLevel })`. Always name the level; an unset one is the account default, not Strict. |
| `dynamic_ignore_patterns` + `enable_patterns.enabled: true` | `dynamicRegions: [{ region: page.locator('body'), type: [...patterns] }]`. The six names are the SDK's `DynamicTextType` values. If `enabled` is false, the patterns are saved but off, so leave them out. |
| `ignore_vertical_shifts.enabled: true` | `ignoreDisplacements: true`. This is the closest equivalent, not an exact one: it also ignores horizontal moves. Comment it that way. |
| A page key the fetch table flags `UNMAPPED KEYS` | No mapping known. Stop and ask; don't drop it silently. |

Checkpoint name: the definition has none. Use the resolved path (e.g.
`/us/en/legal/privacy`), which stays the same across the `{baseurl}` values of a migration.
The port's Eyes baselines are its own. They don't pair with Autonomous's, so the first run
is New.

**Consent banners break full-page captures.** OneTrust calls `focus()` on its banner about
2 s after load. The banner sits at the bottom of the page, so the page jumps there
mid-stitch, and ~1 run in 5 fails with `Screenshot region is out of viewport`. The banner also
shows up in some baselines and not in others. Fix: before `goto`, set the vendor's "dismissed" cookie
(`context.addCookies` with OneTrust's `OptanonAlertBoxClosed`). Diagnose any other intermittent
"out of viewport" error the same way: `APPLITOOLS_SHOW_LOGS=true`, then look for an
`Intersecting context region` whose `y` is negative (the page was scrolled away).

Verify the dynamic patterns in Eyes, not by reading the code. On 2026-09-23 a typed dynamic
region stopped healing server-side on one account (Unresolved on digit-only diffs), so a
green run without that check proves nothing. These tests usually point at a customer's live site, not the
repo's app. Ask where the spec should live before writing it into the repo's `tests/`.

## 7. Export an application (versioning and recovery)

Autonomous keeps only the latest version of a test, and a deleted test takes its audit
history with it. The export writes every saved test in one application to a folder the user
commits, so git holds the history and the record of deleted tests:

```bash
node "${CLAUDE_SKILL_DIR}/scripts/export-autonomous-app.mjs" \
  "<application URL | app id | test editor URL>" [--out autonomous] [--env .env] [--history] [--check]
```

```
autonomous/<app-slug>/
  app.json                      app id + name; index of test id -> path, type, name
  tests/<slug>.json             normalized definition
  tests/<slug>.steps.txt        the fetch table, if/else branches indented (read the diffs here)
  tests/<slug>.history.jsonl    --history only: one line per create/save, who, when, changed steps
  flows/<slug>.*                tests other tests call (parent_testsuites non-empty)
  _deleted/...                  files of tests no longer in the app: moved, never removed
```

- **Stripped, because a run changes them:** `metadata.version`, `updated_at`,
  `user_updated_at`, `resource.cursor_val`, every `last_run_*`. Kept: `updated_by(_name)`,
  `created_at`, step ids as saved. Two exports with no save in between are byte-identical.
- **Secrets** are written as `"***"` (`secrets.parts[].text`, and any copy of the ciphertext
  elsewhere). A future restore asks for them again. The export holds no API key.
- **Flow calls** keep `props.testsuite_def_id` and gain `props._export_called_test_name`; a
  restore strips `_export_*` keys.
- **Renames** move the files (git shows a rename). A test gone from the list moves to
  `_deleted/` only after its own fetch answers 404. Files the export does not own
  (README, `.gitattributes`) are never touched.
- **All or nothing:** if any fetch fails after 3 retries, nothing is written.
- `--check` writes nothing and exits 1 on any file it would add, change or move: a CI check for
  editor edits not committed yet. A history that shrinks (server pruning) warns but is not drift.
- `--history` reads the audit log, which needs the user key from `.env`. The "Autonomous
  scheduler" shell key gets a 403; the export then warns and skips history. `$APPLITOOLS_API_KEY`
  wins over `--env`, so when the shell exports the scheduler key run
  `env -u APPLITOOLS_API_KEY node … --env .env --history`.
- Test types: custom tests and flows list their steps; URL-list tests their pages; sitemap
  tests their sitemap, filter and ignore lists. Any other type still gets its full `.json`,
  and its `.steps.txt` says why there is no table.
- The script never commits, never writes to Autonomous and never triggers a run. Each fetched
  definition is also cached raw in `~/.cache/applitools-autonomous-sync/` for later pushes.
- Whole account: loop over `list-autonomous-tests.mjs --json` and export each app.

Restore (export -> new test, or PATCH over a broken one) and an export on every editor save
are future work.

## 8. Element probe (find without clicking)

When a step targets the wrong element, or a customer needs to find one without changing app state, use the probe in `probe/`. `probe/PROBE.md` has the set-up and the rescue notes; `probe/REFERENCE.md` lists every function, the Verify wordings and the measured findings.

The functions exist only after a step has loaded the library. Before writing a step that calls one, in this order:

1. Look for the app's init flow (read-only):

   ```bash
   node "${CLAUDE_SKILL_DIR}/scripts/find-init-flow.mjs" "<application URL | app id>"
   ```

2. Act on its answer:
   - One flow: reuse it. Never create a second one.
   - Several: ask the user which one.
   - None: run it again with `--plan <spec> --name z_<app>_init_javascript --open <start URL>`. That adds the flow function to the spec and shows a plan. Show it, end the turn, and run the `--apply` command it prints only after the user agrees.
   - An older library version: report it. Other tests share the flow, so update it only on the user's yes.
   - Exit 1, cannot tell: say what could not be read. Do not create a flow.
3. Call the flow once, right after login, on a line tagged `// flow: <saved flow name>` (§6).
4. Then use the functions.

`--push` and `--create` stop (dry run too, nothing written) when a step calls a library function and no earlier step or flow loads the library. With `--flow` it is only a warning. Pass `--no-library-check` only when the function called is the page's own.

In short:

- A page library is loaded by one `before each step execute javascript` step, kept in one reusable init flow that every test calls right after login. The test then uses one-line JS steps by plain name, no label: `find_element({probe})` to number every match, `block_next_click()` + a real click step + `what_was_clicked()` for a dry-click, and `watch_hover()` + a `Hover over` step + `what_was_hovered()` for a hover. Every name is also `__ap.<name>`, the fallback where the page already uses the plain name.
- End every block with a full-page checkpoint. The image shows the highlighted element and the on-page table of locators (`say`, `xpath`, `css`).
- A match with no text (an icon-font x, an SVG) gets `why:`, `prose:` and `pick:` (a CSS selector unique to it). Click it by its xpath or `pick:` CSS; an NLP wording such as `the x icon to the right of the "<row text>" text` found nothing (measured 2026-12-01).
- `highlight_element(...)` takes `click_element`'s arguments and fires nothing: it outlines and flashes the element a `click_element` would act on, for a checkpoint.
- `open_tree_node('A -> B -> C')` opens a tree path (ARIA, rc-tree/antd, `details`) and clicks the leaf; it expands only collapsed nodes, so a re-run is safe. `wait_for_text('A -> B -> C', '.title')` then waits for the page whose element under that CSS starts with the leaf's name.
- `probe/rescue.mjs` (work in progress) rescues a click step that failed with element-not-found: find candidates, prove each wording by dry-click, re-run the test with the winner.
- `probe/probe-lib.js` is a pinned copy (`probe/SOURCE.json` names its release); never edit it here. After the skill is updated, run `node "${CLAUDE_SKILL_DIR}/probe/embed.mjs" <spec>` so every library step in the file carries the new copy, then push each flow. A Verify that expects the old library version (`starts with "v=<old number>"`) needs the new number, `libVersion` in `probe/SOURCE.json`. It also fills a library-plus-overlay step (the library, then `;`, then `// overlay: <name>` and the wrapper): it replaces only the library, writes the `;` itself, and keeps the overlay text byte for byte.

## Common mistakes

| Mistake | Fix |
|---|---|
| Diffing the first port that matches the URL, without asking | Run §0, show the `P`/`A` rows, ask sync-which-port or new spec. |
| Rewording every stale-looking step up front | Run the saved wording first. Reword only the step that fails, one run at a time, and tag it. |
| Retyping a label by hand in a reworded step | Copy it from the DOM. Punctuation that looks the same (`` ` `` vs `’`) gives `Element not found`. |
| Reading the first green run's Unresolved as a regression | Earlier failed runs saved an empty baseline (see §3). Ask the user to accept it. |
| Driving the editor in a browser | Use the fetch script. The tool browser has no Applitools session. |
| Interpolating `${…}` literals in place of saved `{variables}` | Run the step verbatim; set the variable earlier (a saved step, or a `// port-only` `set`). Literals turn a verbatim step into a tagged rewrite. |
| Wrapping a step to read its result (`f(await eyes.run(…))`) | The push guard refuses steps inside another call's arguments. Assign first (`const xRun = await eyes.run(…)`), then read `xRun` on the next line. |
| Ignoring what an HTTP or `save`/`set` step returns | Read `run[0].meta` and assert on it (§2). A green HTTP step only means the request was sent. |
| Hardcoding one parameter value | Loop over the dataset or the default values. |
| Assuming the test worked because it passed | Put a `Verify` step after every state-setting step, and check the Eyes status. |
| Keeping a saved step that silently does nothing | The `Verify` after it fails. Reword the step and report the bug. |
| "Click the <option> text" to pick a radio or checkbox | It toggles the control only where that text is the control's `<label>`; on a build where it is a plain `<span>` the click lands and the control stays unchecked (on a demo site, measured 2026-10-28). Name the control: `Click the Premium radio in the Coverage radio group`, tagged `// autonomous: <saved wording>`, and report the saved step. |
| `expect(...)` lines in a spec headed for Autonomous | They are never saved, so the test validates nothing. Write `eyes.run('Verify …')` (or a region checkpoint) instead. No `expect`. |
| A region checkpoint renamed by the server | Re-run the diff after a create or push: a region checkpoint pairs by its `region:` selector and match level, so it retags like any other (a stale `// autonomous:` tag is replaced). Two region checkpoints with the same selector and match level in one run pair in order. |
| Printing a raw error body | Redact `apiKey=` first. |
| Passing `--apply` in the same turn as the plan | Show the plan, end the turn, apply on the user's next message (§4a). |
| Reporting a local `playwright test` run when asked for the Autonomous result | Run §4c and quote the run id and results URL it prints. |
| Syncing by eye, or regenerating the whole file | Run the diff, show it, pull rows, re-run it to exit 0. |
| Pushing a spec that has an untagged `if` (no `// condition:`), loop or callback around a step | Autonomous cannot hold it. The guard refuses; tell the user, flatten, or tag `// port-only`. Never flatten silently. |
| Inlining a flow's steps into the calling test | One `// flow:` line per call; the steps live in the flow function (§6). |
| Creating the calling test before its flows | Create the flows first; the call step needs their ids. |
| Pushing with curl, or PUT over an existing test | Use `--push`. PUT only creates; a hand PATCH skips the version guard. |
| Asserting the buggy value (e.g. appended text) to match the saved test | Fix the port, assert the intended value, and report the step. |
| An untagged rewrite that the next diff flags as drift | Tag it `// autonomous: <saved wording>`. |
| Expecting one push to turn an existing step into an if-step | It takes two pushes: delete the step, then insert the if block (measured 2026-10-29). |
| An "obscured" error on a click or a visibility check | The element is covered: check a URL or a checkpoint instead. `Verify that the link "<url>" is visible` checks the href, so a wrong URL fails. |
| Committing raw `fetch --out` dumps to keep tests in git | They carry run churn (every run is a diff) and secret ciphertext. Commit `export-autonomous-app.mjs` output (§7). |
