# ADR-0011: Operator is TypeScript only, and every tool it ships runs under Bun

## Status

Accepted - 2026-09-29, in the work tooling before the fork (ADR-0021).

## Context

The repo kept two JavaScript sources in a TypeScript codebase.
The exported formatter config was JavaScript because the formatter ran under Node, and Node refuses to strip types from a file inside an installed package.
The review poster was JavaScript because its workflow ran it with Node.
The lint config had already gone TypeScript on the ground that the Consumer Projects run the linter under Bun (ADR-0010).
Two languages meant JSDoc types beside real ones, a declaration file written by hand, and a typechecker setting that existed for a few files.

## Decision

Every source that Operator authors is TypeScript.
Every tool that Operator runs, or that loads a config Operator ships, runs under Bun: the formatter and the linter in a Consumer Project, the agent adapters that run them after an edit, and the review steps in its GitHub workflows.
A binary whose shebang names Node is started through Bun, never through the shebang, because a machine with Node on its path would otherwise load the config with Node and fail.

## Consequences

- A Consumer Project that runs the formatter under Node cannot load the shared config. Running the formatter under Bun is part of adopting it, as running the linter already is.
- A review GitHub workflow installs Bun in the consumer's job, at the version Operator pins for itself.
- A vendored skill keeps the language its upstream wrote it in.

## Alternatives considered

Keep the formatter config JavaScript, so that a project that runs the formatter under Node can still load it.
Rejected because the Consumer Projects are Bun projects that already run the linter under Bun for the same reason, and a second language for one file costs more than one runtime flag.

Related: ADR-0002 (Bun is the only runtime). ADR-0010 (the lint config, TypeScript for the same reason).
