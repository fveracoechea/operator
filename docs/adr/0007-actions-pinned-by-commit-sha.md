# ADR-0007: Actions are pinned by commit SHA

## Status

Accepted - 2026-08-26, in the work tooling before the fork (ADR-0021).

## Context

Third-party actions were first pinned by exact version tag, which accepted the exposure that follows: a tag is a name its owner can move, so a retagged release reaches jobs that hold write access to the repository and to packages, with no diff and no review.
Operator enforces immutability on its own tags and cannot on anyone else's.

## Decision

Each third-party action is pinned to a full commit SHA, with the version it resolved to as a trailing comment.
A SHA is the only ref in git that nobody upstream can repoint, so the exposure is closed rather than trusted away.
The comment carries the readability the tag was chosen for, and it is a comment because it has no authority: a stale comment misleads a reader but cannot change what runs.

The pin applies to actions this repo does not own.
Operator's own reusable workflows and actions are referenced at its default branch on purpose, so a fix reaches every caller without a release.
There the pull request that changes them is the review.

## Consequences

- A reviewer cannot verify a SHA by reading it, so trust moves from the diff to whatever resolved the SHA.
- A SHA has no upgrade path of its own, so a pinned action receives no fixes, security fixes included, until someone bumps it. Nothing automates that bump yet.
- A push to Operator's default branch changes every caller's CI on its next run, with no review on the caller's side.

Related: ADR-0004 (the immutability Operator can enforce, on its own tags). ADR-0018 (the review's reusable workflows float at the default branch).
