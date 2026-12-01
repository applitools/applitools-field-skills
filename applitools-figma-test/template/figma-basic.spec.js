// The simplest possible Figma test. No loops, no helpers: one mapping, one test per screen.
// Docs: https://applitools.com/docs/eyes/playwright/integrations/figma-compare
//
// Needs two keys in your environment or .env:
//   APPLITOOLS_API_KEY   your Applitools key
//   FIGMA_ACCESS_TOKEN   a Figma personal access token with the file_content:read scope
//
// To add a screen: copy one test() block, change its name, and add a matching line in figmaBaselines.
// The name in test('...') and the name in figmaBaselines MUST be identical, letter for letter.
import { test } from '@applitools/eyes-playwright/fixture';

test.use({
  // Your site. Every page.goto('/login') below is relative to this.
  baseURL: 'http://localhost:3000',

  eyesConfig: {
    appName: 'My site vs Figma',
    apiKey: process.env.APPLITOOLS_API_KEY,
    nlpOptions: { enabled: false },

    // Test name on the left, Figma frame on the right.
    // Get the link in Figma: select the frame, right-click, "Copy link to selection".
    figmaBaselines: {
      'Sign in': 'https://www.figma.com/design/<FILE-ID>/<FILE-NAME>?node-id=<NODE-ID>',
      'Home': 'https://www.figma.com/design/<FILE-ID>/<FILE-NAME>?node-id=<NODE-ID>',
    },

    figmaOptions: {
      // Compare against the design until you accept a run, then against that run.
      mode: 'auto-baseline',
      // By design, Eyes caps the page height at 800px (the documented default). Raise it for
      // pages taller than that, or only the first 800px is rendered.
      maxViewportHeight: 10000,
    },

    // Fail the test when the page differs from the design.
    failTestsOnDiff: 'afterEach',
  },
});

test('Sign in', async ({ page, eyes }) => {
  await page.goto('/login');
  await eyes.check('Sign in', { fully: true });
});

test('Home', async ({ page, eyes }) => {
  await page.goto('/');
  await eyes.check('Home', { fully: true });
});
