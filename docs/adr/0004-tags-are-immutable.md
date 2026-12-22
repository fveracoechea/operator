# ADR-0004: Tags are immutable

## Status

Accepted - 2026-08-26, in the work tooling before the fork (ADR-0021).

## Context

A consumer project pins Operator by tag name, and its lock records the name and not the commit it resolved to.
A moved tag therefore changes what every consumer receives on its next update, with no error and no diff to review.
A policy stated only in a document is stated and not upheld.

## Decision

A tag, once pushed, is never moved or deleted.
A repository ruleset enforces this on every tag, while creation stays open so releases are unaffected.
A bad release is replaced by a new tag, never corrected in place.

## Consequences

- A tag that points at a version nobody can install cannot be fixed, so the release publishes the package first and cuts the tag second.
- A retired tag stream keeps resolving forever, and a consumer moves its pin by hand.

Related: ADR-0007 (Operator cannot enforce this on tags it does not own, so third-party actions are pinned by commit SHA). ADR-0022 (the Nix flake input names a tag too).
