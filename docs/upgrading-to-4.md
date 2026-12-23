# Upgrading to Operator 4.0.0

Operator 4.0.0 replaces the whole tool.
The SuperAgent and WorkerAgent CLI leaves, with its device state, its Herdr pane events and its skill installer.
In its place come Workflows on an embedded OpenCode host, Domain-specific Agents, Policies that the Claude Code Hooks and the OpenCode Plugin both apply, the `structure`, `code-style` and `mutate` Commands, and the `operator/*` Oxlint rules.

4.0.0 reads no old state and migrates none, so nothing old is removed for you.
This page lists what to remove by hand on a device that ran an older Operator, and what to set up in its place.
Each step names the files it touches, so read each one before you delete it.
The paths assume the XDG defaults: read `$XDG_CONFIG_HOME` for `~/.config` and `$XDG_STATE_HOME` for `~/.local/state` when you set them.

## Checklist

1. [Finish the old work](#1-finish-the-old-work) before you install.
2. [Install 4.0.0](#2-install-400) with Nix or from JSR.
3. [Relink the Herdr plugin](#3-relink-the-herdr-plugin) with `operator herdr link --replace`, and unlink `operator.wake`.
4. [Replace the Claude Code hooks](#4-replace-the-claude-code-hooks).
5. [Replace the OpenCode plugin and add the formatter](#5-replace-the-opencode-plugin-and-add-the-formatter).
6. [Replace the skills](#6-replace-the-skills).
7. [Remove the old state](#7-remove-the-old-state).
8. [Update each project's lint and format config](#8-update-each-project).

## What leaves

- The Commands `source`, `next`, `dispatch`, `ask`, `report`, `pr`, `commit`, `project`, `config`, `host`, `install`, `ready`, `claude hook`, `opencode hook`, `herdr install` and `lint structure`, and every `--json` envelope.
  `operator --help` lists what 4.0.0 has: `claude-hooks`, `code-style`, `herdr`, `lint-drift`, `lint-rule-changes`, `mutate`, `structure` and `workflow`.
- The device database, settings, project records, backups, commit candidates and Herdr manifest under `~/.config/operator/` and `~/.local/state/operator/`.
- The global launcher that `operator install launcher` wrote, and the install from a repository commit.
- The `super-agent`, `worker-agent` and `performance-highlights` skills, and the install of upstream skills with the `skills` CLI.
  4.0.0 ships its skills in its own package, Matt Pocock's skills and `unslop` included.
- The Herdr plugins `operator`, for pane events, and `operator.wake`.
- The OpenCode plugin file in `~/.config/opencode/plugins/operator.ts`, with its turn-end guard, and the `operator claude hook` groups in `~/.claude/settings.json`.
- The `deep-modules/*` Oxlint rule ids, the `recommended.json` config and `settings["deep-modules"]`.

## 1. Finish the old work

4.0.0 has no `next`, `dispatch` or `report`, and cannot read a source, an assignment or a worker.
Finish, merge or reset the work the old release runs before you install, and close its WorkerAgent panes and worktrees.
Branches, worktrees and pull requests are plain git and GitHub, so they stay usable without Operator.

## 2. Install 4.0.0

Install with the method you used before.
Bun 1.4.0 or later is required, except with Nix, which brings its own Bun.

### Nix flake

Pin the release tag in your `flake.nix`, then run `nix flake update operator`:

```nix
inputs.operator.url = "github:fveracoechea/operator/v4.0.0";
```

The package holds `bin/operator`, `share/skills/operator/<name>` for each skill, `share/opencode/agents/<name>.md` for each agent, and `share/opencode/plugins/operator.ts`, the OpenCode Plugin.
`passthru.skills` lists the skill names.
Steps 4 to 6 change your Home Manager configuration, so make those edits before you rebuild.

### JSR with Bun

Keep the `@jsr` scope in your global `bunfig.toml`, `$XDG_CONFIG_HOME/.bunfig.toml` when `XDG_CONFIG_HOME` is set, `~/.bunfig.toml` otherwise:

```toml
[install.scopes]
"@jsr" = "https://npm.jsr.io"
```

Install the release:

```sh
bun add -g --exact "@fveracoechea/operator@npm:@jsr/fveracoechea__operator@4.0.0"
```

JSR's package has no `bin`, and 4.0.0 has no `install launcher`, so write the `operator` command yourself.
It replaces the old launcher, which sits at the same path:

```sh
OPERATOR_PACKAGE="$(dirname "$(bun pm bin -g)")/install/global/node_modules/@fveracoechea/operator"
cat > "$(bun pm bin -g)/operator" <<EOF
#!/bin/sh
exec bun "$OPERATOR_PACKAGE/src/bin.ts" "\$@"
EOF
chmod 755 "$(bun pm bin -g)/operator"
```

`bun pm bin -g` is `~/.bun/bin` unless `BUN_INSTALL` moves it.
If `$OPERATOR_PACKAGE/src/bin.ts` does not exist, find the package with `bun pm ls -g`.

### Check the install

```sh
operator --version
```

It prints `4.0.0`.
Herdr, Claude Code and OpenCode run the `operator` on their `PATH`, so check it there too.

## 3. Relink the Herdr plugin

The old release linked the Herdr plugin `operator` from `~/.local/state/operator/herdr-plugin`.
Its manifest runs `operator herdr event --json` on pane events, and 4.0.0 exits 1 on that flag, so every hook fails until you relink.
The 4.0.0 plugin keeps the `operator` id and has one hook: on `worktree.created`, it copies the env files git ignores into the new worktree and runs `bun install --frozen-lockfile` there.

```sh
operator herdr link --replace
```

Without `--replace`, `link` sees the old link from another folder, leaves it in place and exits 1.
The new link points into the installed release, so link again after an upgrade only when the release notes say the manifest changed.

Unlink the old wake plugin while Herdr runs, because `herdr plugin unlink` needs a running server:

```sh
herdr plugin unlink operator.wake
herdr plugin list
```

The list shows `operator` once, linked from the 4.0.0 package, and no `operator.wake`.

## 4. Replace the Claude Code hooks

The old `operator install --claude` added two hook groups to `~/.claude/settings.json`, each with the command `operator claude hook`: a `PreToolUse` group on `Bash` with `"if": "Bash(git *)"`, and a `Stop` group.
On a Nix install, your Home Manager `programs.claude-code.settings.hooks` held the same two groups.
4.0.0 has no `claude hook` Command, so remove both groups by hand.

The 4.0.0 Hooks are `block-prettier`, `bun-only`, `bun-run-test`, `no-co-authored-by`, `adr-gate`, `format-on-save`, `structure` and `code-style`.
`no-co-authored-by` replaces the old commit guard.
The old turn-end guard has no successor.
List each Hook with the `settings.json` fragment that wires it:

```sh
operator claude-hooks list
```

Each fragment runs `bunx @fveracoechea/operator@4.0.0 claude-hooks <hook>`.
`bunx` resolves that name only from a registry that serves `@fveracoechea/operator` under it, and JSR does not, so write `operator claude-hooks <hook>` in place of the `bunx` launcher.
Add the fragments you want to `~/.claude/settings.json`, or to `programs.claude-code.settings.hooks` on Nix.

## 5. Replace the OpenCode plugin and add the formatter

The old `operator install --opencode` wrote `~/.config/opencode/plugins/operator.ts`, which ran `operator opencode hook`.
Delete that file.
On a Nix install, also remove the `xdg.configFile."opencode/plugins/operator.ts"` entry that linked the old one, or point it at the new package.

The 4.0.0 Plugin applies the Policies, `block-prettier`, `bun-only`, `bun-run-test`, `no-co-authored-by`, `adr-gate`, `structure` and `code-style`, and adds the Domain-specific Agents and one tool per Workflow.
Load it from the same path:

- **Nix.** Link `${operator}/share/opencode/plugins/operator.ts` to `opencode/plugins/operator.ts` under `xdg.configFile`, as the README's Home Manager example does.
- **JSR.** Write a one-line file that loads the installed package, with `OPERATOR_PACKAGE` set as in step 2:

  ```sh
  echo "export {default} from '$OPERATOR_PACKAGE/src/opencode-server.ts'" > ~/.config/opencode/plugins/operator.ts
  ```

The Plugin supports OpenCode 2 only.
It does not format, so add OpenCode's own `formatter` entry to `~/.config/opencode/opencode.json`, or to a project's `opencode.json`:

```json
{
  "formatter": {
    "oxfmt": {
      "command": [
        "bun",
        "--bun",
        "oxfmt",
        "--no-error-on-unmatched-pattern",
        "$FILE"
      ]
    }
  }
}
```

[`docs/opencode-setup.md`](opencode-setup.md) lists the `extensions` to set, and says why the entry runs oxfmt under Bun.
The Domain-specific Agents run on your Claude subscription through OpenCode's Claude Agent provider, so connect it once, as [Claude Agent](opencode-setup.md#claude-agent) says.

The old release also asked for an OpenCode primary agent named `worker`.
4.0.0 starts no WorkerAgent, so remove that agent if nothing else uses it.

## 6. Replace the skills

The old `operator install` copied Operator's skills into `~/.claude/skills/<name>` and `~/.config/opencode/skills/<name>`, and installed upstream skills with the `skills` CLI into `~/.claude/skills/` and `~/.agents/skills/`.
On Nix, Home Manager linked Operator's skills into the same folders from `operator.skills`.

Remove these copies, in each of the three folders:

- `super-agent`, `worker-agent` and `performance-highlights`, which 4.0.0 drops.
- Every skill 4.0.0 now ships, so a copy does not shadow the release or block a Home Manager link of the same name.
  On Nix, `passthru.skills` lists them; on JSR, list the skill folders of the package:

  ```sh
  ls -d "$OPERATOR_PACKAGE"/skills/tooling/*/ "$OPERATOR_PACKAGE"/skills/frontend/*/ "$OPERATOR_PACKAGE"/skills/vendor/*/*/ | xargs -n1 basename
  ```

`show-me` from `humanlayer/skills` is no longer installed for you.
Keep it, or remove it, as you like.

Then link the 4.0.0 skills:

- **Nix.** Keep `ownedSkills = lib.genAttrs operator.skills (name: "${operator}/share/skills/operator/${name}")` in `programs.claude-code.skills` and `programs.opencode.skills`, then rebuild. The list now holds the vendored skills too.
- **JSR.** Link each skill folder of the package into `~/.claude/skills/` and `~/.config/opencode/skills/`:

  ```sh
  mkdir -p ~/.claude/skills ~/.config/opencode/skills
  for skill in "$OPERATOR_PACKAGE"/skills/tooling/*/ "$OPERATOR_PACKAGE"/skills/frontend/*/ "$OPERATOR_PACKAGE"/skills/vendor/*/*/; do
    ln -sfn "${skill%/}" ~/.claude/skills/"$(basename "$skill")"
    ln -sfn "${skill%/}" ~/.config/opencode/skills/"$(basename "$skill")"
  done
  ```

## 7. Remove the old state

4.0.0 never reads these, so remove them when you no longer want the records:

- `~/.config/operator/`: the old settings, `config.json` and `config.schema.json`.
- `~/.local/state/operator/`: the device database `operator.sqlite`, `backups/`, `projects/`, `config/`, `commit-candidates/`, `owned-skills.json`, `owned-skills-lock.sqlite` and `herdr-plugin/`, the old Herdr manifest.
  Remove `herdr-plugin/` only after step 3, because Herdr still links the old plugin from there until then.
  The 4.0.0 `adr-gate` Hook writes its session markers in `~/.local/state/operator/adr-gate/`, so keep that one folder, or remove the whole directory before you wire the Hooks and let the Hook create it again.
- On a JSR install, the old global package goes when step 2 installs the new one over it. On a source install, remove the old package with `bun remove -g @fveracoechea/operator` before step 2.

Then check that nothing still runs the old release:

```sh
herdr plugin list
grep -n "operator claude hook" ~/.claude/settings.json
grep -n "opencode hook" ~/.config/opencode/plugins/operator.ts
```

`herdr plugin list` shows the 4.0.0 link, and both `grep` commands print nothing.

## 8. Update each project

### Install the package

A project that used the old Oxlint plugin installed it from JSR, and installs 4.0.0 the same way:

```sh
bun add -d --exact "@fveracoechea/operator@npm:@jsr/fveracoechea__operator@4.0.0"
```

The project's `bunfig.toml` or `.npmrc` maps `@jsr` to `https://npm.jsr.io`, as `bunx jsr add` wrote it.

### Oxlint

`@fveracoechea/operator/oxlint` is now a TypeScript config to spread, not a plugin with a `recommended.json`.
Its rules are `operator/<rule>`, the layout settings are `settings.operator`, and `deep-modules/module-imports` is now `operator/module-entry-imports`.
Delete the `extends` entry for `./node_modules/@fveracoechea/operator/oxlint/recommended.json`, the `deep-modules` plugin from `jsPlugins`, and every `deep-modules/*` rule and disable comment, then spread the config in `oxlint.config.ts`:

```ts
// oxlint.config.ts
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

The shared config holds only the `operator/*` rules, so paste the three built-in rules to keep them.
Keep `unicorn/no-abusive-eslint-disable` above all: a disable that names no rule turns off every rule in its range, the `operator/*` rules too.
oxlint must run under Bun to load the TypeScript config: set `[run] bun = true` in `bunfig.toml`, and run `bun --bun oxlint` in a lint-staged task.

The config turns on more rules than the old plugin had, among them the comment rules `operator/jsdoc-only` and `operator/one-sentence-jsdoc`, so expect new failures.
The README section [Use the lint config](../README.md#use-the-lint-config) lists each rule, its options and the `settings.operator` keys, and `operator workflow comment-cleanup --paths <folder>` sweeps a folder for the comment rules.
`operator structure` replaces `operator lint structure`, and reads the same `settings.operator` Layout.

### Formatter

Operator now exports an oxfmt config too.
The README section [Use the formatter config](../README.md#use-the-formatter-config) has the setup.
