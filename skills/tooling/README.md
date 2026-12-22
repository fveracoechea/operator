# Tooling

Skills the Frontend team writes and hand-edits, for the tools a repo is built with: the runtime, the language, the linter, the module boundaries.

Every skill here has exactly one home, so no name in this directory appears under `vendor/` as well.
Write to the portable frontmatter floor, `name`, `description`, `license`, `compatibility`, and `metadata`, because opencode drops every other field without a word.
The frontmatter `name` and the directory name are the same string.
A skill detects the package runner from the lockfile instead of naming one, because a consumer may be on Bun or on npm.
`bun run lint:skills` fails on a hard-coded `npx`, `bunx`, `pnpm`, `yarn`, `npm` or `bun` command in inline code, a fenced block, or a script.
A line that must name one, such as a demo of an npm-only package, carries `runner-ok` in a trailing comment with the reason.
The `add-screenshots` skill also sets `disable-model-invocation: true`, because it edits a PR body and must run only when someone types its name. OpenCode drops that field, so the skill's first line repeats the rule.
`chief-of-staff` and `performance-highlights` set the same field, because each runs only when Francisco types its name.

- **[add-screenshots](./add-screenshots/SKILL.md)** - Capture before and after screenshots of a PR's UI changes from two URLs and embed them in the PR body.
- **[adr](./adr/SKILL.md)** - Use when recording an architectural decision, when an existing ADR in docs/adr looks stale against the code, or when a change contradicts an ADR.
- **[chief-of-staff](./chief-of-staff/SKILL.md)** - Pursue a long-running goal in a single session by co-ordinating subagents.
- **[collections-and-iteration](./collections-and-iteration/SKILL.md)** - Use when code sorts, filters or looks up in an array, `Set` or `Map`, or loops over a collection or an object.
- **[deep-modules](./deep-modules/SKILL.md)** - Use when adding or changing a feature in a TypeScript app: a screen and its data, where new or shared code goes, a sub-module, an Effect service or its Layers, error handling in a module, or a module test.
- **[engineering-opinions](./engineering-opinions/SKILL.md)** - Use when you write or review code against the team's engineering opinions, or cite a team opinion in a review finding.
- **[lint-fixing](./lint-fixing/SKILL.md)** - Use when a lint error or warning has a gotcha the obvious fix misses: `complexity`, `max-lines`, `import/no-namespace`, `promise-function-async`, `switch-exhaustiveness-check`, `no-unsafe-type-assertion`, `unbound-method`, `no-abusive-eslint-disable`, or a React Compiler bailout.
- **[my-opinions](./my-opinions/SKILL.md)** - Use when making a design or architecture decision, reviewing code or a PR, choosing a tool, or writing a spec, PR body, or review comment.
- **[no-comments](./no-comments/SKILL.md)** - Use before writing or editing a comment in any code, when the user wants comments cut, or when auditing a Comment Sicko report.
- **[performance-highlights](./performance-highlights/SKILL.md)** - Update Francisco's yearly performance highlights workbook with his work since the last update.
- **[pr-review](./pr-review/SKILL.md)** - Use when asked to review a pull request by number or URL, or when a review brief names this skill.
- **[review-rules](./review-rules/SKILL.md)** - Use when you are an operator Reviewer that reports findings on a change, or when you change how a Reviewer reports its findings.
- **[unit-testing](./unit-testing/SKILL.md)** - Use when you write, change or review a unit test, decide whether a file needs one, or when a review reports a mutation testing survivor.
