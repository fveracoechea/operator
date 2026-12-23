# ADR-0010: Operator ships a shared oxlint config as TypeScript that a project spreads

## Status

Accepted - 2026-09-29, in the work tooling before the fork (ADR-0021).

## Context

The projects that use Operator kept most of their code style as prose, and an agent read all of it on every task.
Prose is not deterministic: an agent follows it or not, and a reviewer catches a break or not.
A rule that lint holds needs no prose, but each project wrote and maintained its own lint config, so the same rule drifted apart across projects.
oxlint could load a config file written in TypeScript, and did not resolve a package name in `extends`.
Later, the rebuild on Effect gave Operator's own lint a large set of built-in and Effect rules, and some of those rules conflicted with a consuming project's code.

## Decision

Operator publishes one oxlint config, and a Consumer Project spreads it into its own TypeScript config file.
The project keeps the last word: a rule it sets overrides the shared one.

The shared config holds only Operator's own Lint Rules, with the deep-module rules first.
It ships no built-in oxlint rule and no Effect rule, because which of those run is each project's own choice, so a conflict between such a rule and a project's code is the project's to settle.
A project that uses Effect installs the Effect rules from their own package, so stock oxlint keeps working for every project that does not.
Operator's own config sets the built-in and Effect rules it runs beside the shared ones.

The config is TypeScript, not JavaScript, because the Consumer Projects are Bun projects that run oxlint under Bun, and Bun loads TypeScript from an installed package.
TypeScript is the language everywhere else, and a second language for one file buys nothing when the runtime reads the first.

## Consequences

- A project that runs oxlint under Node cannot load the config, because Node refuses to strip types from a file inside an installed package. Running oxlint under Bun is part of adopting it.
- A built-in rule's message cannot be changed, so the pointer from a built-in rule to its fix is the description of the `lint-fixing` skill, which names the rule.
- A new rule in the shared config reaches every project on its next Operator bump, and can fail its lint that day.
- A project that upgrades from a shared config with built-in rules loses those rules with no lint failure and no warning. The major release notes name them and give the block to paste, and that is the only signal.

## Alternatives considered

A JSON config that a project reaches through `extends` with a path into `node_modules`.
Rejected because the path names the install layout, not the package, so a hoisting change or a workspace move breaks it with no error that names Operator.

A custom complexity rule that skips React components.
Rejected because no component in the projects came near the limit, and a component that does is the case the limit exists for.

Plain JavaScript with JSDoc, so that a project that runs oxlint under Node can load it.
Rejected because oxlint in these projects runs under Bun.

A snapshot export that keeps the built-in rules for a project to spread.
Rejected because it would ship built-in rules under another name, which is what the custom-rules-only config removes.

A failure or a warning when a project lacks a built-in rule it used to inherit.
Rejected because Operator cannot tell a rule the project relies on from one it dropped, and a check that requires the rules would bring them back.

Related: ADR-0011 (every Operator source is TypeScript, and every tool it ships runs under Bun).
