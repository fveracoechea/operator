# ADR-0021: Operator is a one-time renamed fork of Francisco's work tooling

## Status

Accepted - 2026-12-22. Decided in #463.

## Context

Operator had grown its own agent orchestration, with supervising and worker agents, a device database and Herdr panes as workers, and it cost more to run and to change than the work it coordinated.
The tooling Francisco builds at work had, by its 3.0.0 release, the parts he wanted on every project: Workflows on an embedded OpenCode host, Domain-specific Agents, Policies behind Claude Code Hooks and the OpenCode Plugin, the structure and code style checks, mutation testing and the deep-module lint rules.
That tooling belongs to the employer, so its skills, settings and release serve the employer's projects, and Francisco had no personal copy of it.
The skills the two repos shared had drifted, and Operator held the newest edits.

## Decision

Operator is a one-time fork of the work tooling at its 3.0.0 release, renamed to Operator everywhere a name shows: the command, the run folder, the settings key, the lint rule ids, the service keys and the environment variables.
The fork copies the files, not the history, and Operator's own CLI, orchestration and device state leave.
Operator's version of every shared skill wins over the work tooling's, and the parts that only serve the employer leave.
The ADRs start over at 0001: the records that still hold come over, renumbered, and the rest stay in the history before the fork.

Operator does not track the work tooling.
A later change there reaches Operator only when Francisco ports it by hand, as an ordinary change here.

## Consequences

- Each idea worth sharing costs a hand port, and the two codebases drift wherever nobody ports.
- A pre-fork decision's Status keeps its date and says it came from the work tooling; the discussion behind it is not linked from this repo.
- Nothing migrates or reads the device state of Operator's old orchestration. The upgrade doc says what to remove by hand.

## Alternatives considered

Tracking the work tooling as an upstream, with a remote and regular merges.
Rejected because the rename touches nearly every file, so every merge conflicts, and each merge would bring back the parts that serve only the employer.

Keeping Operator's orchestration beside the forked tree.
Rejected because the orchestration was the cost the fork removes.

Related: ADR-0001 (the ADR suite this fork restarted). ADR-0022 (how the forked tree ships).
