# Code style

Read this before you write or review code in Operator.
Each line names the skill, topic or doc for one task, and that source holds the rules.

## Name things from the domain

- `GLOSSARY.md` is the ubiquitous language. Name a type, a function and a module with its terms, and add a term there before you use a new one.
- Naming a module by its subdomain, or decoding a foreign model in one capability: `/deep-modules`, topic `domain-driven-design.md`.

## Place code in modules

Features and capabilities live in flat `src/modules/<feature-or-capability>/` directories.
Each module exports one named PascalCase interface object from `main.ts`, and another module imports it only through that `main.ts`.
Small reusable functions that own no feature or capability live in focused `src/lib/` files with beside-tests.
Import their named exports directly, without a barrel or interface object.
Lib code imports no application modules or tooling, and single-use details stay with their module.

- Placing code, creating a module or a sub-module, or checking an import: `/deep-modules`.
- Designing a function's parameters or a module's interface: `/deep-modules`, topic `interface-design.md`.
- Defining or handling an expected failure with `unthrown`: `/deep-modules`, topic `errors-as-values.md`, and ADR-0019.

## Read the current upstream docs

APIs move faster than pretraining. Check the pinned version in `package.json`, then fetch the tool's `llms.txt` and read only the pages the task needs.

- Bun runtime, `bun test`, `Bun.spawn` and `bun:sqlite`: [Bun](https://bun.com/llms.txt). Reach for the Bun API before a `node:` one, and say why beside any `node:` import that remains.
- Oxlint and Oxfmt: [Oxc](https://oxc.rs/llms.txt).
- Boundary schemas: [Zod](https://zod.dev/llms.txt).
- Device state queries and migrations: [Drizzle](https://orm.drizzle.team/llms.txt).
- The Claude Agent SDK: [Claude docs](https://platform.claude.com/llms.txt).

## Pick the task

- Writing or changing a test: `docs/agents/testing/writing-tests.md`.
- Checking a test with mutation testing, or killing a survivor: `docs/agents/testing/mutation-testing.md`.
- Sorting, filtering or looping over an array, a Set, a Map or an object: `/collections-and-iteration`.
- Recording a decision, or changing code an ADR in `docs/adr/` covers: `/adr`.
- Reviewing code, or choosing a tool or a design: `/my-opinions`.

## Fix a lint failure

- `bun run lint` checks application interface syntax, import privacy, library isolation and dependency cycles.
- `bun run lint:modules` checks the filesystem structure. For a missing entry, a missing entry test or a misplaced file, read `packages/deep-modules/docs/structure.md`.
- A `deep-modules/<rule>` failure: read `packages/deep-modules/docs/<rule>.md`.
- Any other custom lint failure: read the topic it names under `docs/agents/lint-fixes/`.
