# ADR-0020: A local run bills the developer's Claude subscription, and CI bills the API key

## Status

Accepted - 2026-12-18, in the work tooling before the fork (ADR-0021).
Amended 2026-12-23: Direct OpenCode agents inherit OpenCode's default model.

## Context

Every Domain-specific Agent names an Anthropic model in its agent file, and the embedded OpenCode host ran it on the API key wherever it ran (ADR-0015).
Developers use Claude subscriptions on their machines and hold no API key there, and an API key with a monthly limit, once spent, stopped every review in CI and could not be worked around from a developer's machine.
OpenCode's Claude Agent provider runs Claude Code on the developer's own Claude Code login.
It hands Claude Code only OpenCode's tools, with every built-in Claude Code tool off and no Claude Code settings loaded, so the host's Profile rules and its report tools work as they do on the API key.

## Decision

A run's Model Source says who pays for its models: `api-key` or `subscription`.
It follows the Profile unless the run names one: a `local` run bills the subscription and a `ci` run bills the API key.
Every Operator GitHub workflow passes the `ci` Profile, so CI never needs a developer's login.
A host that sets none runs on the API key, so a new entry or a test that forgets it fails safe.

On a subscription, an Anthropic model runs as its Claude family alias through Claude Agent, with the variant kept as the effort.
The embedded host connects Claude Agent to the Claude Code login itself, since its own empty home holds no OpenCode login, and waits until the model is listed before a session starts.
Direct use in the developer's own OpenCode follows its resolved default model, because OpenCode already owns model selection and provider sign-in there.
The developer can explicitly choose the subscription or the API key instead.

The Model Source is the seam where a Workflow chooses its provider.

## Consequences

- A local run uses Claude Code's current model for the family, which can be newer than the model the agent file pins, so a local review can differ from a CI review of the same change until the pin moves.
- A local Workflow run on the subscription needs a recent Claude Code and its login.
- The Model Source is part of a Step Record's agent key, so a run never replays a record from the other source (ADR-0016).
- A spent API key still stops CI, but a developer can review a pull request locally on the subscription.

## Alternatives considered

Run the Reviewers through Claude Code's print mode on a subscription.
Rejected because it brings back the second agent runtime that ADR-0015 removed, and Claude Agent gives the same login through the one host.

Pin the exact model on the subscription.
Rejected because Claude Agent lists only the models Claude Code offers, which name a family alias for the newest model and not the pinned id.

Choose the source from whether an API key is set.
Rejected because a developer with a key in their shell would bill it without choosing to, and CI would run on whatever login a runner happened to have.

Related: ADR-0015 (the host and Profiles a Model Source applies to). ADR-0016 (the Model Source in the record key).
