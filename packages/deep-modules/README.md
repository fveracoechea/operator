# Deep-module Oxlint plugin

This plugin checks application interfaces, nested privacy, library dependencies, collaborator mocks, query/mutation and form options ownership and synchronous selectors.
It ships inside the Operator release as `@fveracoechea/operator/oxlint`, compiled to ESM JavaScript with declarations, so one Operator version is one plugin version.
This directory is its source. It is private and never published on its own.

## Install and enable

Install an exact Operator version and `oxlint@1.93.0` as development dependencies, for example with `bunx jsr add -D @fveracoechea/operator@<version>` and `bun add -D -E oxlint@1.93.0`.
Operator brings `@oxlint/plugins@1.93.0` and the Babel parser with it, so do not install them yourself.
Oxlint 1.93.0 is the supported host version.

Oxlint loads the plugin's compiled JavaScript in whichever runtime starts `oxlint`.
Node 22.18+ or 24.11+ and Bun both work, so plain `oxlint` is enough and `bunx --bun oxlint` is not required.
The Node minimum follows the shipped Babel parser used for local selector dependencies.
Only the `operator lint structure` command needs Bun, because the Operator CLI runs on Bun.

Use the shipped recommended configuration:

```json
{
  "extends": ["./node_modules/@fveracoechea/operator/oxlint/recommended.json"]
}
```

Or enable individual rules:

```json
{
  "jsPlugins": [{ "name": "deep-modules", "specifier": "@fveracoechea/operator/oxlint" }],
  "rules": {
    "deep-modules/module-interface": "error",
    "deep-modules/module-imports": "error",
    "deep-modules/lib-imports": "error",
    "deep-modules/public-collaborator-mocks": "error",
    "deep-modules/query-options-owner": "error",
    "deep-modules/form-options-owner": "error",
    "deep-modules/synchronous-selectors": "error"
  }
}
```

Run `oxlint` from the consumer project root.
Run `operator lint structure` from that root too. Neither command replaces the other.
The recommended configuration enables these rules.
See [mock guidance](docs/public-collaborator-mocks.md) for Bun binding support, test scope and isolation.
Query ownership does not prove runtime invalidation correctness.
Filesystem structure uses the companion command described below.
Selector checks reject explicit async syntax and parameterless wrappers, not IO, mutation or hidden promises.

## Feature groups

A feature exposes its `selectors`, `queryOptions`, `mutationOptions` and `formOptions` groups on its interface object under those exact names.
Each group starts as a file beside the entry: `selectors.ts`, `query-options.ts` (both `queryOptions` and `mutationOptions`) or `form-options.ts`.
It becomes `selectors/main.ts`, `query-options/main.ts` or `form-options/main.ts` when it gains a second file.

```ts
import { formOptions } from "./form-options";
import { mutationOptions, queryOptions } from "./query-options";
import * as selectors from "./selectors";
import * as UI from "./ui/main";

export const Movie = { selectors, queryOptions, mutationOptions, formOptions, UI };
```

The feature's own files, `ui/` included, import the group files by relative path, such as `../query-options`.
Callers outside the feature use `Movie.queryOptions` and never import a group file.

## Consumer configuration

All portable checks use one validated `settings["deep-modules"]` contract.
Unknown keys, invalid values and invalid entry names fail visibly, even on files outside module roots.
The public `normalizeProjectConfig(settings, cwd)` export at `@fveracoechea/operator/oxlint/configuration` normalizes the same contract.
It returns absolute roots, exclusions and alias targets.

```json
{
  "settings": {
    "deep-modules": {
      "projectRoot": ".",
      "applicationRoots": ["src"],
      "moduleRoots": ["src/modules"],
      "libraryRoots": ["src/lib"],
      "toolingRoots": ["tools", "packages"],
      "allowedFiles": [],
      "aliases": { "@": "src" },
      "objectEntries": ["main.ts", "main.server.ts", "main.tsx", "main.server.tsx"],
      "schemaEntries": ["schemas.ts", "schemas.generated.ts"],
      "frameworkEntries": ["$functions.ts"],
      "selectorSubmodules": ["selectors"],
      "exclusions": ["src/modules/movie/assets", "src/modules/generated"],
      "environmentEntries": [],
      "testScopes": {}
    }
  }
}
```

These are the defaults except that aliases and exclusions default to empty collections.
`projectRoot` resolves against the consumer command's working directory.
Other paths resolve against `projectRoot`, never against the plugin installation.
Entry conventions are exact basenames, not paths.
Exclusions name exact files or directory trees, not glob expressions.
Library roots and exclusions take precedence over module roots.
The interface rule checks direct children of module roots only.
Internal entry exports, schemas and framework entries remain unchanged.
Import rules share ownership discovery and static resolution.
Aliases are whole-prefix mappings. Package-self references use the consumer package name and project-relative source paths.

See the [interface](docs/module-interface.md), [privacy](docs/module-imports.md), and [library](docs/lib-imports.md) topics.
See [query ownership](docs/query-options-owner.md) when exposing query and mutation options.
See [form ownership](docs/form-options-owner.md) for `formOptions()` calls and inline form defaults.
See [synchronous selectors](docs/synchronous-selectors.md) for selector files and exposed `selectors` groups.
Each finding links to its shipped topic.

## Check filesystem structure

Run `operator lint structure` from the consumer root.
For example, add `"check:modules": "operator lint structure"` to your package scripts.
The command needs Bun and no Operator device state, so it runs in a consumer's CI as is.
It reads the same `.oxlintrc.json` settings as the plugin.
Use `operator lint structure --config path/to/config.json` for another JSON configuration, and add `--json` for the full result as one JSON line.
Relative and package-resolved JSON `extends` are supported.
Settings belong at the top level, not in per-file overrides.

The command owns missing entries, corresponding entry beside-tests and production-file placement.
It does not parse source or repeat syntax, imports or cycles.
Exit codes are 0 for clean structure, 1 for findings and 2 for invalid configuration or command usage.
Findings are sorted by project-relative path and link to the installed [structure guidance](docs/structure.md).
Each result names its next step, as every Operator command result does.

## Policy ownership and limits

| Owner                                    | Checks                                                                  |
| ---------------------------------------- | ----------------------------------------------------------------------- |
| `deep-modules/module-interface`          | Application object entries, constants, callable exports and re-exports  |
| `deep-modules/module-imports`            | Project import privacy, including root test and configuration consumers |
| `deep-modules/lib-imports`               | Project application and tooling dependencies from libraries             |
| `deep-modules/public-collaborator-mocks` | Bun collaborator replacements in test scope                             |
| `deep-modules/query-options-owner`       | Exposed query/mutation groups come from the own `query-options` group   |
| `deep-modules/form-options-owner`        | `formOptions()` calls and inline form defaults outside `form-options`   |
| `deep-modules/synchronous-selectors`     | Asynchronous selector contracts and parameterless selector wrappers     |
| `operator lint structure`                | Missing entries, corresponding entry tests and production placement     |

Dependency cycles stay with the host's `import/no-cycle`, not this package.
Oxlint 1.93.0 custom JavaScript plugins do not receive type-aware custom-rule analysis.
Computed imports, opaque provenance and hidden dependency behavior remain analysis limits.
Passing these checks does not prove purity, cache invalidation correctness or sufficient behavior coverage.

## Local development

From the repository root, run `bun run build:deep-modules`. The repository's own `.oxlintrc.json` loads that build.
Run `bun run test packages/deep-modules/src/module-interface.test.ts` for real-command interface probes.
Use `bun run mutate --plan packages/deep-modules/src/module-interface.ts` to inspect its mutation ownership.

The release build compiles this directory with `tsconfig.build.json` into the artifact's `oxlint/dist/` and ships `docs/`, `recommended.json` and this README beside it.
The Operator CLI imports the structure checker from `src/`, and the release build points that import at `oxlint/dist/` ([ADR-0035](../../docs/adr/0035-the-release-ships-the-deep-modules-oxlint-plugin.md)).

Run `bun run test packages/deep-modules/src/index.installed.test.ts` from the repository root for packed acceptance.
Put a supported `node` executable on `PATH` alongside Bun.
The test builds an Operator release, packs it, and installs default and alternate consumers without workspace links.
It checks complete Movie composition, Media promotion, all seven rules under Node and Bun, `operator lint structure` and restored-clean projects.
