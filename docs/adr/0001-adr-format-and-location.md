# ADR-0001: ADRs live in one directory at the repo root, in the house shape

## Status

Accepted - 2026-08-26, in the work tooling before the fork (ADR-0021). Amended 2026-12-22: the suite restarted once, at the fork. Amended 2026-12-23: a shared project guide defines the house shape for authors and reviewers.

## Context

The repo needed a place for the decisions that shape it, and a form that would be kept to.
Agents that explore a repo look for decisions in the layout the `domain-modeling` skill prescribes, and a layout of our own would hide them.
The one-paragraph form chosen first drifted: written in the same change as the implementation, a record named files, flags and scripts, and went stale on the next rename.

## Decision

Operator is a single-context repo: one glossary at the root and one ADR directory.
One file per decision, numbered sequentially from 0001 with no gaps.
A number is never reused or changed, and a superseded record retains its path and body, apart from the one restart at the fork, which left the earlier records in the history before it.
Supersession changes only the predecessor's Status so old references remain valid and readers can find the replacement.
Authors and reviewers use the same project ADR guide outside the numbered collection. Its house shape records the decision and rationale, so the record stays true when the code moves. It takes precedence over the general guidance in `domain-modeling`.
A decision earns a record when it is hard to reverse, surprising without the context, and the result of a real trade-off.
When one of the three is missing, it belongs in a commit message or an issue.

## Consequences

- A fact the record leaves out gets a home before the record is saved: the README for what an operator of the tool needs, a comment at the code for a gotcha bound to one place.

Related: ADR-0021 (the fork started the numbering over at 0001).
