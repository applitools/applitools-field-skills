# Stack `optimizely`: an Optimizely site (loaded by SKILL.md once per run)

Not yet run end to end against a real Optimizely site: the rules below were carried over from an earlier
Optimizely variant of this skill and adapted to the current tools. Treat a surprise as a finding.

The method is the core runbook's. Optimizely adds four things it has to handle:
1. **A third side: content.** Figma and code are not the only sources. Editors write the text, the images
   and often the block order in the CMS. A difference that comes from content is reported, never fixed in
   code ("Content, code or Figma").
2. **Things that change the page from outside the repo:** Web Experimentation variations, Feature
   Experimentation flags, visitor-group personalization, consent banners. They are pinned before any run
   ("Pinning"), never masked.
3. **Mixed rendering:** server-rendered Razor views and blocks, with Vue or React apps mounted on some pages
   (often checkout and the product pages). Each gets its own surface ("Surfaces").
4. **Environments:** a local site, Integration, Preproduction, Production. The fix loop needs a site that
   picks up an edit in seconds; anything else runs `mode: propose` ("Environments").

## Discovery: read the codebase first, ask only what it cannot tell you

Run once per profile (or when the profile's §0 looks stale: a stale profile is a finding), before the start
questions. It costs no Eyes credits. Write each finding into the profile's §0 with its **evidence** (file:line
or command output), marked `detected` or `asked`. A detection is a hint until its evidence is named; never
fill a field from a guess. Read each signal with a narrow search (`git ls-files`, `grep -rl`), never a full
file dump.

| # | Question | Where the answer usually is | What it decides |
|---|---|---|---|
| D1 | Which Optimizely platform and version? | `*.csproj` `PackageReference` `EPiServer.CMS` (12.x = CMS 12 on .NET 6+), `EPiServer.Commerce` (Commerce 14); `packages.config` with `EPiServer.CMS.Core` 11.x (CMS 11, .NET Framework, IIS); a `package.json` that talks to Optimizely Graph or a SaaS CMS SDK (headless) | which surfaces exist; how the site runs locally; the settings line's `stack optimizely (detected: <package> <version>)` |
| D2 | Which pages are Razor, and which mount a front-end app? | `Views/**/*.cshtml`, `Views/Shared/DisplayTemplates/**`, view components; `*.vue` / `*.tsx` files with `createApp(` / `createRoot(` and their mount selectors, then the `.cshtml` that contains those ids | the surfaces and which template hosts which app |
| D3 | How is the front end built? | `package.json` scripts (root or a `Frontend` / `ClientResources` folder), `vite.config.*` / `webpack.config.*`, output path under `wwwroot/` | the profile's rebuild step per surface |
| D4 | Are the styles shared between Razor and the apps? | SCSS entry points and their `@use` / `@import` graph; whether the app build imports the same partials | blast radius: a shared fix moves both |
| D5 | Where are the design tokens? | `_variables.scss`, `tokens.*`, `:root { --… }` blocks, a Tailwind config | the token check's token source |
| D6 | Is there Storybook? | `.storybook/main.*` and its framework (`@storybook/vue3-vite`, `@storybook/react-vite`, …) | whether the app surface has stories already |
| D7 | Is there an Eyes harness, and does it use Figma baselines? | `@applitools/eyes-*` in `package.json`, `Eyes.*` NuGet packages; `figmaBaselines` in a spec; its `matchLevel`, `ignoreDisplacements`, `failTestsOnDiff` settings and env knobs | the page and component commands; else "No harness yet" in `references/figma/figma.md` |
| D8 | Is Web Experimentation on the page? | a `cdn.optimizely.com/js/<id>.js` script tag in a layout `.cshtml` or the app shell; a tag manager container can inject it instead, so if the layout loads one, check the rendered page's scripts too | pin it off for every run |
| D9 | Are feature flags in use? | the Feature Experimentation SDK in `package.json` or the `.csproj`; decide/flag calls near the views under test | pin the flag decisions for the run |
| D10 | Is personalization in use? | visitor-group criteria classes, personalized content areas | test as an anonymous first-time visitor |
| D11 | How is copy localized? | `lang/*.xml` or language files, `@Html.Translate("/…")`, `LocalizationService`, language branches in URLs (`/en/`) | what counts as a translation key in use (`structural.md`); which language to test |
| D12 | Can the site run locally, and how? | `Properties/launchSettings.json` (`applicationUrl`), `appsettings.Development.json` connection strings, `docker-compose*.yml` with SQL Server, a README | the base URL and start command; probe it (preflight's base-URL probe, or `curl`) before saying yes |
| D13 | Do `.cshtml` edits apply without a rebuild? | `AddRazorRuntimeCompilation()` in startup, or `dotnet watch` in the README / scripts (CMS 11 on .NET Framework compiles views at runtime already); confirm by editing a view and reloading | loop speed; the rebuild step for Razor edits |
| D14 | Is there output caching or a CDN in front? | output cache attributes or middleware, a CDN host in config | bypass it (an origin URL or a cache-busting query) so a run sees the edit |
| D15 | What does Figma hold? | Figma MCP `get_metadata` on the file's pages: screen frames, and **components / component sets** whose names match blocks or app components | whether a component surface has baselines; the frame table in §1 |

D15 needs the Figma file URL: ask for it in plain words if no doc, config or spec in the repo names it.

### Then ask: only what is still open (first run on a site)

These are profile facts, asked once (main session only) when neither the profile nor discovery answers
them, then written into the profile. A profile that has them asks nothing new; the run's three start
questions (`start.md`) follow unchanged. Use `AskUserQuestion` (at most 4 questions in one call, in this
order, skipping any already answered); free-text facts (a Figma URL, fixture page URLs) go in plain words, in
one message.
1. **Where the tests run** (offer only what discovery found reachable): *Local site* (the fix loop runs);
   *Integration or test environment* (fixes are proposed as a patch; each needs a deploy to verify);
   *Production* (read-only: drift report only).
2. **Which surfaces** (`multiSelect`; offer only the detected ones): *Pages*, *Razor blocks*, *Front-end app
   components* (name the apps found, such as "checkout, product page"). Put the surface Figma has
   components for first. The chosen ones become the surfaces of start question 1.
3. **Fixture content** (plain words): one published page per template under test that holds stable,
   representative content, plus a product and a cart state for each app under test. Offer candidates (the
   start page, a page per page type, a sitemap); the person picks. Without a fixture, that page or block is
   measured once and reported, never fixed: content can change under the loop.
4. **Edit scope** (confirm the proposal): presentation only. Propose `Views/**/*.cshtml` and partials, the
   SCSS / CSS source folders, and the app component files (`.vue` templates and `<style>` blocks, component
   `.tsx` and their styles). Read-only always: C# (controllers, view models, content types, initialization
   modules), Commerce and integration code, app stores and API clients, `appsettings*`, build output under
   `wwwroot/` (edit the source, then rebuild). Until the person confirms it, the run is `mode: propose`.

## Surfaces

| Surface | What is captured | Figma side | Edits land in |
|---|---|---|---|
| **Pages** | a fixture page, whole page, at the frame's width | a screen frame | `.cshtml`, SCSS; app files if the page mounts one |
| **Razor blocks** | one block cut out of a rendered fixture page (below) | a component or component set | the block's view or display template, its SCSS |
| **Front-end app components** | a Storybook story, or the app's route with mocked API data | a component, or a screen frame for a whole app step (cart, payment) | `.vue` / `.tsx` template and styles |

**Razor blocks: cut one out of the real page.** Razor has no clean way to render one block alone, and the
skill never adds code to the site to make it. The harness (`references/figma/harness/`, a `block` + `wrap`
entry in `figma-screens.js`) opens the fixture page, takes the block's root element (`outerHTML`) and renders
it with the site's own stylesheets in a fresh page, wrapped in the ancestors its selectors need (a block
styled as `.content-area .teaser` needs that wrapper). Viewport only, sized to the Figma component; the
fragment limit in `references/figma/figma.md` applies (compare with the block on its page on the first run).
The block's root is usually the wrapper the content area renders around each item: find it in the DOM, never
by an edit-mode attribute (edit mode is never tested). `bypassCSP` in the harness config lets the copied
inline styles load under a nonce-based policy.

**Front-end apps: no live services.** Stories or a mocked route, with fixed data: a product with a long name,
a sale price and variants; a cart with one item, many items, a promo code and an error state. Each state that
has a Figma frame gets one story or one route. Never place an order, never call payment, never log in a real
customer.

## Pinning: hold still what moves

A run means something only if the page renders the same way every run. Pin each of these when discovery
found it, and say in the report how it was pinned (report notes `extra`):
- **Web Experimentation:** `optimizely_disable=true` on every URL under test (harness:
  `FIGMA_URL_PARAMS=optimizely_disable=true`), intended to load the original page with no variations;
  confirm the effect on the before-run rather than trusting the parameter. To check one variation against its
  own Figma frame, force it with `optimizely_x=<variationId>` (`FIGMA_URL_PARAMS=optimizely_x=<id>`; the
  project must allow forced variations) and name the variation in the test name. The experiment's change must
  be absent (or, when forced, present) in the before-run's checkpoint DOM (`dom-r0-<page>.tsv`).
- **Feature flags:** fixed decisions for the run (forced decisions, or a fixed user id and attributes the
  harness sets). Flag state goes in the report.
- **Personalization:** a fresh browser context with no cookies: an anonymous first-time visitor (the
  harness's default).
- **Consent and chat widgets, other third-party overlays:** not in Figma, so pre-set the consent cookie
  (`FIGMA_CONSENT_COOKIE`) or block the widget's script (`FIGMA_BLOCK`), and say so. Never cover them with an
  ignore region.
- **Content:** fixture pages only (question 3). Content edited mid-run changes the starting point: if a
  fixture page's text differs between runs (`dom-<run>-<page>.tsv`), stop and report.
- **Language and market:** one language branch and market per run, from the profile.
- **Time-driven content** (countdowns, "new" badges, prices by date): report it as content-driven; pin it
  only if the harness can fix the clock.

**Preconditions added to `start.md`'s list** (checked before the before-run):
- **The base URL is not production unless the person chose production.** A base URL whose host is the
  site's public domain (from the layout's canonical link, `appsettings` site definitions, or the README)
  while the run is local or integration: stop and ask.
- **Pinning holds**, checked on one fixture page with a quick browser load, not an Eyes run: with Web
  Experimentation on the page, no experiment's change is present under `optimizely_disable=true` (if the
  snippet exposes `window.optimizely`, its state API can list active experiments: a hint, not the check); no
  consent banner or chat overlay is visible; the fixture page shows the content the profile names. Any
  failure: fix the harness setting, or report it and run `mode: propose`.

## Environments

- **Local site** (preferred): the loop runs as written. Razor edits need runtime compilation or
  `dotnet watch` (D13); SCSS and app edits need their build step (D3). Run a build that has a watch mode in
  the background.
- **Integration / test environment:** Eyes can measure it, but an edit only shows after a deploy, so a round
  cannot verify a fix: `mode: propose` (`propose-mode.md`), the patch plus the Eyes evidence behind each
  change, for the team to apply and deploy. Measure again after they deploy.
- **Production:** measure only, `mode: propose`, and say in the report that it ran against production. No
  more runs than the measurement needs.
- **Content that differs between environments** (a fixture page published in one place only) is not drift:
  compare like with like, and name the environment in every session's test name.

## From DOM node to source file (loop step 3)

The digest names the element; this says where its rule lives.
- **Vue scoped styles** show up as `[data-v-<hash>]` attribute selectors: the rule lives in a `.vue` file's
  `<style scoped>` block, not in the site SCSS. Find the component by its root class or a distinctive
  template string; edit the source file, never the built bundle.
- **React / CSS modules** show hashed class names (`Button_primary__a1b2c`): the readable part names the
  module file.
- **Razor markup:** find the view from a distinctive class or text in the element; a block's view is usually
  a partial or display template named after its block type. A class that comes from a content property (an
  editor-chosen style or a CSS-class field) is content-driven, not a code fix.
- **Shared layout** (`_Layout.cshtml`, header and footer partials, a root `site.scss`) is used by every page:
  an edit there is a shared rule (step 5: it goes alone, with the reference runs) and its blast radius is the
  whole site.

## Content, code or Figma (loop step 4)

Before deciding which of Figma or code is wrong, rule out content. A difference is **content-driven** when
the element's text, image, link, order or presence comes from the CMS: a property on the page or block, a
content area's items, an editor-chosen style or CSS class, a personalized or experiment-driven variant, or a
catalog value (product name, price, stock). Check it from the markup (the view prints a property:
`@Model.<Property>`, `@Html.PropertyFor(…)`, an `epi-property` tag helper, or a content area renders the
items) and, if needed, from the page in the CMS, read-only. Content-driven differences are **never fixed in
code and never written to the CMS**: list them under "content differences" (report notes `extra`) with the
property or content-area name, for the content owners. A fixture page whose content no longer represents
the design (an editor added a block) is a fixture problem: report it and ask for another fixture. Layout
around content (the spacing between content-area items, a heading's style whatever its text says) is still
code.

**Translation key in use** (`structural.md`'s evidence (2)): a `@Html.Translate("/…")` or
`LocalizationService` path, or an app i18n key. The key printed by the element itself does not count; a key
referenced by another view, an app or a spec does; the language XML or locale files alone do not, because
every key sits in them.

## Rebuild only what the round touched

`round.mjs` applies the edits, then runs `--cmd`. Put the rebuild for the round's edit type at the front of
`--cmd` (`<rebuild> && <test command>`), and only that one:
- a `.cshtml` edit needs nothing when runtime compilation or `dotnet watch` is on (D13), otherwise a restart;
- an SCSS edit needs the style build;
- a `.vue` / `.tsx` edit needs the app build (or its watcher).
Confirm the edit reached the page (the served CSS or markup carries the new value: `curl` the asset and
`grep` it) before spending an Eyes run on it; a stale bundle looks exactly like a rejected fix (`Fix N` with
nothing moved). Tracked build output under `wwwroot/` that the rebuild regenerates stays out of `--scope`;
name it in the report as rebuilt, never edited. A `--reject` undo puts the source back: rebuild again in the
next call's `--cmd`.

## Facts that mislead (Optimizely)

- **An anti-flicker snippet can hide the page until experiments apply** (by opacity or visibility). Captured
  too early, the page is blank or half-styled. Wait until the body's computed `opacity` is 1 and
  `visibility` is not hidden (the harness does); a plain "visible" wait in Playwright treats `opacity:0` as
  visible.
- **Edit mode is not the site.** The CMS editing view adds wrappers, overlays and `data-epi-*` attributes.
  Test the published view only, logged out.
- **Front-end apps render after the page loads.** A check taken before the app mounts captures an empty
  container: wait for the app's own ready signal (a rendered element, the screen's `ready` selector), never a
  fixed sleep.

## Never (Optimizely)

- Edit, publish or delete content in the CMS; change an experiment, a flag, an audience or a visitor group;
  touch Commerce data (orders, carts of real customers, catalog). The CMS and Optimizely's consoles are
  read-only for this skill.
- Run the fix loop against production, or edit C#, content types, controllers, Commerce or integration code,
  app stores or API clients, or built output under `wwwroot/`.
- Cover an experiment, a consent banner or a widget with an ignore region instead of pinning it.

## Report

Run names stay the core's (`Before (measure only)`, `Fix N`, `Confirm (no edits)`). Add to the report notes
(`extra`, for `tools/report.mjs`): the environment, how each moving part was pinned (experiments, flags,
consent, language and market), the fixture pages, the content differences, and every rebuilt output.
