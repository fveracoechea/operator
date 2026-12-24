# Configure Bun's local checks

## Choose the runtime

Prefer Bun 1.5 or newer for the runtime, package manager and built-in checks.
Compare the installed version with the project's pins.
Propose a migration if the lockfile, package manager or runtime differs.
Preserve workspace boundaries and package-manager-specific overrides.
Use `bun test` where compatible with the suite; retain framework runners and required build steps.

## Inspect existing checks

For each existing tool, read its Bun migration guide and run the matching diagnostic before proposing changes:

- [ESLint](https://bun.com/docs/guides/lint/migrate-from-eslint.md) or [oxlint](https://bun.com/docs/guides/lint/migrate-from-oxlint.md): `bun lint --no-script --doctor`.
- [Prettier](https://bun.com/docs/guides/format/migrate-from-prettier.md) or [oxfmt](https://bun.com/docs/guides/format/migrate-from-oxfmt.md): `bun fmt --no-script --doctor`.

The guides cover running existing configs. For Bun's built-ins, migrate the settings into `bunfig.toml` too.
Flag any plugin, rule or file type that still needs its original config or package.

## Pin Operator

Use the project's existing compatible Operator dependency.
Otherwise resolve a stable version from `https://npm.jsr.io/@jsr%2ffveracoechea__operator` and propose that exact version.
The global CLI does not provide project imports.
For Bun, merge this scope into `bunfig.toml`:

```toml
[install.scopes]
"@jsr" = "https://npm.jsr.io"
```

Replace `<version>` before running:

```sh
bun add -d --exact "@fveracoechea/operator@npm:@jsr/fveracoechea__operator@<version>"
```

Pin new dependencies exactly and update the owning lockfile.
If the user keeps a different package manager, use its JSR scope and alias support.

## Configure TypeScript and Bun

Start with [tsconfig.json](references/tsconfig.json) for strict checking.
Keep framework presets, JSX, paths, project references and library emit settings. Add runtime declarations such as `@types/bun` where used.

Merge the following defaults into the project's `bunfig.toml` alongside its existing tables.
Share common settings at the workspace root and retain package-specific overrides.

```toml
[lint]
typeAware = true
plugins = ["@fveracoechea/operator/oxlint-plugin"]
ignorePatterns = [".agents/", ".claude/", "dist/", "coverage/"]

[lint.categories]
correctness = "error"

[lint.rules]
"eqeqeq" = "error"
"no-console" = "error"
"prefer-const" = "error"
"@typescript-eslint/no-explicit-any" = "error"
"@typescript-eslint/no-floating-promises" = "error"
"@typescript-eslint/no-misused-promises" = "error"
"@typescript-eslint/switch-exhaustiveness-check" = "error"

[fmt]
ignorePatterns = [".agents/", ".claude/", ".husky/", "dist/", "coverage/"]
```

Use the pinned package's exports as data when writing TOML:

- [Lint](https://bun.com/docs/lint.md): add every `oxlintConfig.rules` entry from `@fveracoechea/operator/oxlint` to `[lint.rules]`. Loading the plugin alone enables no rules. Set nonstandard `applicationRoots`, `moduleRoots` and `aliases` under `[lint.settings.operator]`. Use `[[lint.overrides]]` for exceptions such as CLI entry points that print to the console.
- [Format](https://bun.com/docs/format.md): translate `oxfmtConfig` from `@fveracoechea/operator/oxfmt` into `[fmt]`, including import sorting. Include `sortTailwindcss` only for Tailwind projects. Use `[[fmt.overrides]]` for file-specific options.

Merge project ignores for generated and vendored files into both lists. Apply approved project overrides last.
Check the [bunfig reference](https://bun.com/docs/runtime/bunfig.md) for option names and pattern syntax.

## Standalone fallback

Only for a check that requires standalone oxlint or oxfmt, adapt [oxlint.config.ts](references/oxlint.config.ts.template) or [oxfmt.config.ts](references/oxfmt.config.ts.template) instead of its Bun table.
Drop the `.template` suffix, merge existing plugins and overrides, and remove `sortTailwindcss: false` for Tailwind projects.

## Wire verification

Merge these checks into `package.json` without replacing other verification tasks:

```json
{
  "scripts": {
    "typecheck": "bun check --no-script",
    "lint": "bun lint --no-script --type-aware",
    "fmt:check": "bun fmt --no-script --check",
    "verify": "bun run --parallel --no-exit-on-error typecheck lint fmt:check"
  }
}
```

`--no-script` selects Bun's built-ins even when a same-named package script exists.
Use `bun check --no-script -p <path>` for each TypeScript project the root check misses.
Keep verification read-only. Format only setup files you changed with `bun fmt --no-script <paths>`.

Compare `bun lint --no-script --print-config <file>` and `bun fmt --no-script --check` on representative files with the old checks.
Verify the migrated settings work without the superseded configs before removing them or their dependencies.
Keep standalone tools where a plugin such as `effecttsgo`, a rule, type resolution or a framework check requires them.
Substitute the verified project command for that step and keep the other built-ins.
