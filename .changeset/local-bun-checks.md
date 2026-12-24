---
'@fveracoechea/operator': patch
---

Use Bun 1.5 for Operator's local typechecking, linting and formatting, and keep standalone Oxlint for Effect diagnostics.
The Claude Code format-on-save hook uses Bun fmt for projects with a `[fmt]` table in `bunfig.toml`.
