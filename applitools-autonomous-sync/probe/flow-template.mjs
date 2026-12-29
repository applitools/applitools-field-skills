// flow-template.mjs — starter spec for the element probe (see PROBE.md). Copy it next to your specs, then:
//   0. node "<skill>/scripts/find-init-flow.mjs" <app id>: if the app already has an init flow, call that one and drop the
//      function below (skip step 2 and the first create in step 3)
//   1. rename z_app_init_javascript everywhere to z_<2-4 letter app code>_init_javascript (SKILL.md §6); fill in <start url>, <login steps> and the "<text>" targets
//   2. node "<skill>/probe/embed.mjs" <this spec>          fills the library step from probe-lib.js
//   3. create the flow first, then the test that calls it (SKILL.md §4b and §6):
//        node "$S" <app id> <spec> --create --flow z_app_init_javascript --name z_app_init_javascript --open <start url> --apply
//        node "$S" <app id> <spec> --create --test 'element probe' --name "<test name>" --apply
// Each block ends with a full-page checkpoint. After a find the image shows the highlighted element(s) AND the
// on-page table of locators (say / xpath / css), so the run result is the report; after a dry-click or hover it
// shows the element that was reached (the table stays closed). Clear before the next block.
import { test } from '@applitools/eyes-playwright/fixture';

test('element probe (eyes.run)', async ({ page, eyes }) => {
  await page.goto('<start url>');
  // <login steps>, then open the screen to inspect
  await z_app_init_javascript({ eyes }); // flow: z_app_init_javascript

  // find: every visible element whose label contains the text, numbered, no click
  await eyes.run('set probe = "<text>"');
  await eyes.run(`execute javascript find_element({probe})`);
  await eyes.run('Verify that {js-result} starts with "matches="');
  await eyes.check('Probe: <text>', { fully: true, matchLevel: 'Strict' });
  await eyes.run(`execute javascript clear_highlights()`);

  // dry-click: which element does this click wording land on? (the click is swallowed, nothing changes)
  await eyes.run(`execute javascript block_next_click()`);
  await eyes.run('click the "<text>" text');
  await eyes.run(`execute javascript what_was_clicked()`);
  await eyes.run('Verify that {js-result} starts with "clicked=<"');
  await eyes.check('Dry-click: <text>', { fully: true, matchLevel: 'Strict' });
  await eyes.run(`execute javascript clear_highlights()`);

  // hover: which element does this hover wording land on? (passive, lights it up live)
  await eyes.run(`execute javascript watch_hover()`);
  await eyes.run('Hover over the "<text>" text');
  await eyes.check('Hover: live <text>', { fully: true, matchLevel: 'Strict' });
  await eyes.run(`execute javascript what_was_hovered()`);
  await eyes.run('Verify that {js-result} starts with "hovered=<"');
  await eyes.check('Hover: seen <text>', { fully: true, matchLevel: 'Strict' });
  await eyes.run(`execute javascript clear_highlights()`);
});

// ---- Reusable flows ----

// Init: the probe library (window.__ap, plus plain names such as find_element) as a before-each-step pre-step.
// Autonomous re-runs it before every later step of the calling test, so it is there on every page, also after a
// full page load. Call it once, right after login. Rename it everywhere (function, flow tag, --flow, --name).
async function z_app_init_javascript({ eyes }) {
  await eyes.run(`before each step execute javascript
// probe library: load once
(function () {
})()`);
}
