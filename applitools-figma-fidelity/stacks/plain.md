# Stack `plain`: static HTML and CSS (the default; loaded by SKILL.md once per run)

The core runbook is written for this stack, so this file adds nothing to it. It is the stack when the
profile pins `stack: plain`, the request names it, or detection (`start.md`, Inputs) finds no other stack.

- **Surfaces:** pages (a route at the frame's width) and, when the profile lists them, component stories.
- **Source mapping:** a DOM node's rule is in the stylesheets and pages the edit scope names; `grep -n` its
  selectors there.
- **Rebuild:** none, unless the profile names a build step; a page served from the working tree shows an
  edit on the next run.
- **Pinning:** nothing beyond the profile's settings.
- **Never:** only the core's list.

A site built with a framework (React, Vue, a static site generator) but no CMS also runs as `plain`: the
profile's edit scope, serve and build steps carry the difference. A stack that needs more (content from a
CMS, experiments, server-rendered blocks) gets its own `stacks/<name>.md`, like `optimizely.md`.
