# Configure OpenCode

## Resolve the Operator plugin once

Inspect the device's OpenCode config directory (normally `~/.config/opencode`), inherited configs and the project's `opencode.json(c)` and `.opencode/`.
Check both `plugins` entries and plugin files, including symlinks.
Prefer an existing device registration and preserve its policy options.
If both scopes register Operator, propose removing the redundant project registration after comparing options.
If the device setup is unreadable, report the uncertainty before adding a second copy.

Only when neither scope loads Operator, propose `.opencode/plugins/operator.ts` backed by the local package:

```ts
export {default} from '@fveracoechea/operator/opencode'
```

## Match the project formatter

The plugin applies policies. OpenCode runs the formatter separately.
Reuse equivalent inherited settings or merge the following into the effective project config.
Preserve JSONC comments, unrelated settings and any explicit opt-outs.

```json
{
  "$schema": "https://opencode.ai/config.json",
  "formatter": {
    "oxfmt": {
      "command": ["bun", "fmt", "--no-script", "$FILE"],
      "extensions": [
        ".ts",
        ".tsx",
        ".mts",
        ".cts",
        ".js",
        ".jsx",
        ".mjs",
        ".cjs",
        ".json",
        ".jsonc",
        ".css",
        ".md"
      ]
    }
  }
}
```

Match extensions to the project's supported files.
Keep the `oxfmt` key so this command replaces OpenCode's built-in Oxfmt entry.
If the project retains standalone Oxfmt, use `["bun", "--bun", "oxfmt", "--no-error-on-unmatched-pattern", "$FILE"]`.
Test the command from the project root with the absolute path of a setup file you changed.
On a no-change run, use check mode instead.
Distinguish a working command from confirmed plugin loading: look for Operator workflow tools in the project session and report when this cannot be verified.

## Keep language servers separate

Use `bun check` and `bun lint` for local CLI and CI verification. Both are CLI-only.
Keep the tools the editor uses: TypeScript for the TypeScript language server, Oxlint and its config for Oxlint LSP, and `@effect/tsgo` where the editor uses the Effect-patched TypeScript server.
Preserve working `lsp` entries. Leave CI config unchanged unless the user asks to wire the verification script into CI.
