# Upgrading to operator 3.0.0

Operator 3.0.0 rebuilds the CLI, the Hooks, the OpenCode plugin and the code review on Effect and an embedded OpenCode host.
The `operator` bin, its Commands, flags and exit codes, the seven Claude Code Hooks, the five export paths, every `operator/<rule>` id but one, `options.disable`, the reusable workflows' inputs, secrets and permissions, and the skill layout stay as they were.
This page lists every change a Consumer Project must make, once, with the migration for each.

Try the `next` prerelease in your project first: install `@fveracoechea/operator@next`, run your lint and your Claude Code or OpenCode session, and open a pull request to see a Round.

## Checklist

1. [Paste the built-in rules the shared oxlint config drops](#the-shared-oxlint-config-drops-its-built-in-rules).
2. [Fix or turn off the new lint failures](#new-lint-failures).
3. [Remove `operator/no-module-factory`](#operatorno-module-factory-is-gone) from your config and disable comments.
4. [Add OpenCode's `formatter` entry](#opencode-formats-through-its-own-formatter).
5. [Expect OpenCode to deny a bare `bun test`](#opencode-denies-a-bare-bun-test), or disable `bun-run-test`.
6. [Rewrite `.github/agent-review.json`](#githubagent-reviewjson-decodes-strictly) for the strict decode.
7. [Set `bot-login`](#the-review-workflows-require-bot-login) on the round caller.
8. [Give your App read access to fveracoechea/operator](#your-github-app-reads-fveracoecheaoperator).
9. [Move the Mystique facts into `.github/agent-review.json`](#the-mystique-facts-come-only-from-the-settings-file).
10. [Read the ADR review's verdict from its check](#the-adr-review-comment-has-no-verdict-line), not from a `VERDICT:` line.
11. [Replace `nuke-comments` with `no-comments`](#no-comments-replaces-nuke-comments).

## Lint

### The shared oxlint config drops its built-in rules

`@fveracoechea/operator/oxlint` now holds only the `operator/*` rules, with the module rules first.
It no longer turns on `complexity`, `func-style` and `unicorn/no-abusive-eslint-disable`, and a project that spreads it loses them with no failure and no warning.
Paste them into your own `oxlint.config.ts` to keep them, with the settings they had:

```ts
rules: {
  ...oxlintConfig.rules,
  complexity: ['error', {max: 30}],
  'func-style': ['error', 'declaration', {allowArrowFunctions: false}],
  'unicorn/no-abusive-eslint-disable': 'error',
}
```

Keep `unicorn/no-abusive-eslint-disable` above all. A disable comment that names no rule turns off every rule in its range, the `operator/*` rules too, and this rule is what catches it.
The Effect rules come from `@effect/tsgo`, not from operator, so install them there if your project uses Effect.

### New lint failures

The shared config turns on these rules at error, so a project sees new failures on upgrade:

- `operator/jsdoc-only` and `operator/one-sentence-jsdoc`: a comment that is not a JSDoc block above a top-level declaration or a directive, and a JSDoc of more than one sentence or with tags outside the allowed ones. `operator workflow comment-cleanup --paths <folder>` sweeps a folder, and the `no-comments` skill holds the rules.
- The deep-module rules: `operator/module-interface`, `operator/lib-imports`, `operator/public-collaborator-mocks`, `operator/query-options-owner` and `operator/synchronous-selectors`.
- The module shape rules: `operator/no-parameter-destructuring`, which `oxlint --fix` rewrites, `operator/no-inline-object-type`, `operator/form-options-owner`, `operator/module-qualified-names` and `operator/no-service-make`.
- `operator/provide-at-entry` and `operator/caller-imports`, which read the new `callerRoots`, `workflowRoots` and `workflowCallers` keys of `settings.operator`. A project that sets none of them, or uses no Effect, sees no finding.

Two rules a project already has report more:

- `operator/module-entry-imports` now holds the full deep-module import rules: a sub-module never imports its parent's entry or private files, and a caller outside the parent never imports a child's entry. Type imports, re-exports, `import()` types and `require` calls count as imports.
- `operator/badge-variant` also reports a `MonoTag`, a `StatusTag` or a `CountPill` colored through `className`. The fix is the label's own prop: `tone`, `status` or `variant`.

Three of the new rules report more than their names say:

- `operator/public-collaborator-mocks` also reads `vi.mock` and `jest.mock` of a private file.
- `operator/provide-at-entry` follows the `effect` import, so it reports an aliased or destructured `Effect.provide` or run call, and it reports `ManagedRuntime` and a `Layer.provide` outside a service class under a module root.
- `operator/caller-imports` reports a bare `import './workflows'`.

An unknown or invalid key in `settings.operator` now fails the lint run instead of being ignored.
`operator structure` checks the `settings.operator` Layout in a project that sets it, with `missing-entry`, `missing-entry-test`, `misplaced-file`, `module-cycle` and `module-name`, and exits 3 on an invalid Layout.
An empty `settings: {operator: {}}` already turns these five checks on, with the default Layout.
Two keys of `settings.operator` clear their most common findings: list a bin or a package export in `allowedFiles` for `misplaced-file`, and list a module folder that is a capability, not a `GLOSSARY.md` term, in `capabilities` for `module-name`.

To move one folder at a time, turn the new rules off with an override for each folder that has not moved yet, and turn them back on as each one does. The `deep-modules` skill explains each fix.

### `operator/no-module-factory` is gone

The rule reported every exported `create*` function in a module, though an Effect service's `make` is a real constructor.
oxlint fails on a rule that its plugin does not have, so delete `operator/no-module-factory` from your `rules`, your overrides and every disable comment that names it.

### `operator lint-rule-changes` runs on an embedded OpenCode host, not `claude -p`

`operator lint-rule-changes` no longer calls `claude -p`: it runs on operator's embedded OpenCode host.
On a developer's machine it still bills the Claude Code login, through OpenCode's Claude Agent provider, so it needs `claude auth login` as before.
With `--profile ci`, as the `oxlint-drift` action runs it, it needs `ANTHROPIC_API_KEY`.
Its flags and exit codes stay, and stdout is still the Markdown report alone, now four fixed lists, the rules added, updated, fixed and deprecated, with no streaming and no "Total time taken" line.
The `oxlint-drift` action keeps its inputs and outputs.

## OpenCode

### OpenCode formats through its own formatter

The plugin no longer formats: its `format-on-save` Policy is gone.
Add this entry to `opencode.json`, or OpenCode stops formatting a written file:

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

[`docs/opencode-setup.md`](opencode-setup.md) lists the `extensions` to set.
The entry runs oxfmt under Bun, because OpenCode's built-in entry runs it under Node, which cannot load the shared TypeScript config.
OpenCode only logs a failed formatter run, so a syntax error in a written file no longer reaches the agent as a diagnostic. The `structure` and `code-style` findings still do.
`options.disable` still accepts `format-on-save`. The Claude Code `format-on-save` Hook is unchanged.

### OpenCode denies a bare `bun test`

The plugin applies the `bun-run-test` Policy, as the Claude Code Hook of that name already does.
In a project whose `package.json` has a `test` script, OpenCode denies a bare `bun test` and tells the agent to run `bun run test`.
To keep the old behavior, add `bun-run-test` to the plugin's `options.disable`:

```json
{
  "plugins": [
    {
      "package": "@fveracoechea/operator@3.0.0",
      "options": {"disable": ["bun-run-test"]}
    }
  ]
}
```

The plugin supports OpenCode 2 only.

### The shell Policies read the program behind a wrapper

`block-prettier`, `bun-only` and `bun-run-test` now find the program behind `sudo`, `command`, `env`, `timeout`, a shell keyword, braces and backticks, so `sudo npm i` and `timeout 60 bun test` are denied as `npm i` and `bun test` are.
A command after a here-string is checked, and text in a `#` comment is not.

## The code review

The five Reviewers now run as the code-review Workflow, the same program in CI and on your machine. [`docs/agent-review.md`](agent-review.md) is the full setup reference.
Your caller files keep their inputs, secrets and permissions, and your open pull requests keep their Round count, threads and answers.
Each Terzo repository that runs the review gets a migration pull request for these changes before the release. Merge it, or make them yourself, before you take 3.0.0.

### `.github/agent-review.json` decodes strictly

A key the file does not know now fails the review instead of being ignored, and three 2.x settings no longer decode.

**`review-<reviewer>` path arrays.** Each Reviewer's entry becomes an object with `skills`, a list of skill IDs, and `docs`, a list of doc paths. A path to a file inside a skill becomes that skill's ID, which is its folder name, and every other path goes under `docs`:

```json
{
  "review-correctness": [
    ".claude/skills/errors-as-values/matching.md",
    ".claude/skills/unthrown/SKILL.md",
    "docs/code-style/errors.md"
  ]
}
```

becomes

```json
{
  "review-correctness": {
    "skills": ["errors-as-values", "unthrown"],
    "docs": ["docs/code-style/errors.md"]
  }
}
```

**`exclude`.** Delete it. Reviewers no longer get a bundle of operator's skill topics and opinions, so there is nothing to drop. To keep a Reviewer away from rules that do not fit the project, say so in `project-context`.

**`design-system-library`.** Delete it. The design system library says what it is in `project-context` instead, for example: "This repository is the Mystique design system library. Report no `design-system-gap`, and report a `design-system-bypass` only in `dev/**`, the paths that use the library as an app does."

The `adrs` map keeps its shape. The file also takes the settings that were CI inputs in 2.x: `project-context`, `accessibility-project-context`, `mutation-testing`, `mutation-install`, `mutation-time-limit`, `quality-checks`, now a list of check names, and `wait-for-checks`. It adds `gate.commands`, the commands a local review runs first, and `reviewers`, which turns on the opt-in `comment-sicko` Reviewer.
A CI input you still set wins over the file, with a warning annotation that asks you to move it.

### The review workflows require `bot-login`

Set the round caller's `bot-login` input to the login your post job's App posts as, such as `terzo-frontend-automation[bot]`:

```yaml
with:
  bot-login: ${{ vars.AGENT_REVIEW_BOT_LOGIN }}
```

A Round reads only the Rounds that login posted, so a Round with no `bot-login` fails its plan job, and the post job fails a Round planned as another login than its App.

### Your GitHub App reads fveracoechea/operator

The post job installs the operator release a Round ran from that release's tag in fveracoechea/operator, with a token minted from your App's key, since its permissions grant no package read.
Install your App on fveracoechea/operator with read access to its contents, or the post job fails and no Round is posted.

### The Mystique facts come only from the settings file

In 2.x the accessibility Reviewer got the Mystique facts from the `accessibility-project-context` input's default.
In 3.0.0 an input left at its default is not passed, so a project that wants those facts puts them in `.github/agent-review.json`:

```json
{
  "accessibility-project-context": "This project uses the Mystique component library, built on shadcn and Base UI, which bakes in ARIA roles, keyboard navigation and focus management. Catch custom or raw HTML markup that bypasses Mystique and loses that built-in accessibility, and suggest the Mystique component that would have covered it."
}
```

### Other changes to the review

- A Reviewer that gives no report fails the Reviewers job, and the post job holds the Round until "Re-run failed jobs" retries it. On the run's third attempt the Round posts that Reviewer as not completed.
- The five Reviewer jobs (`correctness`, `frontend-quality`, `architecture`, `performance` and `accessibility`) are one job, `Review the round`. A branch protection rule that requires one of the old checks by name waits forever, so remove those checks from the rule.
- `review-poster.yml`, its action and the `review-inputs` action are deleted. Nothing in a caller names them.
- `operator workflow code-review` runs the review on your working tree or a pull request, with the same Reviewers as CI. A local run needs `gate.commands` in the settings file, or it stops before any model call.
- The optional `AGENT_REVIEW_RECORDS_KEY` secret signs the Round's Step Records, so pull request code in a mutation shard cannot hand the post job a record. Without it nothing changes. [`docs/agent-review.md`](agent-review.md#records-key) has the setup.
- No Reviewer reviews a lockfile, a snapshot or a source map.
- The review and `operator workflow comment-cleanup` no longer leave out a `repos/` folder. To keep one out, list it in the settings file: `"vendored": ["repos/"]`.
- An `adrs` entry in the settings file needs at least one path and one Reviewer.
- A failed gate command is never replayed from a Step Record, and a gate command is stopped after 20 minutes.
- `--continue` together with `--records fresh` is a usage error.
- A working tree snapshot keeps a ref under `refs/operator/snapshots/` in your repository.
- A Round's "Not posted" list counts each finding a Reviewer reports again after the bot resolved its thread.
- A new `operator workflow code-review --pr N` run reads the pull request's head again, so it reviews a commit pushed since your last run.
- A mutation shard job that stops early, as at its time limit, records the survivors it had found. The Round lists them and requests changes, and still says the shard did not complete.
- A finding whose line GitHub takes no comment on is posted as a comment on its whole file, so it has a thread to answer and a later Round resolves it. It stays only in the review body when GitHub takes no comment on the file either.

## The ADR review comment has no `VERDICT:` line

`adr-review.yml` and `adr-review-poster.yml` keep their jobs, job names, secret, permissions and the required check `Post the ADR review / Post the ADR review`.
The comment keeps its marker and its `github-actions[bot]` author, so an open failure comment is still edited to "Passes".
A failure now lists each file's findings with the check each one breaks, in place of the `VERDICT: FAIL` report, so a script that reads the `VERDICT:` line reads the check's conclusion instead.
The numbering checks now always run and are Blocking: the title's number matches the file name, the numbers run with no gap or repeat, and every `ADR-NNNN` named exists. A pull request whose ADRs break one fails the review where it passed before.

## Skills

### The mystique skill expects `@terzo-ai/mystique` 2.40.0

The mystique skill follows `terzo-ai/mystique` at `v2.40.0`. A project on an older version gets guidance for components and props it does not have, starting with `MonoTag`, so upgrade `@terzo-ai/mystique` to 2.40.0 or later with this release.

### The Reviewers read their inputs from `review-rules`

The five Reviewer agent files no longer say where a Reviewer's inputs are. The `review-rules` skill does, and the Reviewers load it from your base commit.
Run `skills add fveracoechea/operator` again and merge the result before the first Round on this release, or the Reviewers read an older `review-rules` that names `/tmp` files that do not exist.

### `no-comments` replaces `nuke-comments`

The `no-comments` skill holds Comment Sicko's rulebook, and `nuke-comments` is gone.
Run `skills add fveracoechea/operator` again, or replace `nuke-comments` with `no-comments` wherever your project names it, such as its `CODE_STYLE.md`.
The sweep scripts are gone: `operator workflow comment-cleanup` runs them as Steps.
