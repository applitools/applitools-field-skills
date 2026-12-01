# Figma MCP quick reference (reference `figma`; loaded on demand by SKILL.md)

**When the MCP is needed.** Reads go through REST (`reference.mjs`, `prechecks.mjs`, `round.mjs`,
`report.mjs`) whenever `FIGMA_ACCESS_TOKEN` is valid; a run with a valid token and no MCP is a full run, not a
degraded one. The MCP is needed only (1) to write to Figma (`direction=figma`, the review page, update in
place), (2) for reads when the token is missing or rejected, and (3) optionally, for variable names that REST
withholds without Enterprise (`prechecks.md`). Never stop a code-direction run because the MCP is missing.

Your file key and frame ids are in the profile.

- **Call order.** `create_session` (file key + a one-line task) before any Figma file tool, reads like
  `get_metadata`, `get_screenshot` and `get_variable_defs` included; reuse the session id. Load `figma:figma-use`
  before the first `use_figma` call. A run with no Figma MCP session reads over REST (above).

- **Node ids.** URLs carry `node-id=123-456`; the MCP and REST want `123:456` (dash → colon).
- **Branch URLs.** `figma.com/design/<fileKey>/branch/<branchKey>/…`: pass the **branchKey** as `fileKey`.
- **`get_screenshot`.** `maxDimension` caps the returned image's longest side, so set it to at least the
  frame width or the image is downscaled. `original_width`/`original_height` report the node's true size:
  compare those, not the image size, with the Eyes baseline (stale-baseline check).
- **Which read tool:**

| Need | Tool |
|---|---|
| Child order, node ids, names, visibility (e.g. is a node the first child of its parent?) | REST `/nodes` (`children` order, `visible`; cached `figma-<page>.json`); `get_metadata` with no token |
| What the node looks like now; a crop that's hard to read in Eyes | REST `/v1/images/<key>?ids=<id>` (`referenceImage` in `reference.mjs`); `get_screenshot` with no token |
| Colour, type and effect tokens (pre-checks) | `prechecks.mjs` (REST); `get_variable_defs` adds names when connected |
| Generated code for a node | `get_design_context`. Load `figma:figma-design-to-code` first; this skill doesn't need it for a fix |
| Exact units, `lineHeightUnit`, `absoluteBoundingBox` | REST `/v1/files/<key>/nodes` (needs `FIGMA_ACCESS_TOKEN`), not the MCP |
| Read back a written font, fill, padding or spacing | a `use_figma` read (or `get_design_context`); `get_metadata` only for id, name, position, size |

- **Writes** go only through `use_figma`, after loading `figma:figma-use`, and only under
  `direction=figma` or for a step-5 code-only element under the write option, in figma-writes.md's write order: protected-node guard, legitimacy, not ambiguous, master and instances,
  log, set, read back by value.
