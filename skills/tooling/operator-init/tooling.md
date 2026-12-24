# Configure Bun's local checks

## Choose the runtime

Prefer Bun 1.5 or newer for the runtime, package manager and built-in checks.
Compare the installed version with the project's pins.
Propose a migration if the lockfile, package manager or runtime differs.
Preserve workspace boundaries and package-manager-specific overrides.
Use `bun test` where compatible with the suite; retain framework runners and required build steps.

## Pin the shared configs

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

## Adapt the references

Drop the `.template` suffix when creating project files.

- [tsconfig.json](references/tsconfig.json): start with strict checking. Keep framework presets, JSX, paths, project references and library emit settings. Add runtime declarations such as `@types/bun` where used.
- [oxlint.config.ts](references/oxlint.config.ts.template): keep the shared rules and merge `jsPlugins` without duplicates. Apply accepted overrides last. Match `settings.operator` to nonstandard `applicationRoots`, `moduleRoots` and `aliases`. Enable stack-specific plugins only where used. For a CLI, allow console output at its entry points.
- [oxfmt.config.ts](references/oxfmt.config.ts.template): merge ignores and overrides. For Tailwind projects, inherit the shared sorting settings by removing `sortTailwindcss: false`.

Keep dependencies, generated output and vendored code out of both checks.
For a monorepo, share common settings at the root and retain package overrides.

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

Compare coverage with the old commands before removing any dependency or config.
Keep standalone tools where a plugin such as `effecttsgo`, a rule, type resolution or a framework check requires them.
Substitute the verified project command for that step and keep the other built-ins.
