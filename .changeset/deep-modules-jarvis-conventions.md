---
"@fveracoechea/operator": minor
---

Ship the deep-modules Oxlint plugin inside Operator as `@fveracoechea/operator/oxlint`, with its rules aligned to the file-first feature groups.

To use it, install an exact Operator version and `oxlint@1.93.0` as development dependencies, and point the Oxlint configuration at the shipped recommended config:

```json
{
  "extends": ["./node_modules/@fveracoechea/operator/oxlint/recommended.json"]
}
```

A configuration that names the plugin directly uses `{ "name": "deep-modules", "specifier": "@fveracoechea/operator/oxlint" }` in `jsPlugins`, and `normalizeProjectConfig` comes from `@fveracoechea/operator/oxlint/configuration`.
Oxlint loads the plugin under Node 22.18+, Node 24.11+ or Bun, so plain `oxlint` works.
`operator lint structure [--config path] [--json]` checks missing module entries, missing entry tests and misplaced production files. It runs under Bun with no Operator device state, and exits 0 for clean, 1 for findings and 2 for invalid usage or configuration.
Every Operator install now also downloads `@oxlint/plugins` and `@babel/parser`.

The rules follow these conventions:

- A feature exposes `selectors`, `queryOptions`, `mutationOptions` and `formOptions` under those exact names, and each group starts as `selectors.ts`, `query-options.ts` or `form-options.ts` beside its entry before it becomes `selectors/main.ts`, `query-options/main.ts` or `form-options/main.ts`.
- `deep-modules/synchronous-selectors` checks `selectors.ts` and every file below a `selectors/` folder, and reports a selector with no parameter that returns a function.
- `deep-modules/query-options-owner` requires each exposed `queryOptions` and `mutationOptions` group to come from the module's own `query-options.ts` or `query-options/main.ts`.
- `deep-modules/module-interface` reports a value an entry re-exports from any file other than its own `schemas.ts`, configured schema entries and `errors.ts`. Type re-exports, including `export type *`, pass.
- `deep-modules/form-options-owner` reports a TanStack Form `formOptions()` call outside the `form-options` group and inline `defaultValues` in `useForm` or `useAppForm`.
- `deep-modules/module-imports` lets the feature's own files, `ui/` included, import its group files by relative path, and lets a sub-module import its ancestors' `errors.ts`.
