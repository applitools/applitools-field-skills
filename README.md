# Applitools field skills

Claude Code skills for Applitools Eyes and Autonomous, built by Applitools field engineers.

**Field-developed: this is not an official Applitools product.** Applitools support does not cover it, and it comes
with no warranty. Read a skill's README before you use it.

## Skills

| Skill | Version | Use it when |
|---|---|---|
| [applitools-autonomous-sync](applitools-autonomous-sync/) | 0.3.1 | Use when asked to import, port, copy, or convert an Applitools Autonomous test (custom flow, NLP steps, a URL-list test of pages, an autonomous.applitools.com editor URL or test id) into Playwright code, eyes.run() sentences, or a repo spec file — or to sync, resync, diff, or update an existing port after the Autonomous test was edited (stale spec, drift, "what changed"), or to list which Autonomous tests exist or are already ported — or to push a spec (or a test plan turned into a spec) to Autonomous as a NEW test, or to port, create or call reusable flows ("run a test from a test", call program steps) — or to find a hard-to-target element in Autonomous without clicking it, or prove which element a click or hover wording lands on (element probe, dry-click, hover probe) — or to run a saved test in Autonomous and report that run's result ("run it in Autonomous", "did it pass", a results URL or run id) — or to set up or check the setup in a folder (API key, "check my Autonomous setup"). |
| [applitools-figma-fidelity](applitools-figma-fidelity/) | 0.1.0 | Use when Figma designs and the coded UI (live pages or component stories) differ and need to be brought back into agreement, when an Applitools Eyes test that uses a Figma frame as its baseline is Unresolved, or when asked to find, measure, validate, fix, auto heal or report Figma-vs-code design drift ("auto heal figma", "heal the figma drift") with the Applitools Eyes MCP and the Figma MCP, in either direction (code conforms to Figma, or Figma conforms to code). Works on any web stack, including an Optimizely site (CMS 12 / Commerce on PaaS or DXP, CMS 11, or SaaS CMS with a headless frontend; Razor views and blocks, Vue or React apps, SCSS): "does our Optimizely site still match Figma", "heal the Razor block drift". |
| [applitools-figma-test](applitools-figma-test/) | 0.1.0 | Use when asked to create Playwright tests that compare a live site or app to its Figma design with Applitools Eyes, given a Figma file URL (not individual screens) — "test my site against Figma", "set up Figma baselines", "add a Figma check for these pages". Writes one self-contained spec that pulls each frame from Figma at run time (no exported images, no upload step). For fixing the drift a run finds, use applitools-figma-fidelity. |

## Guides

- [Creating Autonomous tests with Claude Code, no repo needed](applitools-autonomous-sync/docs/AUTONOMOUS_WITHOUT_A_REPO.md) (applitools-autonomous-sync)

## Install

### As a Claude Code plugin

```
/plugin marketplace add applitools/applitools-field-skills
/plugin install applitools-autonomous-sync@applitools-field-skills
/plugin install applitools-figma-fidelity@applitools-field-skills
/plugin install applitools-figma-test@applitools-field-skills
```

Install only the skills you want. `/plugin marketplace update applitools-field-skills` picks up new versions.

### From a zip

Each skill has its own GitHub release (tag `<skill>-vX.Y.Z`) with that skill's zip. Unzip it into your
project's `.claude/skills/` folder (or `~/.claude/skills/` for every project); you get
`.claude/skills/<skill>/`. A skill with a `package-lock.json` needs `npm install` run once inside its folder.
