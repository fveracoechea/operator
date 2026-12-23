# Changesets

The author of a change decides what it does to a consumer, so every change that reaches a
consumer carries a changeset.
Write one with `bun run changeset`. A push to `main` with a pending changeset starts the release workflow.

The workflow applies the changeset and publishes after the smoke checks pass.
The release workflow publishes it from the merged commit after that commit passes its checks,
as described in [the retained release instructions](../README.md#release-tooling).
