// @ts-check
// Playwright config for the Figma fidelity harness. Copy it next to figma.spec.js.
import { defineConfig } from '@playwright/test';

// One batch id and name for every worker of this run: set here, in the main process, so the
// worker processes inherit them. global-teardown.js closes the batch at the end.
process.env.FIGMA_RUN ??= new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
process.env.FIGMA_BATCH_ID ??= `figma-${process.env.FIGMA_RUN}-${Date.now()}`;

export default defineConfig({
  testMatch: 'figma.spec.js',
  fullyParallel: true, // pages are independent; the time goes into Eyes and Figma waits
  reporter: [['list']],
  globalTeardown: './global-teardown.js',
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:3000',
    ignoreHTTPSErrors: true, // local dev certificates
    // A fragment rebuilt with page.setContent keeps the fixture page's CSP; a nonce-based policy would
    // block the copied inline styles.
    bypassCSP: true,
  },
});
