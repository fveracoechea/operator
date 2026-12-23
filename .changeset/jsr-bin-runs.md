---
'@fveracoechea/operator': patch
---

Fix the JSR install: `bun node_modules/@fveracoechea/operator/src/bin.ts` exited 1 on 4.0.0 with `Cannot find package 'npm:effect@4.1.0'`, and so did every Workflow the OpenCode Plugin started and every `operator mutate` run.
JSR left the bin, the CLI and the mutation-testing child outside its rewrite of `npm:` specifiers, since no `jsr.json` export reached them. They are exports now, so their imports resolve from `node_modules` and their packages, such as `@effect/platform-bun` and `@stryker-mutator/core`, install with Operator.
