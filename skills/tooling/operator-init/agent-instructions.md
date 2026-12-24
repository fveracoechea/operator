# Write project-specific agent instructions

## Write `AGENTS.md` as a flat list

Follow Operator's root `AGENTS.md` format: one short bullet per instruction, with no headings or nested lists.
Start each bullet with the action. Link to a local file when the details belong there.
Use the format for new instructions and preserve existing project guidance when merging.

For example, when the project has these files and scripts:

```md
- Read [`CODE_STYLE.md`](CODE_STYLE.md) before writing or reviewing code.
- Run `bun run verify` before handing back changes.
- Run `bun run test` to check behavior changes.
```

Use the project's actual commands and link paths. Add workspace checks and constraints such as generated paths only when they apply.
Point to `operator --help` if contributors need to discover Operator commands.
Name an available skill only when it applies to a specific project task.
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
