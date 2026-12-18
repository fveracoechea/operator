---
"@fveracoechea/operator": major
---

Align the `@fveracoechea/oxlint-plugin-deep-modules` rules with the file-first feature groups. This is a breaking change for consumers of the lint package.
A feature exposes `selectors`, `queryOptions`, `mutationOptions` and `formOptions` under those exact names, and each group starts as `selectors.ts`, `query-options.ts` or `form-options.ts` beside its entry before it becomes `selectors/main.ts`, `query-options/main.ts` or `form-options/main.ts`.

Breaking changes:

- `deep-modules/synchronous-selectors` no longer treats a `selector` property as a selector group. Rename it to `selectors`.
- `deep-modules/synchronous-selectors` now checks `selectors.ts` and every file below a `selectors/` folder, and reports a selector with no parameter that returns a function.
- `deep-modules/query-options-owner` now requires each exposed `queryOptions` and `mutationOptions` group to come from the module's own `query-options.ts` or `query-options/main.ts`. An inline object, a single exposed group from another file, a sub-module's object and a package import are now reported; a child folder with another name no longer owns the groups.
- `deep-modules/module-interface` now reports a value an entry re-exports from any file other than its own `schemas.ts`, configured schema entries and `errors.ts`. Type re-exports, including `export type *`, pass.
- The recommended configuration enables the new `deep-modules/form-options-owner` rule, which reports a TanStack Form `formOptions()` call outside the `form-options` group and inline `defaultValues` in `useForm` or `useAppForm`.

`deep-modules/module-imports` now lets the feature's own files, `ui/` included, import its group files by relative path, and lets a sub-module import its ancestors' `errors.ts`.
