# ADR-0016: Every Step writes a Step Record that a later run replays by key

## Status

Accepted - 2026-11-25, in the work tooling before the fork (ADR-0021).

## Context

A Workflow's Steps include LLM sessions that cost money and minutes, and a CI job that failed for an unrelated reason paid for every session again on its rerun.
The review's CI jobs each ran a part of one review, and nothing proved that the job which posted had seen what the earlier jobs produced.
A developer could not reproduce on their machine the result that CI posted, and a test of a Workflow had no recorded model output to run against.
The review's Round state already lived in markers on the pull request, which people and agents answer in place.

## Decision

The Workflow runner writes a Step Record at every Step boundary, deterministic Steps included, and no Step opts in or out.
A record holds the key and its parts, the encoded input and result, and the start and end times.
An LLM Step's record adds the session, agent, model, variant and token usage.
The transcript is not part of the record.
It stays in the redacted event log, and the record points at it by session.

The key is a hash of:

- the Workflow name and the Step name;
- the input, encoded with the Step's Schema as canonical JSON;
- the Step version: Operator's build identity, plus, for an LLM Step, the Domain-specific Agent's instructions, model, variant, permissions, Profile and Model Source;
- a git tree hash of the checkout, for a Step that reads it, taken from a snapshot of the working tree so uncommitted changes key correctly, and of the base worktree too for a Step that loads guidance from it.

The build identity is the package version in a Consumer Project and the commit when Operator runs from source.
A Profile in the key means a local record never replays as a CI result, and a CI record never stands in for a local run.

The Step's Schema encodes the result and decodes it on read.
A record that no longer decodes is a miss, so the Schema is the version check and records carry no format version.

One run mode governs replay:

- `resume` reuses a matching record and runs the Step on a miss. It is the default in CI and locally, so a rerun does not pay for the model again. The opinion fixtures use it, so a rerun of their CI job pays only for the attempts that left no record.
- `strict` fails on a miss. Tests and a local reproduction of a CI run use it, and a CI job that only replays earlier jobs' Steps uses it to prove they ran.
- `fresh` reads no record and writes new ones, for a new opinion on the same code.

A Step that fails writes no record.
An LLM Step whose session ends without a valid report fails with a typed error that gives the reason: no report, steps exhausted or timeout.
The runner starts no second session, and the Workflow decides whether the failure is fatal.

Records live in one directory under the project, with the same layout in CI and locally, and the directory ignores itself in git.
CI caches it per pull request and uploads it as an artifact, so a developer downloads a run and replays it in `strict` mode.
Operator deletes no record, and a developer may delete the directory.

A Step Record is never lasting state.
The bot's markers on the pull request stay the only lasting Round state, for three reasons: people and coding agents write answers there, the CI cache evicts an entry left unused for a week, and a record travels through a cache and artifacts that a pull request's run can write, so it is untrusted.
A Step that reads that state takes the run's ID in its input, so its record is reused inside one run and never across runs.
The job that publishes a Round never replays its read of that state: it reads the pull request live on every run and passes that read into the recorded Step that concludes the Round.

The runner stays generic and records no "started" state before a Step.
A Step whose side effect is not idempotent checks outside state before it acts instead, as a reconciler observes before it converges.
Apply checks each file against the snapshot it was judged on, and the CI Publish Step finds its own earlier Review by its marker before it posts.

## Consequences

- A change to a Step's Schema, its agent's instructions or Operator's version turns every matching record into a miss, which `resume` runs again and `strict` fails.
- A local post to a pull request carries no marker, so it may repeat after a crash between the post and its record. The developer sees the duplicate and can delete it.
- An idle pull request loses its cached records to eviction and pays for its next run in full, and keeps its Round count, because that lives in markers.
- Local records grow until a developer deletes them.

## Alternatives considered

A "started" record written before every Step, so a rerun knows a side effect may have happened.
Rejected because the runner stays generic, and only the Step that owns a side effect knows which outside state shows that it already happened.

Step Records as the store of Round state.
Rejected for the three reasons above: answers live on the pull request, the cache evicts, and records are untrusted.

Durable execution with Effect's workflow module, so a Workflow can wait past its process for an approval.
Rejected because a Workflow is one pass per event, records give the reuse it needs with a stricter key, and durability needs a cluster engine with a SQL store.

Related: ADR-0015 (the report tool decodes the result a record stores). ADR-0018 (the code-review Workflow's CI jobs replay each other's records). ADR-0013 (the Round state the markers hold). ADR-0020 (the Model Source in the key).
