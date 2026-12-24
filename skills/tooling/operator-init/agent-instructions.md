# Write project-specific agent instructions

## Give agents one starting point

Merge the following into `AGENTS.md` once, adapting commands to the verified project setup:

- Read `CODE_STYLE.md` before writing or reviewing code.
- Run `operator --help` as needed to discover available Operator commands.
- Run `bun run verify` before handing back changes.

Name the project's test command and any workspace-specific checks.
Point tasks to relevant globally available skills by name here.
Keep constraints learned from the project, such as which paths are generated.
Have `CLAUDE.md` import `@AGENTS.md`; preserve existing instructions and avoid circular imports.

## Route tasks through Code Style

Build `CODE_STYLE.md` from actual examples in the project.
For each recurring decision that tooling cannot enforce, give the task, the convention and a path showing it in use.
Keep rules already enforced by lint in the config.

For Bun projects, include these links in `CODE_STYLE.md`:

- Runtime and APIs: [Bun llms.txt](https://bun.com/llms.txt).
- Type checking and tests: [bun check](https://bun.com/docs/runtime/check.md) and [bun test](https://bun.com/docs/test.md).
- Linting and formatting: [bun lint](https://bun.com/docs/lint.md) and [bun fmt](https://bun.com/docs/format.md).

Link relevant upstream docs or `llms.txt` for the rest of the detected stack.

Check `package.json` for `operator.codeStyle` limits; defaults are 80 lines and 160 characters per line.
Only reference skills installed under `.agents/skills` or `.claude/skills` in Code Style.
The validator resolves those project paths even when the agent has global skills.
Run `operator code-style` and resolve findings against the installed skills and actual conventions.
