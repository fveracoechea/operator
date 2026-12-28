# Tooling

Skills the Frontend team writes and hand-edits, for the tools a repo is built with: the runtime, the language, the linter, the module boundaries.

Every skill here has exactly one home, so no name in this directory appears under `vendor/` as well.
Write to the portable frontmatter floor, `name`, `description`, `license`, `compatibility`, and `metadata`.
The frontmatter `name` and the directory name are the same string.
A skill detects the package runner from the lockfile instead of naming one, because a consumer may be on Bun or on npm.
`bun run lint:skills` fails on a hard-coded `npx`, `bunx`, `pnpm`, `yarn`, `npm` or `bun` command in inline code, a fenced block, or a script.
A line that must name one, such as a demo of an npm-only package, carries `runner-ok` in a trailing comment with the reason.
Manual skills also set `disable-model-invocation: true` and repeat the invocation condition in the body.
`operator-init` names Bun directly because it configures Bun's built-in tools.

- **[add-screenshots](./add-screenshots/SKILL.md)** - Capture before and after screenshots of a PR's UI changes from two URLs and embed them in the PR body.
- **[collections-and-iteration](./collections-and-iteration/SKILL.md)** - Use when code sorts, filters or looks up in an array, `Set` or `Map`, or loops over a collection or an object.
- **[deep-modules](./deep-modules/SKILL.md)** - Module boundaries, test seams and adapters, state machines, and Effect services, retries and interruption.
- **[lint-fixing](./lint-fixing/SKILL.md)** - Non-obvious fixes for built-in diagnostics.
- **[my-opinions](./my-opinions/SKILL.md)** - Use when making a design or architecture decision, reviewing code or a PR, choosing a tool, or writing a spec, PR body, or review comment.
- **[no-comments](./no-comments/SKILL.md)** - Use before writing or editing a comment in any code, when the user wants comments cut, or when auditing a Comment Sicko report.
- **[operator-init](./operator-init/SKILL.md)** - Initialize a TypeScript project with Operator conventions.
- **[review-rules](./review-rules/SKILL.md)** - Use when you are an operator Reviewer that reports findings on a change, or when you change how a Reviewer reports its findings.
- **[unit-testing](./unit-testing/SKILL.md)** - Test value, deliberate breaks, vacuous assertions and mutation testing survivors.

For glossary and ADR work, use the vendored [domain-modeling](../vendor/mattpocock/domain-modeling/SKILL.md) Skill. Read the [ADR guide](../../docs/adr-guide.md) before writing a record.
