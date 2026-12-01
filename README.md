# Applitools field skills

Claude Code skills for Applitools Eyes and Autonomous, built by Applitools field engineers.

**Field-developed: this is not an official Applitools product.** Applitools support does not cover it, and it comes
with no warranty. Read a skill's README before you use it.

## Skills

| Skill | Version | Use it when |
|---|---|---|
| [applitools-autonomous-sync](applitools-autonomous-sync/) | 0.1.0 | Use when asked to import, port, copy, or convert an Applitools Autonomous test (custom flow, NLP steps, a URL-list test of pages, an autonomous.applitools.com editor URL or test id) into Playwright code, eyes.run() sentences, or a repo spec file — or to sync, resync, diff, or update an existing port after the Autonomous test was edited (stale spec, drift, "what changed"), or to list which Autonomous tests exist or are already ported — or to push a spec (or a test plan turned into a spec) to Autonomous as a NEW test, or to port, create or call reusable flows ("run a test from a test", call program steps). |

## Install

### As a Claude Code plugin

```
/plugin marketplace add applitools/applitools-field-skills
/plugin install applitools-autonomous-sync@applitools-field-skills
```

Install only the skills you want. `/plugin marketplace update applitools-field-skills` picks up new versions.

### From a zip

Each skill has its own GitHub release (tag `<skill>-vX.Y.Z`) with that skill's zip. Unzip it into your
project's `.claude/skills/` folder (or `~/.claude/skills/` for every project); you get
`.claude/skills/<skill>/`. A skill with a `package-lock.json` needs `npm install` run once inside its folder.
