# Test your site against its Figma design

This kit adds a test to your Playwright project that compares each page of your site with the matching frame in your Figma file, using Applitools Eyes. The test pulls the frame from Figma every time it runs. You do not export images or upload anything.

When a page differs from its design, the test fails and Eyes shows you exactly where.

## What you need

- A Playwright project (Node 20.12 or newer).
- An Applitools account and its API key (Eyes dashboard → your avatar → My API key).
- A Figma personal access token with the `file_content:read` scope and access to your design file (Figma → Settings → Security → Personal access tokens). It only reads.
- Your site running somewhere the test can reach (local dev server or a staging URL).

## Set up (about 10 minutes)

1. **Copy these files into your project's test folder.** `figma.spec.js` and `list-figma-frames.mjs` go next to your other tests. If you have no Playwright config yet, copy `playwright.config.js` to the project root too (if you have one, leave yours alone).

2. **Install the Applitools package** if you do not have it:
   ```
   npm install --save-dev @applitools/eyes-playwright
   ```

3. **Add your keys.** Copy `.env.example` to `.env` in the project root and fill in the three values. Never commit `.env`.

4. **Find your Figma frames.** Run:
   ```
   node list-figma-frames.mjs "{{FIGMA_FILE}}"
   ```
   It lists every frame in the file with its id, size and page, for example:
   ```
   10-153   1440x900   Screens / Sign in
   ```
   The id (`10-153`, with a dash) is what the test needs. Pick the frames that are real screens of your site. Skip component libraries, notes and older copies.

5. **Edit the top of `figma.spec.js`.** There are three things to fill in, all marked at the top of the file:
   - `FIGMA_FILE`: your Figma file URL, without `?node-id=...`.
   - `SITE`: your site's base URL (or set `SITE_URL` in `.env`).
   - `SCREENS`: one line per screen: a name, the frame id from step 4, and the page's path on your site.

   That is all you edit. Everything else is in the same file so you can read it top to bottom.

6. **Run it:**
   ```
   npx playwright test figma.spec.js
   ```

## Prefer the simplest version?

`figma-basic.spec.js` does the same job with no list, no loop and no helper function. Each screen is one line in `figmaBaselines` (test name → Figma link) and one `test()` block. Copy a block to add a screen, and keep the two names identical. Use it instead of `figma.spec.js`, not as well: delete the one you do not use, or both will run.

```
npx playwright test figma-basic.spec.js
```

Get each Figma link with right-click → "Copy link to selection" on the frame.

## Reading the result

| Result | What it means |
|---|---|
| Test passes | The page matches its Figma frame. |
| Test fails with "detected differences" | The page differs from the design. Open the batch link it prints: Eyes shows the design and the page side by side with the differences marked. This is the test doing its job, not a setup problem. |
| Every test shows as "New" in Eyes | The test name did not match the mapping. Do not rename tests without keeping the screen names in `SCREENS`. |
| Figma error 403 | The token is wrong or has no access to that file. |
| Figma error 404 | The file URL or frame id is wrong. |

The first run of a screen compares against the Figma frame itself. If you accept a run in Eyes, that run becomes the new baseline for the screen. Only accept it when the page is right and the design is stale.

## Good to know

- **Match level.** The test uses `Strict`, which flags colour, text and spacing differences. `Layout` only flags missing or moved elements and passes colour and copy changes. Change `MATCH` near the top if you want the looser check.
- **Tall frames.** The test renders the page at the frame's size, including frames taller than a screen. By default Eyes caps the height at 800px; the `maxViewportHeight` line in the config lifts that. Leave it in.
- **Design still in progress?** Differences make the test fail. While a design is unfinished you can set `failTestsOnDiff` to `false` in the config to see the differences without failing the run.
- **Reference:** https://applitools.com/docs/eyes/playwright/integrations/figma-compare
- **Dynamic content** (dates, ads, personalised text) will show as differences. Fix the content, do not hide the area, so the check stays honest.
- **Several designs.** For another design file or a mobile layout, copy `figma.spec.js` to a new file and change its three settings. Do not merge them into one.
- **CI.** Set `FIGMA_ACCESS_TOKEN`, `APPLITOOLS_API_KEY` and `SITE_URL` as secrets, then run `npx playwright test figma.spec.js`.
