# Install and configure Operator

Use these instructions to install Operator on a device, copy Skills into a Consumer Project or adopt the shared lint and format configs.
Choose a version from [GitHub Releases](https://github.com/fveracoechea/operator/releases).
Replace `<version>` with the version number without the leading `v`.

## Install on a device

### Nix flake

The [flake](../flake.nix) packages its own Bun.
Pin the release in `flake.nix`:

```nix
inputs.operator.url = "github:fveracoechea/operator/v<version>";
```

With `inputs` in Home Manager's `extraSpecialArgs`, add the CLI, Skills and OpenCode Plugin:

```nix
{ inputs, lib, pkgs, ... }:

let
  operator = inputs.operator.packages.${pkgs.stdenv.hostPlatform.system}.default;
  skills = lib.genAttrs operator.skills (name: "${operator}/share/skills/operator/${name}");
in
{
  home.packages = [ operator ];
  programs.claude-code.skills = skills;
  programs.opencode.skills = skills;
  xdg.configFile."opencode/plugins/operator.ts".source = "${operator}/share/opencode/plugins/operator.ts";
}
```

When updating a pin, change the tag, run `nix flake update operator` and rebuild.
See [OpenCode setup](opencode-setup.md#after-upgrading-the-plugin) if the running service keeps the prior Plugin after an update.

### JSR with Bun

Use the Bun version from [`.bun-version`](../.bun-version) at your release.
Add the JSR scope to `~/.bunfig.toml` or `$XDG_CONFIG_HOME/.bunfig.toml` if you set `XDG_CONFIG_HOME`:

```toml
[install.scopes]
"@jsr" = "https://npm.jsr.io"
```

JSR does not install a CLI launcher.
Install the package and write a launcher into Bun's global bin directory:

```sh
bun add -g --exact "@fveracoechea/operator@npm:@jsr/fveracoechea__operator@<version>"

OPERATOR_BIN="$(bun pm bin -g)"
OPERATOR_PACKAGE="$(dirname "$OPERATOR_BIN")/install/global/node_modules/@fveracoechea/operator"
cat > "$OPERATOR_BIN/operator" <<EOF
#!/bin/sh
exec bun "$OPERATOR_PACKAGE/src/bin.ts" "\$@"
EOF
chmod 755 "$OPERATOR_BIN/operator"
```

If you use a custom global install directory, set `OPERATOR_PACKAGE` to the real package path before writing the launcher.
Put Bun's global bin directory on `PATH` and run `operator --version`.
To install Skills on the device, link their directories under `$OPERATOR_PACKAGE/skills/` into your agent's skill directory.
To load the Plugin on the device or in a project, see [OpenCode setup](opencode-setup.md#1-install-the-plugin).

For Claude Code, follow [the Hook setup](../src/commands/claude-hooks.md).
For Herdr, follow [the worktree setup](../src/commands/herdr.md).

## Set up a Consumer Project

Run [`@operator-init`](../skills/tooling/operator-init/SKILL.md) in the project with Operator installed and review its proposal.
For manual Skill installs, use the [README command](../README.md#get-started) and commit the copied Skills and `skills-lock.json`.
The `#` in `owner/repo#<ref>` selects a Pin; `@` selects a Skill name.

For ADR authoring, install `domain-modeling`, copy [the ADR guide](adr-guide.md) from the pinned release to `docs/adr-guide.md` and link to it from the project instructions.

### Sync Skills in GitHub Actions

Install a GitHub App with read and write access to Contents and Pull requests in the Consumer Project.
Set the `SYNC_APP_ID` repository variable and the `SYNC_APP_PRIVATE_KEY` repository secret.
Add this as `.github/workflows/operator-skills.yml`:

```yaml
name: Operator skills

on:
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: operator-skills

jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      - id: app-token
        uses: actions/create-github-app-token@bcd2ba49218906704ab6c1aa796996da409d3eb1 # v3.2.0
        with:
          app-id: ${{ vars.SYNC_APP_ID }}
          private-key: ${{ secrets.SYNC_APP_PRIVATE_KEY }}
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          token: ${{ steps.app-token.outputs.token }}
      - uses: fveracoechea/operator/.github/actions/sync-skills@main
        with:
          token: ${{ steps.app-token.outputs.token }}
```

Run the workflow from the Actions tab.
It opens a pull request when copies in `.claude/skills/` or `.agents/skills/` change.
Use the App token so the pull request can run checks.
Choose a release tag for controlled updates or `@main` for updates from the default branch.
If the project owns a Skill with the same name, add it to the action's comma-separated `skip` list before syncing.
See [the action inputs](../.github/actions/sync-skills/action.yml) for agent selection, labels and reviewers.

### Shared lint and format config

Set the `@jsr` registry in the project's `bunfig.toml` as in [JSR with Bun](#jsr-with-bun).
Run the tools under Bun so they can load TypeScript configs from `node_modules`.
Set `[run]` with `bun = true` in `bunfig.toml` for package scripts.
Outside scripts, use `bun --bun oxlint` and `bun --bun oxfmt`.

```sh
bun add -d oxlint oxfmt "@fveracoechea/operator@npm:@jsr/fveracoechea__operator@<version>"
```

#### Use the formatter config

```ts
import {defaultIgnorePatterns, oxfmtConfig} from '@fveracoechea/operator/oxfmt'
import {defineConfig} from 'oxfmt'

export default defineConfig({
  ...oxfmtConfig,
  ignorePatterns: [...defaultIgnorePatterns, 'dist'],
})
```

Keep the default ignores when adding project exclusions.
For editor behavior, see [OpenCode's formatter setup](opencode-setup.md#2-turn-on-the-formatter) or [Claude Code Hooks](../src/commands/claude-hooks.md).

#### Use the lint config

```ts
import {oxlintConfig} from '@fveracoechea/operator/oxlint'
import {defineConfig} from 'oxlint'

export default defineConfig({
  ...oxlintConfig,
  ignorePatterns: ['.agents', '.claude', 'dist'],
  rules: {
    ...oxlintConfig.rules,
    complexity: ['error', {max: 14}],
    'func-style': ['error', 'declaration', {allowArrowFunctions: false}],
    'unicorn/no-abusive-eslint-disable': 'error',
  },
})
```

The three built-in rules are project choices.
The shared config enables only `operator/*` rules.
See [the default config](../src/oxlint.ts) and [the full rule registry](../src/oxlint-plugin.ts).
Keep `oxlintConfig.rules` or `oxlintConfig.jsPlugins` when overriding those keys to retain the shared rules and plugin.
If you set `plugins`, keep `unicorn` to run `no-abusive-eslint-disable`.

#### Configure the project layout

Put `settings.operator` in the project's own Oxlint config.
Set `settings: {operator: {}}` to enable the default Layout checks.
Paths resolve against `projectRoot`.
See the [Layout schema](../src/modules/lint-rules/schemas.ts) and the [`operator structure` reference](../src/commands/structure.md) for what the layout controls.

#### Review Oxlint upgrades

Use [`operator lint-rule-changes`](../src/commands/lint-rule-changes.md) to review a version bump and [`operator lint-drift`](../src/commands/lint-drift.md) to check the reviewed version.
For CI, see the [`oxlint-drift` action](../.github/actions/oxlint-drift/action.yml).
