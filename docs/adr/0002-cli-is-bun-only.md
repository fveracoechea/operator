# ADR-0002: The CLI is Bun-only

## Status

Accepted - 2026-08-26, in the work tooling before the fork (ADR-0021).

## Context

The package ships a command-line tool, and the question was whether to compile it before publishing.
A build step brings a generated output tree, a pre-publish step to produce it, and the class of bug where the published output lags the source.
A CLI has no bundler on the consuming side to read compiled output, so a build would buy only those costs.

## Decision

The package publishes its TypeScript sources and runs them with Bun, with no build step.
Every consumer must therefore have Bun installed.
That constraint is recorded on purpose, because reversing it means adding a build pipeline and not editing a file.

## Consequences

- Scripts shipped inside a skill run under Bun too, and may assume it.
- Bun's lockfile is the only lockfile in the repo, and the manifest refuses npm.

## Alternatives considered

A bundler build, as a component library runs.
Rejected because a component library ships to consumers' bundlers, and a CLI has no such consumer.

Related: ADR-0011 (every source is TypeScript and runs under Bun, so shipping types needs no build). ADR-0017 (Commands use Effect's CLI, which runs under Bun with no build). ADR-0022 (both release channels ship the sources Bun runs).
