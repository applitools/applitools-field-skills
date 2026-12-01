// @ts-check
// Template: each page or component fragment of a site (any web stack) checked against its Figma frame with
// the Eyes SDK's Figma baselines (the SDK pulls the frame from Figma at run time; flagged experimental).
// Copy this folder's four files (figma.spec.js, figma-screens.js, playwright.config.js,
// global-teardown.js) into the site's test folder; run it once in propose mode and confirm in
// eyes_inspect_steps that the viewport equals each frame before trusting it.
//
//   BASE_URL=http://localhost:3000 FIGMA_RUN=my-run npx playwright test
//
// Limit: the SDK sizes the viewport to each Figma frame, so a fragment cut out at its component's width
// gets that width's media queries. Compare it with the block on its page on the first run.
//
// Needs APPLITOOLS_API_KEY and FIGMA_ACCESS_TOKEN in the environment.
// Knobs: FIGMA_RUN (batch name), FIGMA_MATCH (default Strict), FIGMA_DISPLACEMENTS=report (mark
// content that only moved), FIGMA_NODE_OVERRIDE (see figma-screens.js), FIGMA_CONSENT_COOKIE
// ("name=value", pre-accepts the consent banner), FIGMA_BLOCK (comma-separated URL substrings of
// overlay scripts to block, such as a chat widget), FIGMA_URL_PARAMS ("k=v&k2=v2" added to every URL under
// test, to pin experiments or flags; the stack file names the values),
// APPLITOOLS_FIGMA_NODES_CACHE_TTL=0 (bypass the SDK's 120 s Figma cache: round 1, or after a design change).
import { test } from '@applitools/eyes-playwright/fixture';

test.describe.configure({ mode: 'parallel' });
import { FIGMA_FILE, FIGMA_SCREENS } from './figma-screens.js';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000';
const MATCH = process.env.FIGMA_MATCH ?? 'Strict';
const RUN = process.env.FIGMA_RUN; // set by playwright.config.js when not given

test.use({
  eyesConfig: {
    apiKey: process.env.APPLITOOLS_API_KEY,
    appName: 'Figma fidelity',
    // An explicit id, so global-teardown.js can close the batch (the fixture leaves batches open).
    batch: { id: process.env.FIGMA_BATCH_ID, name: `Figma · ${RUN}` },
    // The test title is the screen name, exactly (figmaBaselines is keyed by it).
    testName: (info) => info.title,
    figmaBaselines: Object.fromEntries(FIGMA_SCREENS.map((s) => [s.name, `${FIGMA_FILE}?node-id=${s.node}`])),
    // maxViewportHeight: the SDK caps the Figma viewport at 800 px by default, which renders tall or
    // viewport-centred pages shorter than their frame. Keep it above the tallest frame.
    figmaOptions: { mode: 'auto-baseline', maxViewportHeight: 20000 },
    ignoreDisplacements: process.env.FIGMA_DISPLACEMENTS !== 'report',
    // Without this, an Unresolved result still leaves the test green.
    failTestsOnDiff: 'afterEach',
  },
});

/** Every URL under test, with the run's pinning parameters (FIGMA_URL_PARAMS). */
function pinned(url) {
  const u = new URL(url, BASE_URL);
  for (const [k, v] of new URLSearchParams(process.env.FIGMA_URL_PARAMS ?? '')) u.searchParams.set(k, v);
  return u.toString();
}

test.beforeEach(async ({ context }) => {
  // A fresh context is already an anonymous, first-time visitor (no personalization cookies).
  const consent = process.env.FIGMA_CONSENT_COOKIE;
  if (consent) {
    const [name, ...rest] = consent.split('=');
    await context.addCookies([{ name, value: rest.join('='), url: BASE_URL }]);
  }
  for (const pattern of (process.env.FIGMA_BLOCK ?? '').split(',').filter(Boolean)) {
    await context.route((url) => url.toString().includes(pattern), (route) => route.abort());
  }
});

for (const screen of FIGMA_SCREENS) {
  test(`${screen.name}`, async ({ page, eyes }) => {
    await page.goto(pinned(screen.url), { waitUntil: 'networkidle' });
    if (screen.ready) await page.locator(screen.ready).first().waitFor();
    // An anti-flicker (A/B testing) snippet may hide the body by opacity or visibility; Playwright's "visible"
    // treats opacity:0 as visible, so check the computed style.
    await page.waitForFunction(() => {
      const s = getComputedStyle(document.body);
      return s.opacity === '1' && s.visibility !== 'hidden';
    });

    if (!screen.block) {
      await eyes.check(screen.name, { fully: true, matchLevel: MATCH });
      return;
    }

    // Fragment: take its rendered markup and the page's stylesheets, then render it alone inside
    // the ancestors its selectors need. Nothing is added to the site's code.
    const cut = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      // Stylesheet links by their resolved href (a page-relative href would break under <base>).
      const styles = [...document.querySelectorAll('link[rel="stylesheet"], style')].map((n) => {
        if (n instanceof HTMLLinkElement) {
          const copy = /** @type {HTMLLinkElement} */ (n.cloneNode());
          copy.href = n.href;
          return copy.outerHTML;
        }
        return n.outerHTML;
      });
      const attrs = (node) => [...node.attributes].map((a) => `${a.name}="${a.value.replace(/"/g, '&quot;')}"`).join(' ');
      return { html: el.outerHTML, styles, base: location.href, htmlAttrs: attrs(document.documentElement), bodyAttrs: attrs(document.body) };
    }, screen.block);
    if (!cut) throw new Error(`${screen.name}: no element matches ${screen.block} on ${screen.url}`);
    const body = (screen.wrap ?? '{}').replace('{}', cut.html);
    await page.setContent(
      // Keep <html> and <body> classes and attributes: selectors like body.theme-x .teaser need them.
      `<!doctype html><html ${cut.htmlAttrs}><head><base href="${cut.base}">${cut.styles.join('')}</head><body ${cut.bodyAttrs}>${body}</body></html>`,
      { waitUntil: 'networkidle' },
    );
    await page.evaluate(() => document.fonts.ready);
    // Viewport only: the SDK sizes the viewport to the Figma component.
    await eyes.check(screen.name, { fully: false, matchLevel: MATCH });
  });
}
