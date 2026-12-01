// Minimal Playwright config for the Figma test. If your project already has one, keep yours and
// add nothing: figma.spec.js sets everything it needs itself. Needs Node 20.12 or newer.
import { defineConfig, devices } from '@playwright/test';

// Load .env (APPLITOOLS_API_KEY, FIGMA_ACCESS_TOKEN, SITE_URL) without an extra package.
try { process.loadEnvFile(); } catch { /* no .env: rely on the real environment */ }

export default defineConfig({
  testDir: '.',
  testMatch: /figma(-basic)?\.spec\.js/,
  timeout: 120_000,
  use: { ...devices['Desktop Chrome'] },
});
