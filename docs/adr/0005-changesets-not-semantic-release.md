# ADR-0005: Changesets, not semantic-release

## Status

Accepted - 2026-08-26, in the work tooling before the fork (ADR-0021). Amended 2026-12-23: changeset verification runs locally.

## Context

semantic-release computes a version from conventional commit types.
In this repo most commits touch skills, and a feature commit on a skill was, at the time, a feature of the skills and not of the published CLI, so a version computed from commit types was computed from the wrong history.
A path filter to correct it would leave the commit type and the published version in disagreement on purpose.

## Decision

Operator releases with changesets: nothing publishes unless an author writes a changeset saying what changed and how far the version moves.
The author, not the commit history, decides what a change does to a consumer.

## Consequences

- Release is opt-in, so a real change publishes nothing if its changeset is forgotten. Authors verify locally that consumer-facing changes have a changeset.

## Alternatives considered

semantic-release.
Reopening it means answering again how commit types describe a repo whose commits are mostly prose.

Related: ADR-0009 (one version for the whole repo, which made every skill change a changeset). ADR-0022 (changesets version the release that JSR and the Nix flake ship).
