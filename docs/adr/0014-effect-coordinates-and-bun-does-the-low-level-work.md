# ADR-0014: Effect coordinates, and Bun does the low-level work

## Status

Accepted - 2026-11-25, in the work tooling before the fork (ADR-0021).

## Context

Operator's TypeScript was rebuilt on Effect, with Workflows that run Steps, time out sessions and replay results.
Effect ships its own platform services for files, paths and processes, and Bun, already Operator's only runtime, ships native APIs for the same jobs.
With both in reach, one job could be written two ways, and a coding agent would pick either.
Coding agents get one predictable way to implement each thing, so the result is easy to review.

## Decision

Effect coordinates.
It owns the Workflow and Step runner, concurrency, timeouts, typed errors, Schema, Layers at the seams that have a second implementation, and the CLI.

Bun does the low-level work.
Its native APIs for the shell, files, globs, hashing, processes and HTTP run inside plain functions, and one Effect operation wraps each of them once, so the rest of the code sees an Effect with a typed error.
Operator's code never calls Effect's platform services for files, paths or processes, and a restricted-imports lint rule holds it.

Operator pins Effect and its Bun platform package to the exact Effect version the OpenCode SDK pins, so one copy of Effect installs.
The SDK depends on its own exact Effect version, and a second copy beside it crashes the embedded host.
Operator forces no version on the SDK, because a package manager applies a forced version only in the project that declares it, never in a project that installs Operator.

## Consequences

- A module that wraps a Bun API is tested against the real thing, such as a temporary directory, and its callers fake it with a Layer.
- Effect moves only when the OpenCode SDK moves, so an Effect feature newer than the SDK's pin waits for an SDK release.
- A test fails the build when Operator's Effect pin differs from the SDK's, or a second copy of Effect installs.

## Alternatives considered

Effect's platform services for files, paths and processes, run on Effect's Bun platform layer.
Rejected because Bun's APIs already do these jobs in the runtime Operator requires, and two ways to read a file is a choice a coding agent makes differently each time.

A newer Effect than the SDK's, forced onto the SDK.
Rejected because the forced version holds only inside the Operator repo: a project that installs Operator gets two copies of Effect, and every Workflow that starts the embedded host fails.

Related: ADR-0002 (Bun is the only runtime). ADR-0011 (every tool Operator runs runs under Bun). ADR-0016 (the Step Record store is one of these wrappers). ADR-0017 (the CLI is Effect's). ADR-0019 (the vendored copy of Effect's source).
