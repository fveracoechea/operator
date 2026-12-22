# ADR-0022: Operator ships through JSR and the Nix flake

## Status

Accepted - 2026-12-22. Decided in #463.

## Context

Operator is installed on Francisco's own devices and called from the CI of his personal projects, and both public and private repos need to install it.
The work tooling it was forked from published to GitHub Packages, whose npm registry asks for a token with package read even to install a public package, so every machine and every CI job needs a credential.
Operator had already shipped through JSR and a Nix flake, and Francisco's devices install it through the flake.

## Decision

A release that changesets version publishes to JSR and is built by the Nix flake, from the same tagged commit.
JSR is the package registry, because it installs a public package with no credential and publishes with short-lived credentials from CI, so no publishing token is stored.
The Nix flake builds the same sources with the dependencies locked and the release's pinned Bun, and exposes the skills and the OpenCode agents so a device's own configuration links them.
The reusable review workflows install the exact release a run recorded from JSR.
The package publishes first and the tag is cut second, so a tag never names a version nobody can install (ADR-0004).

## Consequences

- JSR's npm compatibility layer drops a package's binary declaration, so a global install from JSR needs a launcher for the `operator` command.
- The Nix dependency lock is generated from Bun's lockfile, and a dependency change regenerates both in one pull request.
- A failed publish after the version merged is retried for the missing channel only, because a published version and a pushed tag are never replaced.

## Alternatives considered

GitHub Packages, as the work tooling published.
Rejected because every install, including a public project's CI, would need a token with package read.

Related: ADR-0005 (changesets version the release). ADR-0002 (the sources ship with no build step). ADR-0018 (the publish job installs the recorded release from JSR).
