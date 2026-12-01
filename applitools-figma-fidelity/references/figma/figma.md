# Reference `figma`: Figma frames as the Eyes baseline (loaded by SKILL.md once per run)

The **reference** is where the expected design comes from. With `figma` (the default and, for now, the only
one) the baseline of every Eyes step is a Figma frame and the design values come from Figma. The core
runbook (SKILL.md and its side files) holds the method; this folder holds what only Figma needs.

| File | What |
|---|---|
| `figma.md` | This file: how the frame becomes the baseline, where exact values come from, the Figma causes to try, Figma facts and Never items |
| `prechecks.md` | Token check and stale-baseline check (step 1; a baseline with a DOM; a before-run that did not bypass the cache) |
| `prechecks.mjs` | The REST side of both pre-checks: bound variables and literal colours vs the code tokens (`<ts>-tokens.md`), frame size and image |
| `mcp.md` | Figma MCP call order, node ids, which read tool |
| `figma-writes.md` | Direction `figma` and every Figma write option |
| `reference.mjs` | REST reads for `tools/round.mjs` (frame node list, `figma-<page>.json/.tsv`) and `tools/report.mjs` (frame PNG) |
| `fixtures/figma-hash-walk.js` | Property hash of a Figma subtree, before and after a write (`figma-writes.md`) |
| `harness/` | A Playwright + Eyes harness template for a site with no Figma-baseline test yet (any web stack) |

## How the frame becomes the baseline

- The Eyes SDK's **Figma baselines** (`figmaBaselines`, `figmaOptions: { mode: 'auto-baseline' }`) pull the
  frame from Figma at run time and store it as the step's baseline, keyed by the test name. A real Figma
  baseline has **no DOM**.
- **Viewport = frame.** The SDK sizes the browser viewport from the frame's `absoluteBoundingBox`. Viewport ≠
  frame in the digest is a harness bug, never CSS. The SDK caps that viewport at **800 px** by default
  (`maxViewportHeight`), which renders tall or viewport-centred pages shorter than their frame: the harness
  must set it above the tallest frame.
- **Cache bypass.** The SDK caches a frame for 120 s; `APPLITOOLS_FIGMA_NODES_CACHE_TTL=0` (or the profile's
  knob) bypasses it. The before-run (r0) bypasses it, and a run counts as bypassed only when the token was
  valid and the command really passes the knob (`prechecks.md`).
- **Credentials.** `FIGMA_ACCESS_TOKEN` (env file or shell, never printed). Without it the SDK cannot
  re-export a frame and values come from the MCP, approximate.
- **round.mjs options.** `--frames "<Page>=<node>,..."` and `--figma-key <key>` (profile §1) give the
  size table and `figma-<page>.tsv`; `--reference figma` is the default.
- **Override node.** `FIGMA_NODE_OVERRIDE` (or the profile's equivalent) scores a page against another node
  under its own test name: the Proposed frame of a review page, or the live node when the stored baseline
  was superseded.

## Exact values (loop step 3)

Take exact values from Figma REST (`/v1/files/<key>/nodes?ids=<id>`, saved to scratch, the token never
echoed) or `figma-<page>.tsv`: padding, `itemSpacing`, `lineHeightUnit` (`INTRINSIC_%` → `normal`,
`FONT_SIZE_%` → ratio), `absoluteBoundingBox`, and `styleOverrideTable` for decorations. Known causes to try
once each (step 6 judges): trailing letter-spacing (Figma drops it after the last glyph:
`margin-right:-<ls>`), whole-pixel line boxes (Figma's rounded px, only when a size row shows the height
off), INSIDE strokes Figma double-counts, `clipsContent` hiding a shadow (clip the element's own box, not
`overflow:hidden`). More: `diagnose.md`.

## Facts that mislead (Figma)

"Strict fails because Figma rasterises differently" is false (under 1% of the diff pixels). A frame with an
unclipped drop shadow renders a baseline image larger than its box (`checks.md`, step 2).

## Never (Figma)

- Edit a **wrapper frame** (a frame that exists only to host a component in Figma) or match code to a
  wrapper's padding.
- Write to Figma outside `figma-writes.md`'s order, or on a protected node.

## No harness yet

If the site has no Eyes test with Figma baselines, offer to add one from `harness/` (a Playwright spec, a
screens table, a config that runs pages in parallel, and a teardown that closes the Eyes batch). It is a
template for any web stack: copy it into the site's test folder, fill the screens table from §1 of the
profile, give the test folder its own `package.json` first (`npm init -y` there; otherwise `npm i` walks up
and writes to the site's), then install `@applitools/eyes-playwright` and `@playwright/test` and run
`npx playwright install chromium`. Adding these files is the one write outside the edit scope this skill
makes, and only after the person says yes. Run it **once in `propose` mode** before trusting it: confirm in
the digest that the viewport equals each frame. The stack file says what else to pin (an Optimizely site:
`stacks/optimizely.md`).

**Limit of the fragment cut-out** (a `block` entry in the screens table: one component cut out of a
rendered page and shown alone with the page's stylesheets): the SDK sizes the viewport to the Figma
component, so a component drawn 360 px wide is rendered under that width's media queries, while on the real
page it sits in a desktop viewport. On the first run, compare the cut-out's computed styles (font size,
padding, layout) with the same element on the page at the page frame's width. If they differ, the component
is drawn at a width that hits another breakpoint: report it, and test it on its page only.

## A second reference

Another design source plugs in as `references/<name>/` with the same shape: `<name>.md` (this file's
sections), `prechecks.md`, and `reference.mjs` exporting `referenceNodes({ page, id, dir, token, key })` and
`referenceImage({ id, token, key })`. The profile's `reference:` field (or the request) selects it, and
`round.mjs` / `report.mjs` load it with `--reference <name>`. None exists yet.
