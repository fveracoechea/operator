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
- Writing an Effect service, its `make`, Layers, errors, settings or tests: `/deep-modules`, topic `effect.md`.
- Designing a function's parameters or a module's interface: `/deep-modules`, topic `interface-design.md`.
- Writing or changing a test, or killing a surviving mutant: `/unit-testing`.
- Sorting, filtering or looping over an array, a Set, a Map or an object: `/collections-and-iteration`.
- Writing or editing a comment: `/no-comments`.
- Fixing a lint error whose obvious fix is wrong: `/lint-fixing`.
- Writing or changing an oxlint rule in the `operator` plugin: `/lint-fixing`, and Oxc's docs at https://oxc.rs/llms.txt.
- Recording a decision, or changing code an ADR in `docs/adr/` covers: `/adr`.
- Reviewing code, or citing a team opinion: `/engineering-opinions`.
- Making a design or architecture decision, or choosing a tool: `/my-opinions`.
- Reviewing a pull request by number or URL: `/pr-review`.
- Changing what a Reviewer reports in its findings: `/review-rules`.

## OpenCode

- The SDK and the Plugin API: https://opencode.ai/llms.txt.
- The Effect SDK: https://opencode.ai/docs/build/sdk/effect.md.
- Effect plugins: https://opencode.ai/docs/build/plugins/effect.md.
- The pinned types under `node_modules/@opencode/sdk` decide when the docs describe a newer version.
- OpenCode's config for this repo, such as the formatter: `docs/opencode-setup.md`.
