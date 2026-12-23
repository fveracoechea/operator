---
'@fveracoechea/operator': major
---

Operator 4.0.0 replaces the whole tool.
The SuperAgent and WorkerAgent CLI is gone, with its device state, its Herdr pane events and its skill installer.
In its place, Operator ships Workflows on an embedded OpenCode host (`code-review`, `comment-cleanup`, `adr-review` and `rule-changes`), Domain-specific Agents, Policies that the Claude Code Hooks and the OpenCode Plugin both apply, the `structure`, `code-style` and `mutate` Commands, and the `operator/*` Oxlint rules.
Follow [Upgrading to Operator 4.0.0](https://github.com/fveracoechea/operator/blob/main/docs/upgrading-to-4.md) once on each device and in each project.

What leaves:

- The Commands `source`, `next`, `dispatch`, `ask`, `report`, `pr`, `commit`, `project`, `config`, `host`, `install`, `ready`, `claude hook`, `opencode hook`, `herdr install` and `lint structure`, and every `--json` envelope.
- The device state under `~/.config/operator/` and `~/.local/state/operator/`. 4.0.0 reads none of it and migrates none of it.
- The `super-agent`, `worker-agent` and `performance-highlights` skills, and the install of upstream skills. The release now ships its skills in the `skills/tooling`, `skills/frontend` and `skills/vendor` layout, Matt Pocock's skills and `unslop` included.
- The Herdr plugins `operator`, for pane events, and `operator.wake`.
- The OpenCode plugin file that `operator install --opencode` wrote to `~/.config/opencode/plugins/operator.ts`, and the `operator claude hook` groups in `~/.claude/settings.json`.
- The `deep-modules/*` Oxlint rule ids and the `recommended.json` config.

What comes:

- `operator herdr link` links a Herdr plugin that prepares each new worktree: it copies the env files git ignores and runs `bun install --frozen-lockfile`. The plugin keeps the `operator` id, so replace the old link with `operator herdr link --replace`.
- A `no-co-authored-by` Policy denies a `git commit` whose message carries a Co-authored-by trailer, as the Claude Code Hook of that name and as an OpenCode Plugin Policy that `options.disable` names.
- The OpenCode Plugin no longer formats. Add the `formatter` entry from `docs/opencode-setup.md` to `opencode.json`.
- `@fveracoechea/operator/oxlint` is a config to spread, with `operator/<rule>` ids. Paste the built-in rules it does not turn on into the project's own `oxlint.config.ts`:

  ```ts
  rules: {
    ...oxlintConfig.rules,
    complexity: ['error', {max: 14}],
    'func-style': ['error', 'declaration', {allowArrowFunctions: false}],
    'unicorn/no-abusive-eslint-disable': 'error',
  }
  ```

- The reusable code review workflows install Operator from JSR, and run in a personal repository with your own GitHub App, as `docs/agent-review.md` says.
