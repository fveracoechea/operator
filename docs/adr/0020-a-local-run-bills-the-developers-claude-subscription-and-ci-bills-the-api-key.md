# ADR-0020: Local runs use OpenCode's signed-in model by default, and CI uses the API key

## Status

Accepted - 2026-12-18, in the work tooling before the fork (ADR-0021).
Amended 2026-12-23: Direct OpenCode agents inherit OpenCode's default model.
Amended 2026-12-23: Local Workflows inherit the existing service's default model and provider connection.

## Context

Every Domain-specific Agent names an Anthropic model in its agent file, and the embedded OpenCode host ran it on the API key wherever it ran (ADR-0015).
Developers use Claude subscriptions on their machines and hold no API key there, and an API key with a monthly limit, once spent, stopped every review in CI and could not be worked around from a developer's machine.
OpenCode's Claude Agent provider runs Claude Code on the developer's own Claude Code login.
It gave a local run the developer's Claude login, but an embedded host could not use providers the developer had already connected in OpenCode.

## Decision

A run's Model Source chooses where its model comes from: `service`, `api-key` or `subscription`.
It follows the Profile unless the run names one: `local` uses the existing OpenCode service and `ci` uses the API key.
Every Operator GitHub workflow passes the `ci` Profile, so CI never needs a developer's login.
A host that sets none runs on the API key, so a new entry or a test that forgets it fails safe.

Local Workflows and direct use in OpenCode inherit OpenCode's resolved default model and provider sign-in.
The Workflow selects the model before identifying its agent's Step Records and uses that selection for its sessions, so a model change causes the Step to run again.
The developer can explicitly choose the subscription or the API key instead; these Workflow sessions still use the embedded host.

On a subscription, an Anthropic model runs as its Claude family alias through Claude Agent, with the variant kept as the effort.
The embedded host connects Claude Agent to the Claude Code login itself, since its own empty home holds no OpenCode login, and waits until the model is listed before a session starts.

## Consequences

- A local agent-backed run needs the existing service and its Operator plugin, or an explicit embedded Model Source (ADR-0015). Deterministic Workflows do not need a provider connection.
- A spent API key still stops CI, but a developer can review locally with any provider already signed in to OpenCode.
- An explicit subscription run still needs Claude Code and its login, and the family alias can be newer than the model CI pins.

## Alternatives considered

Run the Reviewers through Claude Code's print mode on a subscription.
Rejected because it brings back the second agent runtime that ADR-0015 removed, and Claude Agent gives the same login through the one host.

Pin the exact model on the subscription.
Rejected because Claude Agent lists only the models Claude Code offers, which name a family alias for the newest model and not the pinned id.

Choose the source from whether an API key is set.
Rejected because a developer with a key in their shell would bill it without choosing to, and CI would run on whatever login a runner happened to have.

Related: ADR-0015 (the host and Profiles a Model Source applies to). ADR-0016 (the Model Source in the record key).
