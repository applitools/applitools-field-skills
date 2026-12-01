// @ts-check
// The Figma frames this site is compared with. Fill it from §1 of the project profile. Any web stack.
// node ids use a dash here (10-2), as in Figma URLs.
export const FIGMA_FILE = 'https://www.figma.com/design/<fileKey>/<FileName>';

/**
 * @typedef {{
 *   key: string,              // short id, used by FIGMA_NODE_OVERRIDE
 *   name: string,             // Eyes test name; -g "{name}" selects it
 *   node: string,             // Figma node id, dash form
 *   url: string,              // fixture page, relative to BASE_URL
 *   block?: string,           // fragment: CSS selector of a component's root on that page (cut out, shown alone)
 *   wrap?: string,            // fragment: ancestor markup its selectors need; {} marks the slot
 *   ready?: string,           // selector that exists once the page (or the app it mounts) has rendered
 * }} Screen
 */

/** @type {Screen[]} */
export const FIGMA_SCREENS = [
  // A whole page.
  { key: 'home', name: 'Figma — Home page', node: '10-2', url: '/', ready: 'main' },
  // A component cut out of a rendered page and shown alone with the page's stylesheets (a server-rendered
  // block or partial with no story of its own).
  {
    key: 'card', name: 'Figma — Card', node: '20-5', url: '/fixtures/cards/',
    block: '.card-list .card', wrap: '<main class="card-list">{}</main>',
  },
  // A page that mounts a front-end app: wait for the app, not the page load.
  { key: 'product', name: 'Figma — Product page', node: '30-7', url: '/products/fixture/', ready: '#app .product-title' },
];

// FIGMA_NODE_OVERRIDE="start=146-285,teaser=…" scores a screen against another node (the "Proposed"
// frame of a review page) instead of the real frame. The test name gets " · override" so it gets its
// own Eyes baseline and can never touch the real frame's.
for (const pair of (process.env.FIGMA_NODE_OVERRIDE ?? '').split(',').filter(Boolean)) {
  const [key, node] = pair.split('=');
  const screen = FIGMA_SCREENS.find((s) => s.key === key);
  if (!screen || !/^\d+-\d+$/.test(node ?? '')) {
    throw new Error(`FIGMA_NODE_OVERRIDE: bad entry "${pair}" (want <key>=<id-with-dash>, keys: ${FIGMA_SCREENS.map((s) => s.key).join(', ')})`);
  }
  screen.node = node;
  screen.name += ' · override'; // no regex characters, so -g "{name}" still selects it
}
