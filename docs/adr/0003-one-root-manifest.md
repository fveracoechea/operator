# ADR-0003: One root manifest, no workspace

## Status

Accepted - 2026-08-26, in the work tooling before the fork (ADR-0021).

## Context

The repo publishes one artifact.
A workspace layout, with the publishable package in its own directory under a root that held only tooling, was set up first.
It bought per-package versioning and cost a second manifest, a split of the dev dependencies between two files, and a nested publish path.

## Decision

A single manifest at the repo root is both the tooling manifest and the published package, because one publishable artifact does not earn a workspace.
The cost is version coupling: the repo version is the package version, so a commit that changes no CLI code can still publish a new version.
That is answered at the release layer, by a changeset guard, and not by the layout.

## Alternatives considered

A workspace, with one package per directory.
It returns as a proposal whenever a second publishable thing is imagined; it earns its place when a second artifact exists, not before.

Related: ADR-0005 (changesets are the guard that decides whether a version publishes). ADR-0009 (the coupling later became the point: skills and CLI share one version on purpose).
