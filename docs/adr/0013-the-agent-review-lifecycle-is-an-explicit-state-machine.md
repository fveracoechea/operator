# ADR-0013: The agent review lifecycle is an explicit state machine

## Status

Accepted - 2026-11-13, in the work tooling before the fork (ADR-0021).

## Context

The agent review keeps its state on the pull request, in the round markers, the reviews and the `needs-human` label.
No module named the states that these give, and the rules that move a pull request between them sat in four places.
The plan job and the post job each worked out the stop at the round limit.
Three rules each checked in their own way whether a round read all of the live head: the removal of the poster's own `needs-human`, the reason a round does not approve, and the dismissal of the poster's earlier requests for changes.
Three fixes in a row each changed the conditions of one of these rules, and one fix had to restore a condition that an earlier fix dropped.

## Decision

The agent review lifecycle is an explicit state machine: a closed set of states, a closed set of events, and one pure decision from the pair to a transition, its effects, or a refusal.
The same state, event and round facts always give the same transition, the same effects, or the same refusal.

A pull request under agent review is in one of six states, read from what GitHub stores:

- `none`: no round has posted.
- `changes`, `approved` or `comment`: what the last round posted.
- `person`: the pull request has `needs-human`.
- `stopped`: a round at the round limit left a blocker open, and a person takes over.

`stopped` wins over `person`, so a person who removes `needs-human` does not start the rounds again.

Two events move a pull request:

- `plan`, when a push starts a round. Its effect is to run the round or to stop it.
- `post`, when the post job concludes the round. Its effects are the review event, the labels to add and remove, the review request, the dismissal of the poster's earlier requests for changes, and the escalations. A pull request that stopped is refused.

One pure decision takes the state, the event and the round's facts. It reads no GitHub, git, file or clock.
Each event has an ordered rule table, and the first matching row decides.
Each fact that more than one row reads has one name and one definition, such as "the round read all of the live head" or "an unfinished mutation shard may hide a blocker".
The jobs gather the facts and apply the effects, and they decide nothing.

The states and the events are Effect Schema tagged unions, because the state is decoded from what GitHub stores, and the effects are a tagged enum.
The decision is a nested Effect `Match`: an exhaustive match over the state, then a match over the events that state accepts.
No branch catches every state, so a new state does not compile until each event has a decision for it.
A refusal is a typed error that names the state, the event and the reason.

No Round is held for a malformed finding, because a Reviewer's report is decoded while its model can still fix it, so no finding of unknown tier reaches the decision (ADR-0015).
No Reviewer asks a person for a diff too large to read, because the code-review Workflow has no size limit for a Reviewer to skip a diff at (ADR-0018).

## Consequences

- A change to how a round concludes is a change to a row or to a named fact, and the table test shows it as one changed row.
- The machine still reads the stop from the last round's number, so a change to the round limit changes the state of a pull request that already stopped.
- The refusals of the post job, such as a round that a later post overtook, stay outside the machine for now.

## Alternatives considered

A guard chain in each job, as before.
Rejected because the plan job and the post job then repeat the same rule, and two predicates for one fact drift apart.

A generic state machine library.
Rejected because the machine has two events and fixed facts, and a library adds a dependency and callbacks for no rule it would remove.
Effect has no state machine module of its own.

A catch-all branch across states.
Rejected because a new state then compiles with no decision.

Related: ADR-0018 (the code-review Workflow that runs the machine). ADR-0015 (a report decoded in its session, which leaves no malformed finding).
