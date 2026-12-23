# code-style

Fails when a project's code style router grows past its budget, names a skill that is not installed, or leaves a synced operator skill unlinked.
It also fails when a section marked `Enforced by: <rule-id>` names a rule that is not on, or that an override turns off, or when it holds more than one pointer line.

```sh
operator code-style [--project <dir>] [--router <path>] [--topics <dir>] [--ignore <skills>]
```

The router is the one file an agent reads first, such as `CODE_STYLE.md`.
The topic files are the Markdown files under the topics folder, such as `docs/code-style/*.md`.

## The rules

Each finding is one line, `file[:line]: rule: message`, and the message says how to fix it.

- **`router-exists`**: the router file exists. Only the full run checks this.
- **`router-line-budget`**: the router has no more lines than `maxLines`.
- **`router-line-length`**: no router line is longer than `maxLineLength` characters.
- **`skill-exists`**: every skill the router or a topic names has `.claude/skills/<name>/SKILL.md` or `.agents/skills/<name>/SKILL.md`.
- **`skill-linked`**: every operator `tooling` or `frontend` skill that the project has installed is named in the router, or is on the ignore list. A new operator skill then fails CI until someone links it.
- **`enforced-by-rule`**: a heading that holds `Enforced by: <rule-id>` names a rule that is on in the project's oxlint config, and that no override turns off.
- **`enforced-by-prose`**: that heading has at most one non-blank line under it. A rule that lint enforces is not written a second time as prose.

A document names a skill in one of two forms: `` `/<name>` `` in backticks, or a path such as `.claude/skills/<name>/SKILL.md`.
A bare `/name`, a path such as `/api/users`, and an alpha step such as `` `/10` `` are not skill names, and fenced code blocks are not read.

An `Enforced by:` section ends at the next heading of the same level or higher.
A sub-heading and its prose count as lines of the section.

```md
## Strict equality (Enforced by: `eqeqeq`)

The lint message says what to write.
```

## How the rule lookup works

`oxlint --print-config` prints the resolved config, and the check uses it for the built-in rules, so `extends`, categories and presets are resolved.
It runs the project's own `node_modules/oxlint`, with the first of `oxlint.config.ts`, `.oxlintrc.json` and `.oxlintrc.jsonc` at the root.

Its top-level rules leave out the JS plugin rules, such as `operator/*`.
For those, the check reads the top-level `rules` of the config file, so a `operator/*` rule that only an override or an `extends` turns on counts as off.

The printed `overrides` keep every rule, and hold the overrides of each `extends` too.
A section fails when any override turns its rule off, for any files, because then lint does not enforce the rule everywhere.
An override that keeps the rule on with other options passes.
The order of the overrides is not read, so an override that turns the rule on again after an `off` still fails.
That is a false failure, never a false pass.

The check does not read nested configs, the configs that oxlint finds in subfolders.
oxlint with `-c`, or with `--disable-nested-config`, does not load them either, so lint the project that way, and a nested config cannot turn a rule off.

The rule id may be written the way oxlint prints it (`func-style`, `typescript/no-explicit-any`) or with an `eslint/` or `@typescript-eslint/` prefix.
A rule is on at `warn` and at `error`.

## Settings

A project sets its values once, under `operator.codeStyle` in `package.json`, so the Command, the Hook and the OpenCode Plugin all read the same ones:

```json
"operator": {
  "codeStyle": {
    "router": "CODE_STYLE.md",
    "topics": "docs/code-style",
    "ignore": ["collections-and-iteration"],
    "maxLines": 80,
    "maxLineLength": 160
  }
}
```

| Setting         | Default           | What it is                                    |
| --------------- | ----------------- | --------------------------------------------- |
| `router`        | `CODE_STYLE.md`   | The router file.                              |
| `topics`        | `docs/code-style` | The folder of topic files, read recursively.  |
| `ignore`        | `[]`              | The operator skills the router need not link. |
| `maxLines`      | `80`              | The line budget of the router.                |
| `maxLineLength` | `160`             | The longest router line, in characters.       |

`--router`, `--topics` and `--ignore` override their setting for one run, and `--ignore` takes the names comma separated.

## Exit codes

| Code | Meaning                                                    |
| ---- | ---------------------------------------------------------- |
| 0    | No findings.                                               |
| 1    | Usage error.                                               |
| 2    | Findings, listed on stdout. The job fails.                 |
| 3    | `operator.codeStyle` is not valid. The field is on stderr. |

## Wire it into CI

Add a script, and run it in the job that runs lint, after `bun install`, because the check runs the installed oxlint:

```json
"scripts": {
  "check:code-style": "operator code-style"
}
```

```yaml
- run: bun run check:code-style
```

## Inside an agent

The `code-style` Hook (Claude Code) and the OpenCode Plugin run the same check after each successful edit of the router or a topic file, on the touched files only, and add the findings to what the agent reads.
An edit of a topic file does not run the router checks.
Neither blocks the edit: CI is the enforcement.
[`claude-hooks`](claude-hooks.md) lists the Hook's `settings.json` fragment.
