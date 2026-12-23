# ADR-0006: Single Home, not Shadow

## Status

Accepted - 2026-08-26, in the work tooling before the fork (ADR-0021).

## Context

The text of a Vendored Skill needed to change.
The obvious move was Shadow: author a skill with the same name in an authored category and have it win.
The skills CLI resolves a duplicate name by first seen in raw directory order, with no authored-over-vendored rule.
Directory order differs by filesystem, so a shadow looked correct on macOS and silently lost on Linux, in CI and on consumer machines.

## Decision

Every skill has exactly one Canonical Location, and no two skills share a name, after lower-casing, anywhere in the tree.
A change to an upstream's Vendored Skill is expressed one way: drop the name from the Vendor Allowlist and author a skill of that name.
Deleting the rival copy, rather than arbitrating between two, takes directory order out of the load-bearing path on every filesystem.

## Consequences

- A vendor-to-authored move changes the Skill Path, which a consumer project reads as a deletion, so it ships as a breaking change.
- The tree is checked for duplicate names in CI, so a collision fails before it reaches a consumer.

Related: ADR-0009 (what a moved Skill Path does to the version).
