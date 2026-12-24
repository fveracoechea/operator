# Operator

Operator is Francisco's personal agent tooling, for every project he writes code in.
It ships one curated set of skills, the `operator` CLI with its Workflows and Domain-specific Agents, the Policies that Claude Code Hooks and an OpenCode Plugin apply, shared oxfmt and oxlint configs, and reusable review workflows for GitHub.
The prose and the rules are maintained once, here, instead of once per repo.

<img width="1600" height="689" alt="An operator at a bank of monitors in The Matrix" src="https://github.com/user-attachments/assets/800655fa-8603-47d5-9f2e-6cf0b56dcad6" />

The name comes from _The Matrix_, where an operator stays aboard the ship, loads programs, and guides the crew inside the Matrix.
Operator plays a similar role for coding agents: it gives them shared skills and rules and coordinates workflows such as code review.

Coming from Operator 3.x? Read [Upgrading to Operator 4.0.0](docs/upgrading-to-4.md) first: 4.0.0 replaces the whole tool, and the old device setup has to be removed by hand.

## Install operator on your device

Operator ships one release two ways: the Nix flake and JSR.
Bun 1.4.0 or later is required, except with Nix, which brings its own Bun.

### Nix flake

The flake supports `x86_64-linux` and `aarch64-darwin`, and pins Bun.
It exports a package, not a Home Manager module.
Pin a release tag in your `flake.nix`:

```nix
inputs.operator.url = "github:fveracoechea/operator/v<version>";
```

The package holds `bin/operator`, `share/skills/operator/<name>` for each skill, `share/opencode/agents/<name>.md` for each agent, and `share/opencode/plugins/operator.ts`, the OpenCode Plugin.
`passthru.skills` lists the skill names.
Link them from your Home Manager configuration, with `inputs` in its `extraSpecialArgs`:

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

Run `nix flake update operator` and rebuild to move to a new release.

### JSR with Bun

Bun installs JSR packages from JSR's npm registry, under the `@jsr` scope.
Add the scope to your global `bunfig.toml`, `$XDG_CONFIG_HOME/.bunfig.toml` when `XDG_CONFIG_HOME` is set, `~/.bunfig.toml` otherwise:

```toml
[install.scopes]
"@jsr" = "https://npm.jsr.io"
```

```sh
bun add -g --exact "@fveracoechea/operator@npm:@jsr/fveracoechea__operator@<version>"
```

JSR's package has no `bin`, so write the `operator` command yourself (ADR-0022):

```sh
OPERATOR_PACKAGE="$(dirname "$(bun pm bin -g)")/install/global/node_modules/@fveracoechea/operator"
cat > "$(bun pm bin -g)/operator" <<EOF
#!/bin/sh
exec bun "$OPERATOR_PACKAGE/src/bin.ts" "\$@"
EOF
chmod 755 "$(bun pm bin -g)/operator"
```

Link the skills from `$OPERATOR_PACKAGE/skills/` and the Plugin as [the upgrade doc](docs/upgrading-to-4.md#6-replace-the-skills) shows.

### Wire the agents

- **Claude Code.** `operator claude-hooks list` prints each Hook with its `settings.json` fragment, which runs `operator claude-hooks <hook>` through the `operator` on your PATH.
  See [Hook setup and upgrade instructions](src/commands/claude-hooks.md#wire-a-consumer-project) for the `adr-gate` event and matcher changes.
- **OpenCode.** The Plugin file above loads the Policies, the agents and the Workflow tools. Add the `formatter` entry from [docs/opencode-setup.md](docs/opencode-setup.md), because the Plugin does not format.
- **Herdr.** Run `operator herdr link` once. See [The Herdr plugin](#the-herdr-plugin).

`bun`, and the `operator` command, must be on the `PATH` of your shells and of Herdr.

For ADR authoring in a Consumer Project, install `domain-modeling` and copy `docs/adr-guide.md` from the pinned Operator release into the same path in your project.
Link the guide from your project instructions and tell authors to read it after invoking the Skill, before writing.
The guide is at `docs/adr-guide.md` in the JSR package, or `lib/operator/node_modules/@fveracoechea/operator/docs/adr-guide.md` inside the Nix package.

## Initialize a TypeScript project

With Bun 1.5 or newer and Operator's CLI and skills on your device, open a scaffolded or existing project in OpenCode and type `@operator-init`.
The [skill](skills/tooling/operator-init/SKILL.md) proposes local checks, OpenCode settings and agent instructions.
Review the proposed migrations, then confirm once to apply and verify them.
Run it again to check for missing setup without rewriting working configuration.

## Get the skills into your project

### The normal path: subscribe, and let operator open a pull request

Add one workflow to your repo.

```yaml
# .github/workflows/operator-skills.yml
name: Operator skills

on:
  schedule:
    - cron: '0 9 * * 1' # Monday morning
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

      - uses: actions/checkout@9c091bb21b7c1c1d1991bb908d89e4e9dddfe3e0 # v7.0.0
        with:
          token: ${{ steps.app-token.outputs.token }}

      - uses: fveracoechea/operator/.github/actions/sync-skills@main
        with:
          token: ${{ steps.app-token.outputs.token }}
```

That is the whole surface.
The action copies the skills into your repo, commits them on the `chore/operator-skills` branch, and opens a pull request.
It opens nothing on a week where no skill changed.

The token comes from a GitHub App, not from `GITHUB_TOKEN`.
A pull request that `GITHUB_TOKEN` opens triggers no `pull_request` workflow, so it would have no checks to merge on.

You need no token for operator itself, because the repository is public.

The `@main` at the end is correct, and not a mistake.
Operator tags never move, so a pinned tag would copy the same bytes every week forever.
The pull request is the review, and the review is the pin.

The SHAs on the `checkout` and `create-github-app-token` lines are deliberate too, and the comment beside each is only a comment.
Third-party actions are pinned by commit SHA, because a tag is a name its owner can move (ADR-0007).

Three one-time steps in your repo:

1. Install a GitHub App that you own on your repo, with the repository permissions Contents read and write and Pull requests read and write. Set the repository variable `SYNC_APP_ID` to its App ID, and the repository secret `SYNC_APP_PRIVATE_KEY` to a private key of it.
2. Tell your formatter and linter to skip `.claude/**` and `.agents/**`. A formatter that rewrites the copied prose fights the action on every run. The [shared oxfmt config](#use-the-formatter-config) does this for you.
3. Commit the two skill directories. They are copies, so your repo owns them and a fresh clone works with no install step.

To pull an update right now, run the workflow by hand from the Actions tab.
There is no local script to run, so there is only one code path to keep correct.

#### Keep your own copy of a skill

A repo that holds the canonical copy of a skill operator also publishes names it in `skip`.

```yaml
- uses: fveracoechea/operator/.github/actions/sync-skills@main
  with:
    token: ${{ steps.app-token.outputs.token }}
    skip: my-skill
```

Comma separated, for more than one.
The run neither copies over that path nor sweeps it away, whatever operator publishes and whatever is on disk under it.
Every other skill syncs as usual.

Without it the weekly run writes a copy of the last published release over the repo's own skill, and reports it as a routine update.

### Install by hand

For a one-off, or for a repo that does not want the workflow:

```sh
bunx skills add fveracoechea/operator#v4.0.0 \
  --skill '*' --agent claude-code --agent opencode --copy -y
```

Pick the newest `v*` tag from the [releases page](https://github.com/fveracoechea/operator/releases) in place of `v4.0.0`.

Three parts of that command are load bearing:

- **`#` before the tag.** The `owner/repo@ref` form is a skill-name filter, not a pin. It falls back to the default branch with no error and no warning.
- **`--copy`.** The skills land as files your repo owns, so the diff is reviewable and a fresh clone works in CI.
- **One `--agent` flag per agent.** A comma-separated list is rejected as an invalid agent name.

A hand install writes a `skills-lock.json`, and `skills update` prunes nothing in CI.
The subscription workflow above is the maintained path.

## What is in this repo

```
skills/
  vendor/              upstream skills, generated, never hand-edited
  tooling/             Operator's skills for the tools a repo is built with
  frontend/            Operator's skills for the libraries the apps are built on
src/                   the `operator` binary (src/bin.ts, which runs a Hook alone and hands the rest to src/cli.ts) and its Commands, the oxfmt and oxlint configs and the oxlint plugin a consumer project imports, and in src/modules/ the policies Claude Code and OpenCode both apply
opencode/agents/       the Domain-specific Agents, one agent file each
tooling/               the scripts that keep skills/ correct
docs/adr/              why the repo is shaped this way
```

A skill is a directory holding a `SKILL.md`.
Its canonical location is `skills/<category>/<name>/`, and that is the only place a skill is a source of truth.
Each category has a `README.md` that lists what is in it.

`skills/vendor/**` is generated.
`bun run sync:skills` deletes each source directory and writes it again from a pinned upstream ref, so a hand edit there is lost on the next run.
The durable change is a change to `tooling/vendor-sources.ts`.
The `Vendor sync` workflow runs `sync:skills` on a weekday schedule and opens a pull request whenever the regenerated tree differs from the committed one, so a source pinned to a moving ref arrives as a review rather than as something to remember to check.

Operator uses its own skills through committed symlinks in `.claude/skills/` and `.agents/skills/`.
The prose is stored once, and a fresh clone has working agents with no setup step.

## Add or change a skill

**A new Operator skill.**
Create `skills/tooling/<name>/SKILL.md` or `skills/frontend/<name>/SKILL.md`.
The frontmatter `name` must equal the directory name, because opencode requires it.
Prefer the five portable frontmatter fields: `name`, `description`, `license`, `compatibility`, and `metadata`.
For a manual skill, also set `disable-model-invocation: true` and repeat the invocation condition in the body.
Then run `bun run link:skills`, add a line to the category `README.md`, and add a changeset.

**A change to an upstream skill.**
There is exactly one way: drop the name from the allowlist in `tooling/vendor-sources.ts`, and author a skill of that name under `tooling/` or `frontend/`.
Every skill has exactly one home, so the two copies never coexist.
This moves the skill's published path, which every consumer project reads as a deletion, so it ships as a major skills release.
See [ADR-0006](docs/adr/0006-single-home-not-shadow.md).

**A newer upstream.**
Change `ref` in `tooling/vendor-sources.ts` and run `bun run sync:skills`.
Read the diff: the same ref plus the same allowlist always gives the same tree, so anything that moved is a real upstream change.

## Use the formatter config

Operator exports its oxfmt settings, so a project sets them once and gets the same output as every other repo.
Install Operator from JSR as a development dependency, with the `@jsr` scope in the project's `bunfig.toml` as [the JSR install](#jsr-with-bun) shows:

```sh
bun add -d oxfmt "@fveracoechea/operator@npm:@jsr/fveracoechea__operator@<version>"
```

```ts
// oxfmt.config.ts
import {defaultIgnorePatterns, oxfmtConfig} from '@fveracoechea/operator/oxfmt'
import {defineConfig} from 'oxfmt'

export default defineConfig({
  ...oxfmtConfig,
  ignorePatterns: [...defaultIgnorePatterns, 'dist'],
})
```

Spread the config and override what the project needs.
`defaultIgnorePatterns` already skips `.agents/`, `.claude/` and `.husky/`, which is the step above that stops the formatter fighting the skills sync.
Spread it into your own list rather than replacing it, so a new default reaches you on the next bump.

The module is TypeScript, and oxfmt must run under Bun to load it (ADR-0011).
The `oxfmt` binary starts with a `node` shebang, and Node refuses to strip types from a file in `node_modules`, so under Node the config fails to load.
Run it the way the [lint config](#use-the-lint-config) says: `[run] bun = true` in `bunfig.toml` for package scripts, and `bun --bun oxfmt` in a lint-staged task.
The `format-on-save` Hook runs Oxfmt under Bun, or Bun fmt when the project sets `[fmt]` in `bunfig.toml`.
In OpenCode, the `formatter` entry in [docs/opencode-setup.md](docs/opencode-setup.md) does.

## Use the lint config

Operator exports its oxlint rules too.
A project spreads them into its own `oxlint.config.ts`, and its own rules win.
The shared config holds only the `operator/*` rules, with no built-in or Effect rule, so the project picks those itself (ADR-0010).

```sh
bun add -d oxlint "@fveracoechea/operator@npm:@jsr/fveracoechea__operator@<version>"
```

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

The three built-in rules above are the ones every project of mine turns on, and Operator's own `bunfig.toml` uses the same settings.
Keep `unicorn/no-abusive-eslint-disable` above all: a disable that names no rule turns off every rule, the `operator/*` rules too.

Spread `rules` as well as the config, or the project's `rules` replace the shared ones.
The same holds for `jsPlugins` in a project that loads plugins of its own.
oxlint does not resolve a package name in `extends`, so the spread is the whole mechanism.

The config turns these on, the module rules first.
Each rule comes from the operator oxlint plugin, `@fveracoechea/operator/oxlint-plugin`, which the config lists in `jsPlugins`, and each message ends with the skill topic that explains the fix.

| Rule                                  | What it holds                                                                                                                                                                      |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `operator/form-options-owner`         | TanStack Form's `formOptions()` and a form's `defaultValues` live in the feature's `form-options.ts`, or `form-options/main.ts` once the group has a second file.                  |
| `operator/module-entry-imports`       | A module or a sub-module is imported through its entry files only, a sub-module reads only its ancestors' `schemas.ts` and `errors.ts`, and a child's entry belongs to its parent. |
| `operator/module-interface`           | A module's entry exports one named interface, a plain object or a `Context.Service` class, with constants, types and re-exports from `schemas.ts` and `errors.ts` beside it.       |
| `operator/lib-imports`                | A library file imports only the library and packages, types included.                                                                                                              |
| `operator/public-collaborator-mocks`  | A module mock replaces only another module's public entry, from a test file or a listed `testScopes` folder.                                                                       |
| `operator/query-options-owner`        | `queryOptions` and `mutationOptions` on a module's interface come from its own `query-options.ts` or `query-options/main.ts`.                                                      |
| `operator/synchronous-selectors`      | A selector in `selectors.ts` or a `selectors/` folder is synchronous, and one that returns a function takes a parameter.                                                           |
| `operator/provide-at-entry`           | No `Effect.provide`, `Effect.provideContext` or `Effect.run*` under the module and Workflow roots, and no `Effect.provideContext` outside the library's `effect-operations.ts`.    |
| `operator/caller-imports`             | A module never imports a caller, a caller never imports another, and only the listed `workflowCallers` import a Workflow.                                                          |
| `operator/module-qualified-names`     | An error tag in a module's `errors.ts` starts with the module's class name, such as `Git.GitFailed`, and a service key in `main.ts` is `<package>/modules/<module>/<Class>`.       |
| `operator/no-client-module-entry`     | No `main.client` module entry, because it fails the SSR build.                                                                                                                     |
| `operator/no-inline-object-type`      | An object type in a `*Shape` method or a named function's parameter is a named interface, such as `MergeBaseInput`. No autofix.                                                    |
| `operator/no-parameter-destructuring` | A named function, an object-literal method and an `Effect.fn` body name their parameter and destructure it in the body. Inline callbacks are exempt. `--fix` moves the pattern.    |
| `operator/no-route-import-in-module`  | A module never imports a route.                                                                                                                                                    |
| `operator/no-server-functions-in-ui`  | A `.tsx` file never imports a `$functions` file's values.                                                                                                                          |
| `operator/no-service-make`            | A `Context.Service` class takes no `make` option, and no Layer is built over `this.make`.                                                                                          |
| `operator/disable-reason`             | A comment that turns off a `operator/*` rule gives its reason after `--`. A disable of this rule that covers its own line, a block or a `disable-line`, is not reported (#202).    |
| `operator/env-through-schema`         | Configuration is read through the app's env schema. `import.meta.env.DEV` and `.SSR` stay direct.                                                                                  |
| `operator/named-select`               | A `select` takes a named selector, not an inline function.                                                                                                                         |
| `operator/named-effect`               | An inline callback to React's `useEffect` is a named function expression.                                                                                                          |
| `operator/suspending-query`           | `useQuery` and `useInfiniteQuery` need an inline disable that gives the reason.                                                                                                    |
| `operator/query-client-methods`       | `ensureQueryData` and the `prefetch*` methods become `queryClient.query` and `infiniteQuery`.                                                                                      |
| `operator/no-dom-expect-in-wait-for`  | No `expect` inside `waitFor` receives a DOM node.                                                                                                                                  |
| `operator/no-time-zone`               | A date formatter takes no `timeZone`, outside the files a project lists.                                                                                                           |
| `operator/jsdoc-only`                 | A comment is a JSDoc block directly above a top-level function, constant, class, type or interface, or a directive that a tool reads.                                              |
| `operator/one-sentence-jsdoc`         | A JSDoc description is one sentence with no blank line, and has no tag except `@see`, `@deprecated`, knip's tags and the directive tags. `@param` and `@returns` fail.             |

A project that has not moved a folder to the comment rules yet turns `operator/jsdoc-only` and `operator/one-sentence-jsdoc` off there with an override, and turns them back on one folder at a time.

The plugin also has opt-in rules for Effect and CI.

| Rule                                | What it holds                                                                                        |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `operator/effect-test-runner`       | A test file runs no `Effect.run*` and builds no `ManagedRuntime`, and goes through `EffectTest.run`. |
| `operator/no-production-layer-mock` | Keep partial `Layer.mock` adapters in tests and dedicated test fixtures.                             |
| `operator/no-ci-env`                | A `GITHUB_*` variable is read only in the files that `allowFiles` lists.                             |

`unicorn/no-abusive-eslint-disable` runs only with oxlint's `unicorn` plugin, which is on by default.
A project that sets `plugins` keeps `unicorn` in the list, or the rule does not run, and oxlint gives no warning.

oxlint's own `typescript/no-deprecated` would report the deprecated `QueryClient` methods, but only with type-aware linting on, so `operator/query-client-methods` reads the call instead.

A project sets its own options on the rules that take them:

| Rule                          | Option       | Default                        |
| ----------------------------- | ------------ | ------------------------------ |
| `operator/env-through-schema` | `allowFiles` | `['**/env.ts', '**/env.*.ts']` |
| `operator/no-time-zone`       | `allowFiles` | `[]`                           |

`allowFiles` takes globs relative to the project root.
Options replace the rule's whole setting, so name the severity too: `'operator/no-time-zone': ['error', {allowFiles: ['src/lib/format/date.ts']}]`.

The module rules read the project's Layout from `settings.operator` in its oxlint config.
Paths are relative to `projectRoot`, and an unknown or invalid key fails the lint run.

| Key                  | Holds                                                               | Default                                                        |
| -------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------- |
| `projectRoot`        | the folder the other paths start from                               | `'.'`                                                          |
| `applicationRoots`   | the code that ships                                                 | `['src']`                                                      |
| `moduleRoots`        | the folders that hold modules                                       | `['src/modules']`, or `[modulesRoot]` when that is set         |
| `modulesRoot`        | the one module root, from before `moduleRoots`                      | none                                                           |
| `routesRoot`         | the routes, which no module imports                                 | `'src/routes'`                                                 |
| `libraryRoots`       | the ownerless library                                               | `['src/lib']`                                                  |
| `toolingRoots`       | what only the repo runs                                             | `['tooling']`                                                  |
| `callerRoots`        | the callers, such as Commands, Hooks and Workflows                  | `[]`                                                           |
| `workflowRoots`      | the Workflows                                                       | `[]`                                                           |
| `workflowCallers`    | the entry files that may import a Workflow                          | `[]`                                                           |
| `aliases`            | import aliases and the folder each reaches                          | `{'@/': 'src/'}`                                               |
| `objectEntries`      | the entry files that hold a module's interface                      | `['main.ts', 'main.server.ts', 'main.tsx', 'main.server.tsx']` |
| `schemaEntries`      | the Schema entry files                                              | `['schemas.ts', 'schemas.generated.ts']`                       |
| `frameworkEntries`   | the framework's entry files                                         | `['$functions.ts']`                                            |
| `selectorSubmodules` | the names of selector files and folders                             | `['selectors']`                                                |
| `exclusions`         | folders that no module rule reads, such as assets or generated code | `[]`                                                           |
| `environmentEntries` | files any test may mock                                             | `[]`                                                           |
| `testScopes`         | shared test setup folders, each mapped to the module it tests       | `{}`                                                           |
| `allowedFiles`       | files that may sit outside every module and root                    | TanStack Start's own files, as `structure.md` lists            |
| `capabilities`       | the module folders that are capabilities, not glossary terms        | `[]`                                                           |

A project on the default layout sets nothing for the rules, and `settings: {operator: {}}` turns on the Layout rules of [`operator structure`](src/commands/structure.md).
Operator's own `[lint.settings.operator]` in `bunfig.toml` sets its module, library, caller, Workflow and tooling roots, its package exports as `allowedFiles`, and its capabilities.

The module is TypeScript, and oxlint must run under Bun to load it (ADR-0010).
The `oxlint` binary starts with a `node` shebang, and Node refuses to strip types from a file in `node_modules`, so under Node the config fails to load.
`[run] bun = true` in `bunfig.toml` runs a package script's binaries under Bun, so `bun run lint` is safe.
A command that a hook runs, such as a lint-staged task, reaches Node when the machine has one, so name the runtime there:

```json
"lint-staged": {
  "*.{ts,tsx}": ["bun --bun oxlint --fix", "bun --bun oxfmt"]
}
```

## Keep oxlint reviewed

oxlint ships new rules most weeks.
Operator holds two Commands and one composite action that make each bump a bump somebody read.

A project records the oxlint version whose rule changes it last reviewed as a field of its `package.json`, and two package scripts wire the Commands:

```json
"reviewed-oxlint-version": "1.85.0",
"scripts": {
  "lint:drift": "bun run operator lint-drift",
  "lint:rule-changes": "bun run operator lint-rule-changes"
}
```

`lint-drift` fails when the installed oxlint is not the reviewed version, and warns when it is a major or five minors behind the newest published oxlint.
`lint-rule-changes` lists the rules added, updated, fixed and deprecated in each oxlint release after the reviewed version, up to the installed one, so the review is a read and not a hunt.
After a bump, run it, read it, and set the reviewed version to the installed one.

One workflow runs the check on every pull request and posts the report as a comment.
An unreviewed bump gets the rule changes appended and fails the job; falling behind only warns.

```yaml
# .github/workflows/oxlint-rule-drift.yml
name: oxlint rule drift

on:
  pull_request:
    types: [opened, synchronize, ready_for_review, reopened]

permissions:
  contents: read
  pull-requests: write

concurrency:
  group: oxlint-rule-drift-${{ github.ref }}
  cancel-in-progress: true

jobs:
  drift:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    if: github.event.pull_request.draft == false
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1

      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0
        with:
          bun-version-file: .bun-version

      - uses: fveracoechea/operator/.github/actions/oxlint-drift@main
        with:
          anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}
          token: ${{ secrets.GITHUB_TOKEN }}
```

The action runs the operator CLI from its own checkout, never from the pull request's tree, so a pull request cannot rewrite the code that holds the key.
Your repo contributes data only: `bun.lock` and the field in `package.json`.
An empty `anthropic-api-key` skips the rule changes and posts the drift reasons alone.
A pull request from a fork gets neither the secret nor a token that can comment, so there the job fails with the reasons in the log only.
`minor-drift-threshold` is the one tuning input, default 5.

The details of the Commands are in [`src/commands/lint-drift.md`](src/commands/lint-drift.md) and [`src/commands/lint-rule-changes.md`](src/commands/lint-rule-changes.md).

## Run the review bots on your pull requests

The agent review is five Claude reviewers that review each pull request in rounds: correctness and security, frontend quality, architecture and patterns, performance, and accessibility.
Each push to a ready pull request starts a round.
Round 1 reviews the whole pull request. A later round judges the open threads, and reads only the lines changed since the last round (ADR-0018).

A round has three steps:

1. The plan job waits for your lint, format and typecheck checks on the head commit. Then it picks the reviewers that have work.
2. Each reviewer reads the change and the skills and docs that its agent file and `.github/agent-review.json` name, and reports its findings. A reviewer holds no write token.
3. The post job runs from the default branch. It posts the findings as threads and ends the round with one review. It is the only job that writes to the pull request.

The review of a round follows fixed rules, and the model never chooses it:

- A blocker, or a mutant that survives mutation testing, requests changes.
- A round with no blocker approves when approval is on and the author is on the approval list. Otherwise it posts a comment that says why.
- A fixed trigger, a strong breach that still stands, or a reviewer that cannot read the diff adds `needs-human` and asks the review team.
- Round five with a blocker still open asks a person and stops the rounds.

The rounds of a pull request are a state machine (ADR-0013).
A push is the `plan` event, and it starts a round, unless the rounds stopped.
The post job ends the round in the state that its review gives:

```mermaid
stateDiagram-v2
    direction LR
    state "a round runs" as round
    [*] --> none
    none --> round: plan
    changes --> round: plan
    approved --> round: plan
    comment --> round: plan
    person --> round: plan
    round --> changes: blocker
    round --> approved: clean
    round --> comment: held
    round --> person: needs-human
    round --> stopped: round five, blocker
    stopped --> [*]: a person takes over
```

To set it up, wire the two caller workflows from the header comments of [`agent-review.yml`](.github/workflows/agent-review.yml) and [`agent-review-post.yml`](.github/workflows/agent-review-post.yml).
Turn on "Dismiss stale pull request approvals when new commits are pushed" in your repository.
[`docs/agent-review.md`](docs/agent-review.md) has what a personal repository needs, the Reviewers, `bot-login`, the permissions, the App key, approval, the `.github/agent-review.json` settings, Profiles and local runs.

## Review ADR changes on your pull requests

Operator hosts the ADR review as a reusable workflow, with a poster workflow of its own.
Both run the `adr-review` Workflow against the `domain-modeling` Skill and the [ADR guide](docs/adr-guide.md) from the trusted Operator installation. The direct `adr-critic` agent uses the same installed guidance. Keep the Operator version pinned outside the change under review; a project's authoring copy of the guide cannot set the review rules.
The caller, with its concurrency group, is in the header comment of [`adr-review.yml`](.github/workflows/adr-review.yml).
Like the bots, it has two sibling jobs, and only the `poster` job gets `pull-requests: write`.

The `review` job has the model key and a read-only token.
It checks numbers, titles and references in code, and has the `adr-critic` agent judge each changed ADR in a folder that holds only the ADRs and diff inputs. If review needs guidance and the installation is missing it, reinstall the pinned Operator release and rerun.
The `poster` job replays those Steps from their Step Records and publishes.
The review fails exactly when a finding is Blocking, and a review whose `adr-critic` gave no report did not complete.

The poster creates a comment only when the review fails or does not complete, and the check fails with it.
A pass posts nothing; its notes go to the review job's summary.
A pass after a failure edits that comment to one line saying so.
A pull request that stops changing `docs/adr/` after a failure gets the same edit, saying there are no ADR changes left to review.
A fork or Dependabot pull request gets no secrets, so the review skips there.

Run the same review on your working tree with `operator workflow adr-review`, or on a pull request with `--pr <number>`.
It writes the report to `.operator/runs/<run>/adr-review.md`, exits 1 when the review fails or does not complete, and never posts.

## The `operator` CLI

Operator publishes `@fveracoechea/operator` to JSR, and the Nix flake builds the same release ([install it](#install-operator-on-your-device)).
The binary is a set of Commands, one per first argument, and it never touches your skills.
`operator --help` lists the Commands, and `operator <command> --help` prints that Command's arguments and flags, generated from the Command's own definition (ADR-0017).
The output is plain ASCII, and a usage error names the flag on stderr and exits 1, because the reader is usually a coding agent.

```sh
operator --help
```

A project that installs Operator from JSR runs the bin by its path, because JSR's package has no `bin`: `bun node_modules/@fveracoechea/operator/src/bin.ts --help`.

Each Command documents itself in Markdown beside its code.

- [`claude-hooks`](src/commands/claude-hooks.md) runs one Claude Code Hook per process, and lists the `settings.json` fragment that wires each one.
- [`herdr`](src/commands/herdr.md) links the Herdr plugin and runs its event, as [The Herdr plugin](#the-herdr-plugin) says.
- [`code-style`](src/commands/code-style.md) fails on a code style router over its line budget, a skill it names that is not installed, an operator skill it does not link, or an `Enforced by:` section whose rule is not on.
- [`lint-drift`](src/commands/lint-drift.md) fails on an oxlint bump past the reviewed version, and warns when oxlint is falling behind.
- [`lint-rule-changes`](src/commands/lint-rule-changes.md) lists the oxlint rule changes since the reviewed version, which the `oxlint-release-reader` reads from each release's notes.
- [`mutate`](src/commands/mutate.md) mutates the named units, or the lines changed since a ref, and lists each mutant their beside tests let through.
- [`structure`](src/commands/structure.md) fails on a test with no unit beside it, a tool config that walks `.claude/`, a stylesheet class with no reason, and, over the `settings.operator` Layout, a module with no entry or no entry test, a misplaced file, a module cycle, or a module named by neither a glossary term nor a capability.
- `workflow` runs a Workflow, `comment-cleanup`, `code-review` or `rule-changes`, and keeps its run folder under `.operator/runs/`. `operator workflow <name> --help` lists its flags.

Local agent-backed Workflows use your running OpenCode service, its selected model, and its signed-in provider. The CLI and OpenCode Workflow tools use the same path. See [model selection and setup](docs/opencode-setup.md#model-selection) for service requirements and the embedded alternatives.

## The Herdr plugin

Operator ships a [Herdr](https://herdr.dev/) plugin, id `operator`, that prepares each worktree Herdr creates.
On `worktree.created`, Herdr runs `operator herdr event`, which copies into the worktree each env file git ignores (`.env*`) in the controlling checkout that the worktree lacks, then runs `bun install --frozen-lockfile` when the worktree has a `bun.lock`.
It fails open: a failure is one line in `herdr plugin log list --plugin operator`, never a failed hook.

Link it once per device, with the release you installed:

```sh
operator herdr link
```

The manifest runs the `operator` on Herdr's `PATH`, so a new release needs no new link unless its manifest changes.
When Herdr already links the `operator` id from another folder, such as the 3.x plugin, `link` exits 1 and leaves it, and `operator herdr link --replace` replaces it.
[`src/commands/herdr.md`](src/commands/herdr.md) has the details.

## The OpenCode plugin

OpenCode does not read `.claude/settings.json`, so the Claude Hooks do not run there.
The package is also an OpenCode plugin with the same policies, except formatting.
OpenCode formats through its own `formatter` config, and [docs/opencode-setup.md](docs/opencode-setup.md) has the recommended setup, the plugin and the formatter entry together.

| Policy              | What OpenCode does                                                                   |
| ------------------- | ------------------------------------------------------------------------------------ |
| `block-prettier`    | Rejects a shell command whose program is Prettier.                                   |
| `bun-only`          | Rejects npm, npx, pnpm, pnpx, yarn and corepack, naming the Bun alternative.         |
| `bun-run-test`      | Rejects a bare `bun test` when `package.json` has a `test` script.                   |
| `no-co-authored-by` | Rejects a `git commit` whose message carries a Co-authored-by trailer.               |
| `adr-gate`          | Rejects an edit under `docs/adr/` until `domain-modeling` succeeds in that session.  |
| `structure`         | Adds the `operator structure` findings for each file an edit changed to its output.  |
| `code-style`        | Adds the `operator code-style` findings for an edited router or topic to its output. |

The plugin also adds operator's Domain-specific Agents and one tool per Workflow:

- Each agent in `opencode/agents/`, such as `comment-sicko` or `correctness-reviewer`, is an agent mode you can select and a subagent the build agent can call.
  It runs under the `local` Profile: it reads the checkout, the web and read-only `gh`, runs the shell commands that verify, and never changes the checkout.
  Your own permission rules come after the agent's, so they win.
  The agent calls its report tool, then writes the same report as Markdown, which a parent session gets as its background result.
  A direct use writes nothing to disk.
  It registers under its own id, so it takes over an agent of yours with the same id, its prompt, model and permissions, and its report tool, such as `comment_sicko_report`, has no `operator_` prefix.
  It uses OpenCode's resolved default model and the provider already connected in OpenCode.
  Set `OPERATOR_MODEL_SOURCE=subscription` to opt into [Claude Agent](docs/opencode-setup.md#model-selection) instead.
  With `OPERATOR_MODEL_SOURCE=api-key` it runs on the model its agent file names, `anthropic/claude-opus-5-5#medium`, through your Anthropic provider.
- `operator_comment_cleanup` runs `operator workflow comment-cleanup --profile local` in its own process, always with `deliver: "return"`, so it never changes the working tree.
  The call returns only when the run ends, and shows nothing of the run before then.
  It returns the summary and the files of `.operator/runs/<run>/`, such as `patch.diff`, `flags.md` and `result.json`, and stopping the conversation kills the run.
- `operator_code_review` runs `operator workflow code-review --profile local` the same way on a working tree or a pull request, and only drafts: the Review is in `review.md`, and nothing is posted.
- `publish_review` posts a pull request's draft once you approve it: it takes the run, the finding ids to keep, any edits and the event, and runs `operator workflow code-review --profile local --continue <run> --approval <decision>` the same way.
  OpenCode asks you before every call, whatever your permission rules allow, and "always" does not carry to the next call.
- `operator_rule_changes` runs `operator workflow rule-changes --profile local` the same way on the project, and the report is in `rule-changes.md`.
- `operator_adr_review` runs `operator workflow adr-review --profile local` the same way on a working tree or a pull request, and never posts: the verdict on each changed ADR is in `adr-review.md`.

The tools need `bun` on your `PATH`.

The plugin supports **OpenCode 2** only, and is built against the 2.5.1 plugin API.
OpenCode 1 does not load it, so upgrade OpenCode to version 2 first.
The plugin reads the `write`, `edit`, `patch` and `skill` tools of that release, and the `shell` and `edit` permission checks.

OpenCode loads every file in its plugin folders, so the plugin is one file there.
On your device, that is `~/.config/opencode/plugins/operator.ts`, which [the device install](#install-operator-on-your-device) links from the Nix package or writes for the JSR package.
A project that pins its own Operator loads the copy installed in the project with a shim file instead:

```sh
bun add --dev --exact "@fveracoechea/operator@npm:@jsr/fveracoechea__operator@<version>"
```

```ts
// .opencode/plugins/operator.ts
export {default} from '@fveracoechea/operator/opencode'
```

Quit and restart OpenCode after you add one.
Use one or the other: with both a device file and a project shim, OpenCode loads the plugin twice.
OpenCode 2 also reads `.opencode/plugin/`, so a file there from OpenCode 1 keeps working.

A plugin file gets no options, so every policy is on.
To turn a policy off, name the package in the `plugins` array of `opencode.json` instead, in the object form, and list the policy names from the table under `disable`.
OpenCode installs that package itself, with the npm configuration of your machine, and JSR's registry serves it as `@jsr/fveracoechea__operator`:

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

Name an exact version, because OpenCode checks a bare package name for updates and installs the newest release.
A disabled policy is not registered.
An unknown name, or a `disable` that is not an array of names, keeps every policy on and logs one warning.
`format-on-save`, the plugin's formatting before 3.0.0, is still accepted and does nothing but log one info line.

Two details are worth knowing before you file a bug.

**The ADR grant lives in memory, for one session.**
It starts when the `domain-modeling` Skill succeeds, including when invoked for glossary work, and ends when that session is deleted or when OpenCode stops.
Going idle or compacting keeps it.
A restart deliberately does not, so a restarted OpenCode asks for the skill again.

**OpenCode formats only when you turn its formatter on.**
Formatting is off unless a config file sets `formatter`, and the built-in oxfmt entry runs under Node, which cannot load the shared config.
Use the entry in [docs/opencode-setup.md](docs/opencode-setup.md), which runs oxfmt under Bun.
OpenCode only logs a failed run, so a syntax error does not reach the agent as a diagnostic, as it does through the Claude Hook.

## Work in this repo

Bun only.
The version in `.bun-version` is the one CI uses.

```sh
bun install
```

| Script                    | What it does                                                                                                                              |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run verify`          | Runs typechecking, linting and the format check in parallel without writing changes.                                                      |
| `bun run lint`            | Bun lint with the local Operator plugin. `lint:effect` runs the Effect and Oxc checks; `lint:fix` applies the standalone linter's fixes.  |
| `bun run fmt`             | Bun fmt over the repo. `fmt:check` checks formatting without writing changes.                                                             |
| `bun run typecheck`       | Bun check for the root and `src/` TypeScript projects.                                                                                    |
| `bun run test`            | `bun test`.                                                                                                                               |
| `bun run lint:skills`     | Asserts the `skills/` tree: one home per name, name matches directory, vendor path depth, vendor allowlist, no hard-coded package runner. |
| `bun run link:skills`     | Rebuilds the dogfood symlinks. Run it after adding or removing a skill.                                                                   |
| `bun run sync:skills`     | Regenerates `skills/vendor/**` from `tooling/vendor-sources.ts`.                                                                          |
| `bun run check:discovery` | Runs the real skills CLI against a pushed ref, and checks a consumer finds every skill. Takes the ref as its argument.                    |
| `bun run check:changeset` | Checks that a change to a shipped file includes a changeset.                                                                              |
| `bun run changeset`       | Records a change for the next release.                                                                                                    |
| `bun run release`         | Stages, checks and smokes the release artifact, and publishes it in CI. `bun run release --help` lists the steps.                         |

Run `bun run verify` and quality reviews locally. Release CI runs the same verification before smoke-testing the JSR and Nix packages.
`bunfig.toml` owns the repo's lint and format settings.
`lint:effect` still runs the pinned `effect-tsgo`/Oxlint pair: Bun cannot load the Effect diagnostics, and its plugin adapter and type engine differ from Oxc for disable directives and unsafe assertions.
The fallback reads the shared rule settings from `bunfig.toml` and also keeps the standalone configuration available to `code-style` and `lint:skills`.
Husky runs both lint passes and Bun fmt on staged files through lint-staged.
Bun lint and Bun check are CLI-only. The repo still installs Oxlint, TypeScript, and `@effect/tsgo` for editors.
Use `bun --bun effect-tsgo tsc --lsp --stdio` for Effect-aware TypeScript diagnostics, or `bun --bun effect-tsgo oxlint --lsp -c oxlint.config.effect.ts` for lint diagnostics.

Operator releases once, on one tag. A push to `main` with pending changesets starts the release automatically. After the smoke checks pass, the workflow commits the version bump, publishes `@fveracoechea/operator` to JSR, and cuts `v<semver>`.
That tag is the version JSR and the Nix flake resolve, and the ref a consumer project pins for skills (ADR-0009, ADR-0022).
[docs/release-setup.md](docs/release-setup.md) has the steps.

## Where the decisions live

- [`GLOSSARY.md`](GLOSSARY.md) fixes the words Operator uses.
- [`docs/adr/`](docs/adr/) records why the repo is shaped this way, and what each choice cost.
- [`docs/release-setup.md`](docs/release-setup.md) holds the one-time steps that live in GitHub and JSR settings, and the steps of one release.
- [`AGENTS.md`](AGENTS.md) is for agents, and `CLAUDE.md` is a symlink to it. This file is for people.
- [`CODE_STYLE.md`](CODE_STYLE.md) names the skill an agent reads for each coding task.
- [`repos/effect`](repos/effect) is Effect's source at the pinned version, vendored with `git subtree` for agents to read.
