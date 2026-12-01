---
name: applitools-figma-test
description: Use when asked to create Playwright tests that compare a live site or app to its Figma design with Applitools Eyes, given a Figma file URL (not individual screens) — "test my site against Figma", "set up Figma baselines", "add a Figma check for these pages". Writes one self-contained spec that pulls each frame from Figma at run time (no exported images, no upload step). For fixing the drift a run finds, use applitools-figma-fidelity.
---

# Applitools Figma Test

## Overview

The Eyes SDK can take a Figma frame as the baseline: on every open it fetches the frame named in `figmaBaselines`, uploads it as a reference test in the same batch, and links the test's baseline to it. You write a mapping (test name → frame URL); there is nothing to export or upload. This skill builds that mapping from a Figma file URL and writes **one spec file** that holds all of it.

**One file, no config files.** Screens list, Eyes config and tests all live in `figma.spec.js`. A reader should see the whole thing top to bottom. Do not split it into a screens module, a config module or a helper, however good the practice.

## Steps

1. **Get the inputs.** The Figma file URL and the site's base URL. Check `FIGMA_ACCESS_TOKEN` (a personal access token with the `file_content:read` scope) and `APPLITOOLS_API_KEY` are set (environment or the repo's `.env`). Check the repo has `@applitools/eyes-playwright` and a Playwright config; if not, say what is missing and stop.
2. **List the frames.** Run `node <skill>/scripts/list-figma-frames.mjs "<file url>"` (REST, needs the token). A URL with `?node-id=<page id>` lists that page only; `--json` for machine output. It prints node id (dash form, `10-153`), size, page and name.
   - **No token but the Figma MCP is connected:** `get_metadata` on the file's pages lists the same frames; use the node ids it returns (colon form `10:153` becomes `10-153`). The MCP is optional, never required. Do not use it to fetch baselines: the SDK does that itself with the token.
3. **Pick the real screens.** Skip component pages, "Design system", "Test harness", "Kit" and captured/reference copies. Show the user the frames you would keep and the ones you would skip, with sizes, and let them correct it. Never guess silently.
4. **Match frames to pages.** Propose frame → page path by name ("Sign in — v1" → `/login`), checking the path exists on the running site. Wrong guesses make a diff on every screen, so ask when a name is ambiguous.
5. **Write the spec.** Copy `<skill>/template/figma.spec.js` (or `figma-basic.spec.js` if the user wants the plainest version) into the repo's test folder and fill the three constants: `FIGMA_FILE` (URL without `?node-id`), `SITE`, and the `SCREENS` rows (`name`, `node`, `path`). Leave the rest.
   - **Set the height cap from the real frames, automatically.** Run `list-figma-frames.mjs "<file url>" --select <the chosen node ids>`; its last line says what to do. If it says `maxViewportHeight: <N>`, put that number in `figmaOptions` (replacing the template's 10000). If it says `not needed`, delete the `maxViewportHeight` line: every chosen frame fits the 800px default. Tell the user which one you did and why. Re-check this whenever a screen is added.
6. **Run it once** and read the result in Eyes, not just the exit code (see Checks).
7. **Report** per screen: Passed / Unresolved / Failed, the batch link, and any check below that failed.

## What the template does, and why

The 800px height cap is **by design**: it is the documented default of `maxViewportHeight`, not a bug, and there is nothing to report to the SDK team. The templates raise it because most real screens are taller. In a spec, the setting reads:

```js
figmaOptions: {
  // Compare against the design until you accept a run, then against that run.
  mode: 'auto-baseline',
  // By design, Eyes caps the page height at 800px (the documented default). Raise it for
  // pages taller than that, or only the first 800px is rendered.
  maxViewportHeight: 10000,
},
```

Feature docs: https://applitools.com/docs/eyes/playwright/integrations/figma-compare. A test with no `figmaBaselines` entry is not an error, it runs as an ordinary regression test, so a name mismatch looks like a pass or a "New" test, never a failure. While a design is unfinished, `failTestsOnDiff: false` shows diffs without failing the run.

| Line | Why |
|---|---|
| `figmaOptions: { mode: 'auto-baseline', maxViewportHeight: 10000 }` | `maxViewportHeight` is required (the cap is a documented default, 800, on the combined viewport height). Without it the SDK caps the browser viewport and the Figma environment at 800 high (measured 2026-10-30, core 4.72.0: a 1440x1001 frame ran at 1440x800 and the baseline environment was "Figma 1440x800"). The stored Figma reference image is NOT cropped (still 1440x1001), so the cap does not cut the comparison. It changes the viewport the page lays out in (100vh blocks, centring) and the environment name, so it gives a different baseline than an uncapped run. Do not remove it, and do not set a viewport in the spec: the SDK sizes the browser to the frame. |
| `failTestsOnDiff: 'afterEach'` | Must be explicit; unset, a diff leaves the test green. |
| `testName` + `figmaBaselines` keyed by it | The map is by Eyes test name, so each Playwright test must report its screen's name. A test with no entry silently skips the Figma baseline (the SDK only logs a warning). |
| `MATCH = 'Strict'` | Strict is the honest default: Layout passes recolours and copy edits. Say which level you used. |
| `appName: 'Figma Designs'`, own batch | Keeps Figma baselines apart from the project's other Eyes tests. |

## Checks

- **The frame was pulled.** A first run against a new name comes back as a comparison (Unresolved/Failed/Passed), not New, because the baseline is the Figma reference. The batch also holds a reference test in an environment named `Figma <width>x<height>`. If every test is New, the mapping did not apply: check the test name matches the `figmaBaselines` key.
- **Not clipped.** The environment height equals the frame's height from step 2 (1001 for a 1440x1001 frame), not 800 (a capped run says 1440x800; the reference image size alone does not show the cap).
- **Unresolved is a result, not a failure of the setup.** Real drift shows as Unresolved/Failed. Report it; do not widen the match level, add ignore or layout regions, or accept baselines to make it green. Fixing drift is `applitools-figma-fidelity`'s job.
- **Auth errors:** 403 from Figma = token invalid or no access to the file; the script says so.

## SDK patch

The `maxViewportHeight` option exists in `@applitools/core` 4.72's types and seam, but check it takes effect on the installed version: run once and compare the environment height with the frame. Measured 2026-10-30 on core 4.72.0 with the repo's patch removed: no option gave 1440x800; `maxViewportHeight: 5000` gave the full 1001. If a version ignores the option, tell the user; do not patch node_modules without asking.

## Common mistakes

| Mistake | Fix |
|---|---|
| Passing individual screen URLs to the user for them to collect | Give them the frame list from step 2 and ask which to keep. |
| Splitting screens/config into extra files | One file. |
| Fetching Figma images and uploading them | The SDK pulls the frame; there is no export step. |
| Setting `viewport` or `setViewportSize` | The SDK sizes it to the frame; a fixed viewport fights it. |
| Calling an Unresolved run "broken" | It found drift; report it. |
| Editing the Figma design | Never, from this skill. |
