---
"@fveracoechea/operator": major
---

Ship the deep-modules Oxlint plugin inside Operator as `@fveracoechea/operator/oxlint`, and align its rules with the file-first feature groups. Both are breaking changes for consumers of the lint rules.

The standalone `@fveracoechea/oxlint-plugin-deep-modules` package and its `deep-modules-structure` command are retired. To upgrade, install an exact Operator version and `oxlint@1.93.0` as development dependencies, drop `@fveracoechea/oxlint-plugin-deep-modules` and `@oxlint/plugins`, and point the Oxlint configuration at the shipped recommended config:

```json
{
  "extends": ["./node_modules/@fveracoechea/operator/oxlint/recommended.json"]
}
```

A configuration that names the plugin directly uses `{ "name": "deep-modules", "specifier": "@fveracoechea/operator/oxlint" }` in `jsPlugins`, and `normalizeProjectConfig` moves to `@fveracoechea/operator/oxlint/configuration`.
Replace `deep-modules-structure [--config path]` with `operator lint structure [--config path]`. It keeps exit codes 0 for clean, 1 for findings and 2 for invalid usage or configuration, adds `--json`, names its next step, and runs under Bun with no Operator device state.
Oxlint still loads the plugin under Node 22.18+, Node 24.11+ or Bun, so plain `oxlint` works.
Every Operator install now also downloads `@oxlint/plugins` and `@babel/parser`.
A feature exposes `selectors`, `queryOptions`, `mutationOptions` and `formOptions` under those exact names, and each group starts as `selectors.ts`, `query-options.ts` or `form-options.ts` beside its entry before it becomes `selectors/main.ts`, `query-options/main.ts` or `form-options/main.ts`.

Breaking changes:

- `deep-modules/synchronous-selectors` no longer treats a `selector` property as a selector group. Rename it to `selectors`.
- `deep-modules/synchronous-selectors` now checks `selectors.ts` and every file below a `selectors/` folder, and reports a selector with no parameter that returns a function.
- `deep-modules/query-options-owner` now requires each exposed `queryOptions` and `mutationOptions` group to come from the module's own `query-options.ts` or `query-options/main.ts`. An inline object, a single exposed group from another file, a sub-module's object and a package import are now reported; a child folder with another name no longer owns the groups.
- `deep-modules/module-interface` now reports a value an entry re-exports from any file other than its own `schemas.ts`, configured schema entries and `errors.ts`. Type re-exports, including `export type *`, pass.
- The recommended configuration enables the new `deep-modules/form-options-owner` rule, which reports a TanStack Form `formOptions()` call outside the `form-options` group and inline `defaultValues` in `useForm` or `useAppForm`.

`deep-modules/module-imports` now lets the feature's own files, `ui/` included, import its group files by relative path, and lets a sub-module import its ancestors' `errors.ts`.
