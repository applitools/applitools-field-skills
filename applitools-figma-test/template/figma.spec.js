// Each live page is checked against its Figma frame, pulled from Figma at run time. No exported
// images and no upload step. Everything lives in this one file: edit SCREENS, nothing else.
//   FIGMA_ACCESS_TOKEN=<figma personal access token>  APPLITOOLS_API_KEY=<eyes key>
//   npx playwright test figma.spec.js
//
// How it works: on every Eyes open the SDK fetches the frame named in figmaBaselines for that test,
// uploads it as a reference test in the same batch (environment "Figma <width>x<height>"), and links
// this test's baseline to it. Auto-baseline mode: a changed design, or a run you accept, becomes the
// new baseline.
import { test } from '@applitools/eyes-playwright/fixture';

const FIGMA_FILE = '<FIGMA FILE URL, without ?node-id>';   // e.g. https://www.figma.com/design/AbC123/My-Site
const SITE = process.env.SITE_URL ?? '<BASE URL OF THE SITE>';   // e.g. http://localhost:3000
const MATCH = 'Strict';                                     // 'Strict' | 'Layout' | 'Content'. Strict is the honest default.

// One row per screen. node = the frame's id from its Figma URL (?node-id=10-153, with a dash).
// The SDK sizes the browser to the frame, so there is no width to set.
const SCREENS = [
  { name: 'Sign in', node: '<NODE-ID>', path: '/login' },
];

// The name each screen has in Eyes (its baseline is keyed on it).
const testNameOf = (s) => `Figma - ${s.name}`;

test.use({
  baseURL: SITE,
    eyesConfig: {
    appName: 'Figma Designs',
    batch: { name: 'Figma Designs' },
    apiKey: process.env.APPLITOOLS_API_KEY,
    nlpOptions: { enabled: false },
    // figmaBaselines is keyed by Eyes test name, so each Playwright test reports its screen's name.
    testName: (info) => {
      const screen = SCREENS.find((s) => info.title.startsWith(s.name));
      return screen ? testNameOf(screen) : info.title;
    },
    figmaBaselines: Object.fromEntries(SCREENS.map((s) => [testNameOf(s), `${FIGMA_FILE}?node-id=${s.node}`])),
    // maxViewportHeight: by design Eyes caps the render height at 800px (the documented default).
    // Raise it for frames taller than that.
    figmaOptions: { mode: 'auto-baseline', maxViewportHeight: 10000 },
    // Fail the test on Unresolved/Failed so a page that drifts from its frame goes red here.
    // Must be explicit: unset, a diff stays green.
    failTestsOnDiff: 'afterEach',
  },
});

for (const s of SCREENS) {
  test(`${s.name} matches Figma`, async ({ page, eyes }) => {
    await page.goto(s.path);
    await eyes.check(s.name, { fully: true, matchLevel: MATCH });
  });
}
