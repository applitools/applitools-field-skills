# applitools-figma-test

For Applitools staff. This skill sets up Playwright tests that compare a customer's live site with their Figma design, using Eyes. Give it a Figma file URL and it writes one spec file. The Eyes SDK pulls each Figma frame at run time and uses it as the baseline, so there is nothing to export or upload.

There are two ways to use it:

| You want to | Do this |
|---|---|
| Set it up in a project you have open (yours, or a customer's repo) | Ask Claude: "create Figma tests for `<figma file url>` against `<site url>`". The skill in `SKILL.md` runs. |
| Hand a customer something to run themselves | Build a customer kit (below) and send them the zip. |

## Build a customer kit

```bash
node .claude/skills/applitools-figma-test/scripts/make-customer-kit.mjs \
  --out ~/Desktop/figma-test-kit --zip \
  [--figma "https://www.figma.com/design/<file id>/<name>"] [--site "https://staging.example.com"]
```

`--figma` and `--site` are optional. Leave them out and the kit has placeholders the customer fills in. Pass them and the spec and README are pre-filled with the customer's values (they can still edit them).

The kit is six files, with nothing from this repo in it:

| File | What it is |
|---|---|
| `figma.spec.js` | The whole test. Screens list, Eyes config and the tests are in this one file. The customer edits three things at the top. |
| `figma-basic.spec.js` | The same test with no list, loop or helper: a literal map of test name → Figma link and one `test()` per screen. For customers who want the plainest thing. |
| `README.md` | Customer instructions: prerequisites, setup, how to read a result, troubleshooting. |
| `list-figma-frames.mjs` | Lists the frames in their Figma file (id, size, page) so they can pick the real screens. |
| `playwright.config.js` | A minimal config, only for a project that has none. |
| `.env.example` | Where the Applitools key, the Figma token and the site URL go. |

Before you send it, open `figma.spec.js` and check the placeholders, and make sure you did not pre-fill your own Figma file or a localhost URL by accident.

## What the customer needs

- A Playwright project on Node 20.12 or newer, with `@applitools/eyes-playwright` installed.
- An Applitools API key.
- A Figma personal access token with the `file_content:read` scope and access to their design file.
- Their site running at a URL the test can reach.

## Things to know before you promise anything

- **Tall frames.** The 800px cap is by design, and the default is documented (https://applitools.com/docs/eyes/playwright/integrations/figma-compare): `figmaOptions.maxViewportHeight` defaults to 800, applies to the combined test viewport height, and width is never capped. When Claude sets the project up, it reads the real frame heights (`list-figma-frames.mjs --select …`) and sets `maxViewportHeight` to the tallest chosen frame, or leaves it out when every frame is 800px or less. The customer kit cannot know the frames in advance, so its templates ship with a generous 10000 and the customer README says to keep the line. Measured 2026-10-30 on `@applitools/core` 4.72.0: with no option, a 1440x1001 frame ran at 1440x800 and the baseline environment read "Figma 1440x800". The stored Figma reference image was not cropped. Changing the cap changes the environment name, so a baseline made with one setting does not pair with a run made with the other.
- **Strict by default.** Strict flags colour, text and spacing. It will fail a page that is only slightly different from the design. Layout is looser and passes recolours and copy changes. Tell the customer which one they are running.
- **A failing run is a result.** The first run against a real site usually shows differences. That is the test working. It is not a setup problem. Do not widen the match level or hide areas to make it green.
- **Figma is never edited.** The skill and kit only read the design.
- **The Figma MCP is optional.** With no token, the skill can list frames through the Figma MCP, but baselines are always pulled by the SDK with the token.

## What was verified

On 2026-10-30, against a demo site's Figma file and a local copy of the site:

- The frame lister returned the file's 60 frames, and the three real screens when pointed at the "Screens" page.
- A filled-in copy of the kit ran from a fresh folder with its own Playwright config. Each test pulled its frame and compared against it. They came back with differences, as expected for a site with known drift.
- The spec shows no editor errors (checked with VS Code diagnostics).

Not verified: a customer-style `npm install` from an empty folder. The runs reused this repo's `node_modules`.

## Related

- `applitools-figma-fidelity` fixes the differences this test finds, by changing the code to match the design.
- Eyes docs for the feature: https://applitools.com/docs/eyes/playwright/integrations/figma-compare (modes `auto-baseline` default, `figma-baseline`, `test-baseline`, `disabled`; a test with no `figmaBaselines` entry runs as an ordinary regression test).
