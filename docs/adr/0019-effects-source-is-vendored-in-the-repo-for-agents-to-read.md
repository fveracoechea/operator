# ADR-0019: Effect's source is vendored in the repo for agents to read

## Status

Accepted - 2026-12-15, in the work tooling before the fork (ADR-0021).

## Context

The rebuild moved the code onto a major version of Effect that was newer than what the agents writing the code had learned.
An agent that wrote Effect from memory wrote the previous major version's API, and a web search returned the same.
The installed package holds declarations and built output, which show a signature but not how upstream composes it, tests it or documents it.

## Decision

Operator keeps a copy of Effect's upstream repository inside its own repository, at the tag of the Effect version Operator pins, because an agent reads the working tree first and trusts it over memory.
The copy is added with `git subtree` and squashed, so it is ordinary tracked files that every clone and every worktree has with no extra step.

The copy is read-only reference.
Operator imports Effect from its package and never from the copy, and no Operator tool lints, formats, typechecks, tests, mutates or reviews it.
A change to the Effect pin moves the copy to the matching tag in the same pull request, so the two never disagree.

The copy is not published: a Consumer Project receives none of it.

## Consequences

- The repository grows by the size of Effect's source for good, and each bump of the pin adds the difference to its history.
- A new tool that walks the tree has to leave the copy out, or it reports upstream's code as Operator's.
- A pull request that bumps the pin carries a large generated diff, which the hosting site collapses.

## Alternatives considered

A git submodule.
Rejected because a clone or a worktree made without the submodule step has an empty folder, and an agent then falls back to memory.

Reading the installed package only.
Rejected because it holds no upstream tests, documentation or agent guide.

Related: ADR-0014 (Effect is the library the copy documents, and Operator pins its version).
