# ADR-0009: One version for Operator

## Status

Accepted - 2026-08-31, in the work tooling before the fork (ADR-0021).
Amended 2026-12-29: a skill rename or move with a documented replacement is a minor release.

## Context

The first release design had two streams: the package version for the CLI, and a separately tagged stream for the skills, dispatched by hand.
That rested on reading "the published CLI" as the product, with the skills beside it.
The package describes itself as utilities, scripts, and agent skills, so the skills and the CLI are two directories in one product, and one repo was carrying two numbers that every reader had to hold apart for no gain.

## Decision

Operator carries one version and cuts one tag per release.
The tag is both the version a package manager resolves and the Pin a consumer project names.
The digit describes Operator, and the question it answers is what the release does to a consumer project:

- **major**: a breaking CLI change or a skill removal, rename or move without a direct replacement and documented migration.
- **minor**: a CLI feature, a new command or flag, or a skill renamed or moved with a direct replacement and documented migration.
- **patch**: a skill added, a skill's prose edited, or a CLI fix. A new skill breaks nothing.

A rename or move changes the Skill Path.
The migration identifies the new path and tells Consumer Projects how to update their installs and references.
This lets Operator reorganize skills without a major release when Consumer Projects can keep using the same guidance after the migration.

## Consequences

- Every change to a skill needs a changeset.
- A release that changes only skills publishes a package identical to the last one, at a new version. That is correct: the version identifies the release, and the skills reach a consumer through the tag on that same release.
- A reusable GitHub workflow is delivered by the default branch, not a release, so a change to one needs no changeset.

Related: ADR-0005 (changesets decide the digit). ADR-0004 (a tag is never moved). ADR-0003 (the version coupling accepted there is here made the point). ADR-0007 (Operator's own workflows are named at the default branch).
