# Recommended OpenCode setup

The setup that gives OpenCode the same guardrails as Claude Code, on your device and in a Consumer Project.
It has two parts: the operator Plugin for the Policies, and OpenCode's own `formatter` config for formatting.

## The whole `opencode.json`

```json
{
  "$schema": "https://opencode.ai/config.json",
  "formatter": {
    "oxfmt": {
      "command": [
        "bun",
        "--bun",
        "oxfmt",
        "--no-error-on-unmatched-pattern",
        "$FILE"
      ],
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

Put it in `~/.config/opencode/opencode.json` for every project on your device, or in a project's own `opencode.json`.

Operator's root `opencode.json` runs `bun fmt --no-script` with its own `bunfig.toml` instead of the oxfmt command above.
It loads the Plugin from source through `.opencode/plugins/operator.ts` instead of a `plugins` entry.

## 1. Install the Plugin

The Plugin applies the Policies: `block-prettier`, `bun-only`, `bun-run-test`, `no-co-authored-by`, `adr-gate`, `structure` and `code-style`.
Use one Plugin installation per session.
The [Nix device install](setup.md#nix-flake) includes the Plugin link.
For a [JSR device install](setup.md#jsr-with-bun), create `~/.config/opencode/plugins/operator.ts` with an import from the installed package's absolute path:

```ts
export {default} from '/absolute/path/to/operator/src/opencode-server.ts'
```

For a project pin, install Operator as a dev dependency and create `.opencode/plugins/operator.ts`:

```ts
export {default} from '@fveracoechea/operator/opencode'
```

To configure `options.disable`, use a package entry instead of a shim.
Configure OpenCode's registry for the `@jsr` scope and pin the release:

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

An invalid `disable` value leaves the Policies enabled and logs a warning.

For ADR authoring, invoke `domain-modeling` successfully and read the project's `docs/adr-guide.md`. The direct `adr-critic` mode is registered by the Plugin and uses the review guidance from that same Operator installation.

The Plugin does not format.
Formatting is OpenCode's own job, through the `formatter` config below.

### After upgrading the plugin

When upgrading Operator behind an existing OpenCode plugin shim, run `opencode service restart` after installing the new version, then reconnect your OpenCode client.
For a standalone server, start a new server process.
OpenCode 2.5.1 can keep using the old plugin module at the same shim path even after `/reload`.
An older Operator plugin can therefore keep assigning `claude-agent/opus` to direct reviewers after the installed version has switched to the OpenCode default.

## 2. Turn on the formatter

OpenCode formats a written file only when a config file sets `formatter`.
The entry above runs the project's own oxfmt on each file an edit tool wrote, with the project's `oxfmt.config.ts`.

The project needs oxfmt as a dev dependency and an [oxfmt config](setup.md#use-the-formatter-config):

```sh
bun add -d oxfmt "@fveracoechea/operator@npm:@jsr/fveracoechea__operator@<version>"
```

### Why `bun --bun`

OpenCode's built-in `oxfmt` entry runs the `oxfmt` binary through its `#!/usr/bin/env node` shebang.
Node refuses to strip types from a file in `node_modules`, so it cannot load the shared TypeScript config, and every run fails (ADR-0011).
`bun --bun oxfmt` runs the same binary under Bun, which loads it.

`--no-error-on-unmatched-pattern` makes a file that the config ignores a quiet no-op, not a failed run.

### Keep `extensions` in step with the config

OpenCode runs the entry only on a file whose extension is in `extensions`.
Add an extension when the project formats a new file type, and remove one that the project does not format.

## 3. What the agent no longer reads

OpenCode only logs a failed formatter run.
A file that oxfmt cannot parse, for example one with a syntax error, is left as written, and the agent is not told.
Under Claude Code, the `format-on-save` Hook hands that failure to the agent, so this is the one gap between the two agents.

The `structure` and `code-style` findings still reach the agent in the tool output.
A syntax error still fails the project's typecheck, lint and format check, so the agent finds it when it runs them before it reports the work done.

## Moving from `format-on-save`

Before 3.0.0, the Plugin ran oxfmt after each edit itself, as the `format-on-save` Policy.
That Policy is gone, so add the `formatter` entry above, or OpenCode stops formatting.

`options.disable` still accepts `format-on-save`, so a list that names it keeps turning off the other names in it.
The Plugin logs one info line about it, and the name can be removed.

A formatter does not stop an agent from running `npx prettier` in the shell, so keep `block-prettier` on.

## Model selection

The Operator agents you select in OpenCode use OpenCode's resolved default model and its existing provider connection.
To select the model named in each agent file instead, set `OPERATOR_MODEL_SOURCE=api-key` in the OpenCode server's environment.

To opt into the Claude subscription for direct agent use, set `OPERATOR_MODEL_SOURCE=subscription` in the server's environment and connect Claude Agent once:

```sh
claude auth login
opencode auth login claude-agent
```

It needs Claude Code 2.1.248 or later.
To return to OpenCode's default model, unset `OPERATOR_MODEL_SOURCE` in the server's environment and restart the service.

Local `operator workflow` runs and OpenCode Workflow tools use the same running OpenCode service, its resolved default model, and its existing provider connection. Agent-backed Steps require a compatible Operator plugin loaded at the session location. Update Operator's CLI and plugin together. These sessions run with OpenCode's normal user and project configuration, so use the service on projects whose OpenCode configuration and plugins you trust.

To keep running local Workflows on a separate host, pass `--model-source subscription` or set `OPERATOR_MODEL_SOURCE=subscription` before launching Operator or OpenCode. This path needs `claude auth login`. `--model-source api-key` uses the pinned models on the embedded host. `--profile ci` defaults to the API key and always uses the embedded host.
