---
"@fveracoechea/operator": patch
---

Remove the bundled `bun` skill. `CODE_STYLE.md` now points agents at the `llms.txt` docs for Bun, Oxc, Zod, Drizzle and the Claude Agent SDK instead.
`operator install` removes a `bun` copy that the owned-skills ledger proves unchanged. A modified, unrecorded or linked `bun` copy stops the install with `skill_copy_conflict`; move or delete it, then run `operator install` again.
