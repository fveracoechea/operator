# Operator reference for coding agents

> Operator ships a Bun CLI, skills, agent policies, shared lint and format settings, and GitHub review workflows.

Use [AGENTS.md](AGENTS.md) for repository instructions and [CODE_STYLE.md](CODE_STYLE.md) to find the skill for the code you are changing.
Use this reference for setup, entry points, and behavior a command's help does not explain.

## Work on Operator

Use the version in [`.bun-version`](.bun-version) and install dependencies with `bun install --frozen-lockfile`.
Run `bun run verify` for typechecking, both lint passes and the format check.
Run `bun run test` separately. To narrow the run, pass a test file path after `test`.
See [`package.json`](package.json) for all scripts and [`bunfig.toml`](bunfig.toml) for the repository's checks.

| Change                                | Where to start                                                                                                                                                                                                                                |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CLI command                           | [`src/bin.ts`](src/bin.ts) handles Claude Code Hooks directly and passes other commands to [`src/cli.ts`](src/cli.ts). Command definitions and docs are in [`src/commands/`](src/commands/).                                                  |
| Workflow or review                    | [`src/workflows/`](src/workflows/) defines Workflows. [`opencode/agents/`](opencode/agents/) holds agent prompts.                                                                                                                             |
| Agent policy or plugin                | [`src/opencode-server.ts`](src/opencode-server.ts) is the OpenCode entry point. [`src/commands/claude-hooks.md`](src/commands/claude-hooks.md) documents the Claude Code entry point. Both use shared code in [`src/modules/`](src/modules/). |
| Lint rule or layout                   | [`src/oxlint.ts`](src/oxlint.ts) enables the shared rules. [`src/oxlint-plugin.ts`](src/oxlint-plugin.ts) registers rules from [`src/modules/lint-rules/`](src/modules/lint-rules/).                                                          |
| Skill or release tooling              | [`tooling/README.md`](tooling/README.md) explains skill sync, release staging and smoke checks.                                                                                                                                               |
| Domain term or architectural decision | Use [`GLOSSARY.md`](GLOSSARY.md) for names and [`docs/adr/`](docs/adr/) for decisions.                                                                                                                                                        |
| Effect API                            | Read [`repos/effect/LLMS.md`](repos/effect/LLMS.md) first. The subtree matches the pinned Effect version.                                                                                                                                     |

`bun run lint:effect` uses the pinned `effect-tsgo` and Oxlint because Bun does not load Effect's diagnostics.
Keep both lint passes. They also differ in how they handle disable directives and unsafe assertions.
For editor diagnostics, use `bun --bun effect-tsgo tsc --lsp --stdio` or `bun --bun effect-tsgo oxlint --lsp -c oxlint.config.effect.ts`.

Record changes to shipped files with `bun run changeset`.
A push to `main` with pending changesets starts the [release workflow](.github/workflows/release.yml).
One version identifies the JSR package, Nix package and Git tag.
See the [release setup](docs/release-setup.md) for publication and smoke checks.

## Project boundaries

- [Ship TypeScript source under Bun](docs/adr/0002-cli-is-bun-only.md). New commands run directly from source without a build step.
- [Keep one root package](docs/adr/0003-one-root-manifest.md). A new command or skill belongs here; a workspace earns its place when there is a second publishable artifact.
- [Keep judgment in agents and side effects in Steps](docs/adr/0015-domain-specific-agents-judge-deterministic-steps-act-and-workflows-run-on-an-embedded-opencode-host.md). A Reviewer can recommend a change; the Workflow decides what runs and what gets posted.

## Edit skills

Add an authored skill at `skills/tooling/<name>/SKILL.md` or `skills/frontend/<name>/SKILL.md`.
Match the frontmatter `name` to the directory name.
Use the portable fields `name`, `description`, `license`, `compatibility` and `metadata` as needed.
For a manual skill, set `disable-model-invocation: true` and state when to invoke it in the body.
Update the category README, run `bun run link:skills` to refresh the committed links in `.claude/skills/` and `.agents/skills/`, then run `bun run lint:skills`.

[`tooling/vendor-sources.ts`](tooling/vendor-sources.ts) owns the upstream refs and allowlists.
To update an upstream skill, change its ref there and regenerate `skills/vendor/` with `bun run sync:skills`.
The next regeneration replaces hand edits.
To take ownership of an upstream skill, remove it from the allowlist and add it to an authored category in the same change.
Each skill has [one home](docs/adr/0006-single-home-not-shadow.md). For release sizing when a Skill Path changes, see [ADR-0009](docs/adr/0009-one-version-for-operator.md).

Use `bun run check:discovery <ref>` to verify that the skills CLI finds every skill at a pushed ref.

## Install on a device

Pick a tag from [GitHub Releases](https://github.com/fveracoechea/operator/releases).
Replace `<version>` with the version number without the leading `v`.
For an Operator 3.x installation, follow the [upgrade guide](docs/upgrading-to-4.md) before replacing it.

### Nix flake

The flake exports a package for `x86_64-linux` and `aarch64-darwin` and includes its own Bun.
Pin the release in `flake.nix`:

```nix
inputs.operator.url = "github:fveracoechea/operator/v<version>";
```

With `inputs` in Home Manager's `extraSpecialArgs`, add the CLI, skills and plugin:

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

To upgrade, change the tag, run `nix flake update operator` and rebuild.
The package also includes the agent files under `share/opencode/agents/`. The plugin registers them on its own.
If OpenCode is already running, [restart its background service after upgrading the plugin](docs/opencode-setup.md#after-upgrading-the-plugin).

### JSR with Bun

Use the Bun version in [`.bun-version`](.bun-version).
Add the JSR scope to `~/.bunfig.toml` or `$XDG_CONFIG_HOME/.bunfig.toml` if you set `XDG_CONFIG_HOME`:

```toml
[install.scopes]
"@jsr" = "https://npm.jsr.io"
```

JSR does not install a CLI launcher. Install the package and write the launcher into Bun's global bin directory:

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

If you set a custom global install directory, set `OPERATOR_PACKAGE` to the installed package before writing the launcher.
Put Bun's global bin directory on `PATH` and run `operator --version`.
Link the skill directories under `$OPERATOR_PACKAGE/skills/` into your agents' skill directories. See the [manual linking example](docs/upgrading-to-4.md#6-replace-the-skills).
For the device-wide OpenCode plugin, put this line in `~/.config/opencode/plugins/operator.ts` and substitute the absolute value of `$OPERATOR_PACKAGE`:

```ts
export {default} from '/absolute/path/to/operator/src/opencode-server.ts'
```

### Connect Claude Code and Herdr

Run `operator claude-hooks list` and copy the hooks you want into `~/.claude/settings.json`.
See [Hook setup and upgrade instructions](src/commands/claude-hooks.md#wire-a-consumer-project) for the `adr-gate` event and matcher.
Run `operator herdr link` once to prepare new Herdr worktrees.
The Herdr plugin copies missing `.env*` files that Git ignores from the controlling checkout and runs `bun install --frozen-lockfile` in worktrees with a `bun.lock`.
Check failures with `herdr plugin log list --plugin operator`. A setup failure does not stop worktree creation.
Use `operator herdr link --replace` to replace a link to an older install.
Claude Code and Herdr need `operator` on `PATH`. The OpenCode workflow tools and Herdr's dependency install need `bun` on `PATH`.

## Set up a consumer project

Use Bun 1.5 or newer for [`@operator-init`](skills/tooling/operator-init/SKILL.md).
Run it in OpenCode with Operator installed. It inspects the project and proposes checks, agent instructions and OpenCode settings.
Review the proposal before confirming. Run it again to check for missing setup.

For ADR authoring, install `domain-modeling` and copy [`docs/adr-guide.md`](docs/adr-guide.md) from the pinned release into the same path in the project.
Link the guide from the project instructions and tell authors to read it after invoking the skill and before writing.
In the Nix package, the guide is under `lib/operator/node_modules/@fveracoechea/operator/docs/adr-guide.md`.

### Migrate unit-testing to testing

Operator moved `skills/tooling/unit-testing/SKILL.md` to `skills/tooling/testing/SKILL.md`. Both Topic Files moved with it.

**Before syncing**, check both agents for a local `testing` skill. Sync overwrites a matching directory even without `.operator-managed`.
To keep your own version, add `testing` to the action's `skip` list. This skips Operator's replacement for both agents.
To keep both, rename your local directory and its frontmatter `name` together and update its callers before installing.

- **Managed project:** Update the `sync-skills` action ref to a release with the rename and rerun the workflow. Review the pull request for `testing` and the removal of managed `unit-testing` copies. Remove `unit-testing` from `skip` if you want sync to prune them.
- **Manual project:** Remove the old Operator copies from `.agents/skills/` and `.claude/skills/`. Run the [copy command](README.md#get-started) with the new tag and `--skill testing` in place of `--skill '*'`. Commit the copies and updated `skills-lock.json`, removing the stale `unit-testing` entry.
- **Device:** [Upgrade Operator](#install-on-a-device) and reapply the configuration that links its skills. For manual links, replace `unit-testing` with a link to the new `skills/tooling/testing/` directory in each location you use: `~/.claude/skills/`, `~/.config/opencode/skills/` or `~/.agents/skills/`.

Replace `/unit-testing` with `/testing` in Code Style and update explicit paths, Reviewer instructions, install filters and ignore lists.
Check that each agent resolves `testing` from the intended source, then run `operator code-style` with the upgraded CLI.

### Copy skills by hand

Use the [README command](README.md#get-started) for a pinned copy.
Use `#` before the Git tag. The `owner/repo@ref` syntax is a skill name filter.
Use `--copy` and one `--agent` flag per agent.
Commit the copies so a fresh clone can use them. A manual install also writes `skills-lock.json`.

### Sync skills in GitHub Actions

Install a GitHub App with Contents and Pull requests read and write access to the consumer repo.
Set the `SYNC_APP_ID` repository variable and the `SYNC_APP_PRIVATE_KEY` repository secret.
Add this as `.github/workflows/operator-skills.yml`:

```yaml
name: Operator skills

on:
  schedule:
    - cron: '0 9 * * 1'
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

Run the workflow once from the Actions tab to open the first pull request.
The action copies skills into `.claude/skills/` and `.agents/skills/` and opens a pull request only when files change.
Exclude both directories from lint and format checks to preserve the copied files.
Use the App token so the pull request can run its checks.
Use `@main` to receive new skills on each run. Pin third-party actions by commit SHA.
If the consumer repo owns a skill of the same name, set `skip: my-skill` in the action's `with` block. Separate multiple names with commas.
`skip` preserves those skills when the action copies or removes files.
See the [action inputs](.github/actions/sync-skills/action.yml) for agent selection, labels and reviewers.

### Shared lint and format config

Set up the `@jsr` scope in the project's `bunfig.toml` as in [JSR with Bun](#jsr-with-bun).
Add `[run]` with `bun = true` so package scripts run the tools under Bun.
Use `bun --bun oxlint` and `bun --bun oxfmt` in commands outside package scripts, such as lint-staged tasks.
Node cannot load the shared TypeScript configs from `node_modules`.

```sh
bun add -d oxlint oxfmt "@fveracoechea/operator@npm:@jsr/fveracoechea__operator@<version>"
```

#### Use the formatter config

Put this in `oxfmt.config.ts`:

```ts
import {defaultIgnorePatterns, oxfmtConfig} from '@fveracoechea/operator/oxfmt'
import {defineConfig} from 'oxfmt'

export default defineConfig({
  ...oxfmtConfig,
  ignorePatterns: [...defaultIgnorePatterns, 'dist'],
})
```

Keep `defaultIgnorePatterns` when adding project exclusions. It skips `.agents/`, `.claude/` and `.husky/`.
The Claude Code `format-on-save` hook uses Bun fmt if the project sets `[fmt]` in `bunfig.toml`. Otherwise it runs oxfmt under Bun.
OpenCode uses its [formatter configuration](docs/opencode-setup.md).

#### Use the lint config

Put this in `oxlint.config.ts`:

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

The shared config enables only `operator/*` rules. See [`src/oxlint.ts`](src/oxlint.ts) for defaults and [`src/oxlint-plugin.ts`](src/oxlint-plugin.ts) for all registered rules, including the opt-in `effect-test-runner`, `no-production-layer-mock` and `no-ci-env`.
Spread `oxlintConfig.rules` and `oxlintConfig.jsPlugins` when overriding those keys. Oxlint cannot resolve a package name in `extends`.
If you set `plugins`, include `unicorn` so `no-abusive-eslint-disable` still runs.
To set rule options, give the severity and the options together, for example `'operator/no-time-zone': ['error', {allowFiles: ['src/lib/format/date.ts']}]`.
`allowFiles` takes project-relative globs. `env-through-schema` defaults to `['**/env.ts', '**/env.*.ts']` and `no-time-zone` defaults to `[]`.
For a gradual move to the comment rules, disable `operator/jsdoc-only` and `operator/one-sentence-jsdoc` in overrides for the folders you have yet to migrate.

#### Configure the project layout

The module lint rules read `settings.operator` in the oxlint config.
Relative paths resolve against `projectRoot`. Unknown keys and invalid values fail the check.
See the [Layout schema](src/modules/lint-rules/schemas.ts) for all keys and defaults and [Operator's `bunfig.toml`](bunfig.toml) for a custom layout.
Set `settings: {operator: {}}` explicitly to enable the default Layout checks in [`operator structure`](src/commands/structure.md#the-layout-rules).
Put the settings in the project's config file. `operator structure` does not follow `extends` to find them.

#### Review oxlint upgrades

Set `reviewed-oxlint-version` in `package.json` to the last version you reviewed.
After a bump, run [`operator lint-rule-changes`](src/commands/lint-rule-changes.md), read the report and update the field.
[`operator lint-drift`](src/commands/lint-drift.md) fails on an unreviewed version and warns when it falls behind.

To check pull requests, use the [`oxlint-drift` action](.github/actions/oxlint-drift/action.yml) after checkout and Bun setup in a `pull_request` workflow.
Grant `contents: read` and `pull-requests: write` and pass `${{ secrets.GITHUB_TOKEN }}` as `token`.
Pass `anthropic-api-key` to include the rule changes in the report. Without it, the action reports the drift reasons.
The action runs the CLI from its own checkout and reads `bun.lock` and `package.json` as data.
On fork pull requests the job reports drift in the log because it has no write token.
Set `minor-drift-threshold` to change when the action warns. The default is five minor versions.

## Use the CLI and OpenCode tools

Use `operator --help`, `operator <command> --help` or `operator workflow <name> --help` for arguments and flags.
From this checkout, run `bun run ./src/bin.ts --help`. With a local JSR install, run `bun node_modules/@fveracoechea/operator/src/bin.ts --help`.
Use the [command docs](src/commands/) for exit codes and configuration.
The CLI does not install or update skills.

### The OpenCode plugin

The plugin supports OpenCode 2 and adds agents, workflow tools and policies.
Load one copy per session. Use the device file, the project shim below or a package entry in `opencode.json`.
For a project shim, install Operator as a dev dependency and add `.opencode/plugins/operator.ts`:

```ts
export {default} from '@fveracoechea/operator/opencode'
```

Use a package entry to pass `options.disable`. Configure OpenCode's package registry for the `@jsr` scope and pin a version:

```json
{
  "plugins": [
    {
      "package": "@jsr/fveracoechea__operator@<version>",
      "options": {"disable": ["block-prettier"]}
    }
  ]
}
```

An invalid `disable` value leaves all policies enabled and logs a warning.
`format-on-save` is accepted for compatibility and has no effect in OpenCode.
Use the [OpenCode formatter entry](docs/opencode-setup.md#the-whole-opencodejson) to format edits. Formatter failures go to the OpenCode log.
Reload OpenCode after changing how the plugin is loaded if the tools do not appear.

| Policy              | Behavior                                                                                                                                        |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `block-prettier`    | Rejects Prettier commands.                                                                                                                      |
| `bun-only`          | Rejects npm, npx, pnpm, pnpx, yarn and corepack.                                                                                                |
| `bun-run-test`      | Rejects bare `bun test` when the project has a `test` script.                                                                                   |
| `no-co-authored-by` | Rejects commits with a `Co-authored-by` trailer.                                                                                                |
| `adr-gate`          | Requires `domain-modeling` to succeed before editing `docs/adr/`. The OpenCode grant stays with the session until deletion or service shutdown. |
| `structure`         | Reports structure findings for files an edit changed.                                                                                           |
| `code-style`        | Reports code style findings for the router or topic an edit changed.                                                                            |

Agents register under the IDs in [`opencode/agents/`](opencode/agents/) and replace agents with matching IDs.
Direct agent runs use the `local` Profile and report in the session without changing the checkout.
User permission rules take precedence.
See [model selection](docs/opencode-setup.md#model-selection) for the running OpenCode service, provider and embedded alternatives.
Update the CLI and plugin together for local agent-backed Workflows.

### Workflow results

Workflow tools run the CLI in a separate process with the `local` Profile.
Read `result.json` in `.operator/runs/<run>/` for completion status and open the report for the details:

| Workflow          | OpenCode tool              | Result                                                                                                                 |
| ----------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `adr-review`      | `operator_adr_review`      | `adr-review.md` has each changed ADR's verdict. Local runs never post and exit 1 on a failure or incomplete review.    |
| `code-review`     | `operator_code_review`     | `review.md` is the draft. `publish_review` requires approval for each call before it posts a pull request review.      |
| `comment-cleanup` | `operator_comment_cleanup` | Read `flags.md` and inspect `patch.diff` before applying it. The tool returns the patch without touching the checkout. |
| `rule-changes`    | `operator_rule_changes`    | `rule-changes.md` lists changes after the reviewed version through the installed version.                              |

## Review in GitHub Actions

Use [the review setup guide](docs/agent-review.md) and the caller examples in [`agent-review.yml`](.github/workflows/agent-review.yml) and [`agent-review-post.yml`](.github/workflows/agent-review-post.yml).
Enable "Dismiss stale pull request approvals when new commits are pushed" in the consumer repository.
The plan waits for the required checks on the head commit and selects the reviewers. Only the post job writes to the pull request.
Code chooses the review event. A blocker or surviving mutant requests changes. Approval requires approval settings and an eligible author.
Round five with a blocker still open stops the rounds and asks a person to take over.

Use [`adr-review.yml`](.github/workflows/adr-review.yml) for the ADR caller and [`adr-review-poster.yml`](.github/workflows/adr-review-poster.yml) for posting.
It checks changes under `docs/adr/` against the `domain-modeling` skill and the ADR guide from the trusted Operator installation.
The direct `adr-critic` agent uses the same installed guidance.
Pin the Operator version outside the change under review so the project's copy of the guide cannot change the review rules.
Reinstall the pinned version if the workflow reports missing guidance.
The review job reads the diff with a read-only token. The poster replays the step records and has the write token.
A blocking finding or incomplete run fails the check and posts a comment. A passing run goes to the job summary and clears any previous failure comment with an update.
Fork and Dependabot pull requests skip the review because they do not have the required secrets.
