# Write project-specific agent instructions

## Write `AGENTS.md` as a flat list

Follow Operator's root `AGENTS.md` format: one short bullet per instruction, with no headings or nested lists.
Start each bullet with the action. Link to a local file when the details belong there.
Use the format for new instructions and preserve existing project guidance when merging.

For example, when the project has these files and scripts:

```md
- Read [`CODE_STYLE.md`](CODE_STYLE.md) before writing or reviewing code.
- Read [`LLMS.md`](LLMS.md) for scope, design and trade-offs.
- Run `bun run verify` before handing back changes.
- Run `bun run test` to check behavior changes.
```

Use the project's actual commands and link paths. Add workspace checks and constraints such as generated paths only when they apply.
Point to `operator --help` if contributors need to discover Operator commands.
Name an available skill only when it applies to a specific project task.
Have `CLAUDE.md` import `@AGENTS.md`; preserve existing instructions and avoid circular imports.

## Route tasks through Code Style

Use [Operator's `CODE_STYLE.md`](https://github.com/fveracoechea/operator/blob/main/CODE_STYLE.md) as a format example.
Start with one line that tells readers how to use the file.
Group tasks separately from upstream references.
For each task, name the skill, topic or doc to read. Add project conventions and example paths where they help.
Use the project's own tasks and tools. Keep rules already enforced by lint in the config.

Add concise pointers for choosing and running tests (focused and fast), reproducing defects, selecting collaborators and investigating mutation survivors.
Point to installed `testing` for strategy and to a representative local test when one exists.
If `testing` is absent, link to valid project or runner guidance where possible and report the missing Skill in the setup plan. Omit unresolved Skill references.

```md
# Code style

Use the skill or reference for your task.

## Pick the task

- Placing code, creating a module or a sub-module, or checking an import: `/deep-modules`.
- Designing a function's parameters or a module's interface: `/deep-modules`, topic `interface-design.md`.

## Read the current upstream docs

- Bun runtime and APIs: [Bun llms.txt](https://bun.com/llms.txt).
```

For Bun projects, include these links in `CODE_STYLE.md`:

- Runtime and APIs: [Bun llms.txt](https://bun.com/llms.txt).
- Type checking and tests: [bun check](https://bun.com/docs/runtime/check.md) and [bun test](https://bun.com/docs/test.md).
- Linting and formatting: [bun lint](https://bun.com/docs/lint.md) and [bun fmt](https://bun.com/docs/format.md).

For projects that use TanStack, point to local examples first.
For a change to a TanStack API, name the relevant topic shipped with the installed package and the project's `intent` script if it has one.
Use the installed types and upstream docs for the pinned version if there is no matching topic.
For example, Router search changes can use `@tanstack/router-core#router-core/search-params` when the installed package ships it.

When the project uses both Effect and TanStack Query, add this Code Style entry:

- Effect reads in TanStack Query: installed `deep-modules` skill, topic `effect-query.md`. For a Start server function, use `effect-query-start.md`.

Link relevant upstream docs or `llms.txt` for the rest of the detected stack.

Check `package.json` for `operator.codeStyle` limits; defaults are 80 lines and 160 characters per line.
Only reference skills installed under `.agents/skills` or `.claude/skills` in Code Style.
The validator resolves those project paths even when the agent has global skills.
Run `operator code-style` and resolve findings against the installed skills and actual conventions.
