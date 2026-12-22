# ADR-0017: Commands use Effect's CLI, and Effect Schema is the one schema library

## Status

Accepted - 2026-11-24, in the work tooling before the fork (ADR-0021).

## Context

Commands first parsed with the runtime's argument parser and one zod schema each, with a help renderer and parser glue of our own, because every CLI library surveyed kept its own flag definition beside the schema.
The rebuild then moved the code onto Effect, whose core package ships a CLI module and a Schema module.
Keeping zod would have left two schema libraries in one codebase, one for Command input and one for Step results, Plugin options and the review's findings.
Effect's separate CLI package still required the previous major version of Effect, so it could not be used beside the OpenCode SDK.

## Decision

Operator goes Effect all the way.
Every Command is built with the CLI module in Effect's core package, and `operator workflow` is a tree of subcommands with one subcommand per Workflow.
Effect Schema is the only schema library in Operator's own TypeScript: Command input, Plugin options, lint rule options, Step results and the review's findings.

A Workflow's subcommand writes its flags by hand and decodes what they build with the Workflow's input Schema.
It also takes the whole input as JSON, decoded through the same Schema, for programs, and the two forms together fail.

Each Command's name, flags, exit codes and machine-read output are public contracts, and contract tests pin them.
A usage error exits 1 and never 2, because Claude Code reads a hook's exit 2 as a blocking error.
Each expected failure's exit code lives on its error, so a Command's exit code is part of its typed errors.
Help text and messages that a person reads are free to change.

Skills that guide Consumer Projects keep their own advice, such as the zod forms for a project that uses zod, because this decision covers Operator's own code only.

## Consequences

- Operator owns no help renderer or parser glue, and Effect's CLI decides how help reads.
- A Workflow's flags and its input Schema are two descriptions of one input. Every run decodes what the flags build, so a flag that no longer fits the Schema fails when it runs, with the Schema's error.
- The CLI moves with Effect's version, which Operator pins (ADR-0014).

## Alternatives considered

The runtime's argument parser and zod.
Rejected because it keeps a second schema library and a hand-owned renderer in an Effect codebase.

Effect's separate CLI package.
Rejected because its latest release required the previous major version of Effect, which would install two copies of Effect.

Related: ADR-0014 (Effect owns the CLI). ADR-0009 (a new Command is a minor release).
