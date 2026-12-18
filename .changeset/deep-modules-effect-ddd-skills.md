---
"@fveracoechea/operator": minor
---

Bring the `deep-modules`, `tanstack-tools`, `react-best-practices` and `my-opinions` skills up to the module conventions the jarvis rebuild settled.
`deep-modules` gains the `effect.md` and `domain-driven-design.md` topics, and its topics now teach one-parameter functions with named `Input` and `Result` types, private `schemas.ts` and `errors.ts` re-exported from the entry, tagged expected failures, and `src/lib` files that own nothing.
A feature's groups are now `selectors`, `queryOptions`, `mutationOptions` and `formOptions`, each starting as a file and becoming a folder on its second file, and a read names another feature's write in `meta.staleOn`.
`tanstack-tools` teaches the feature's form options, a zod or Effect boundary Schema, `mutationKey` on every mutation and `meta.staleOn`.
The glossary is now `GLOSSARY.md`, and `CODE_STYLE.md` routes each coding task to its skill or doc.
