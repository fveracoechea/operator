# Code style

Read this before you write or review code in operator.
Each line names the skill, topic or doc for one task, and the skill holds the rules.

## Name things from the domain

Operator uses Domain-Driven Design for its strategic half.

- `GLOSSARY.md` is the Ubiquitous Language. Name a type, a function and a module with its terms, and add a term there before you use a new one.
- Naming a module by its subdomain, or decoding a foreign model in an Anti-Corruption Layer: `/deep-modules`, topic `domain-driven-design.md`.
- The tactical half, from Value Objects to Process Managers: the same topic.

## Pick the task

- Placing code, creating a module or a sub-module, or checking an import: `/deep-modules`.
- Writing an Effect service, its `make`, Layers, errors or settings: `/deep-modules`, topic `effect.md`.
- Designing a function's parameters or a module's interface: `/deep-modules`, topic `interface-design.md`.
- Using a Bun API, built-in check, test runner or script: the Bun docs below.
- Choosing a module's test seam, real or fake collaborators, or a test adapter: `/deep-modules`, topic `module-tests.md`.
- Synchronizing a retry or interruption test: `/deep-modules`, topic `effect-retries.md`.
- Deciding whether a test earns its place, checking that it catches a break, or killing a survivor: `/unit-testing`.
- Working test-first or following a red-green-refactor request: `/tdd`.
- Sorting, filtering or looping over an array, a Set, a Map or an object: `/collections-and-iteration`.
- Writing or editing a comment: `/no-comments`.
- Troubleshooting a built-in diagnostic listed by `/lint-fixing`: follow its Topic File. For an `operator/*` diagnostic, follow the pointer in the message.
- Writing or changing an oxlint rule in the `operator` plugin: the Oxc docs below.
- Recording, amending or superseding a decision: `/domain-modeling`, then the [ADR guide](docs/adr-guide.md) before writing.
- Reviewing code, citing an opinion, making a design or architecture decision, or choosing a tool: `/my-opinions`.
- Reviewing a pull request by number or URL: run `operator workflow code-review --pr <number>` from the pull request's repository.
  For a URL, use the number after `/pull/`. Show the draft in `review.md` and wait for the developer's approval before posting.
- Changing what a Reviewer reports in its findings: `/review-rules`.

## Read the current upstream docs

APIs move faster than pretraining. Check the pinned version in `package.json`, then fetch the tool's `llms.txt` and read only the pages the task needs.

- Bun runtime and APIs: [Bun llms.txt](https://bun.com/llms.txt).
  Reach for the Bun API before a `node:` one, and say why beside any `node:` import that remains.
- Type checking and tests: [bun check](https://bun.com/docs/runtime/check.md) and [bun test](https://bun.com/docs/test.md).
- Linting and formatting: [bun lint](https://bun.com/docs/lint.md) and [bun fmt](https://bun.com/docs/format.md).
- Oxlint and Oxfmt: [Oxc](https://oxc.rs/llms.txt).
- Effect: `repos/effect/LLMS.md`, before any web page (see `AGENTS.md`).

## OpenCode

- The SDK and the Plugin API: https://opencode.ai/llms.txt.
- The Effect SDK: https://opencode.ai/docs/build/sdk/effect.md.
- Effect plugins: https://opencode.ai/docs/build/plugins/effect.md.
- The pinned types under `node_modules/@opencode/sdk` decide when the docs describe a newer version.
- OpenCode's config for this repo, such as the formatter: `docs/opencode-setup.md`.
