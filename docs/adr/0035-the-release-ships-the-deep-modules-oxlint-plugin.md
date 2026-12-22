# ADR-0035: The release ships the deep-modules Oxlint plugin

## Status

Accepted - 2026-12-18.

## Context

The deep-module lint rules were packaged as a standalone Oxlint plugin with its own structure command, and that package was never published.
Two products meant two versions to match, two install paths to document, and a structure command that duplicated the CLI's result and exit conventions.
The Operator CLI is Bun-only, while Oxlint loads plugins in whatever runtime starts it, often Node.
The registry delivery renames the package, so code that names the package from inside itself does not resolve after installation.

## Decision

The Operator release ships the deep-modules plugin as a subpath of the Operator package, so one Operator version is one plugin version.
The plugin keeps its own source directory and its own compiler build, which emits runtime-neutral JavaScript that Node and Bun both load; the release carries that build, its rule guides and its recommended configuration beside each other, so every diagnostic links to a guide inside the installed package.
The structure check is an Operator command that follows the CLI's result conventions and needs no device state.
The CLI imports the plugin's source directly, and the release build points that import at the shipped plugin build instead of transpiling the plugin a second time, so the CLI and Oxlint run the same compiled checker.
The plugin's runtime packages become exact-pinned dependencies of Operator.

## Consequences

- Every Operator install downloads the plugin's runtime packages, also on a device that never lints.
- The release build knows the plugin's source location and rewrites imports into it; a second bundled package would need the same mapping.
- A consumer installs Operator, not a plugin, and pins the Operator version.
- A project that lints installs a second Operator copy beside the device's global release. Only `operator lint structure` is safe to run from that copy, because every other command reaches the device state with the project's pinned version, which ADR-0007 leaves to the global release.

## Alternatives considered

- A package self-reference from the CLI to the plugin subpath was rejected because the registry installs the package under another name, and the declaration build would pull the plugin's sources outside the CLI's root.
- Loading the checker by a computed path at runtime was rejected because it loses the checker's types and hides the dependency from the build that ships it.
- Moving the plugin into the CLI's modules was rejected because the plugin must stay runtime-neutral and loadable by Oxlint on its own.
- Publishing the plugin as its own package was rejected to keep one product with one version.

Related: ADR-0007 (the matched release now includes the plugin), ADR-0031 (the structure command names its next step).
