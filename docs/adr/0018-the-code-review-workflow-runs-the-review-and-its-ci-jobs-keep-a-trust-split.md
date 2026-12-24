# ADR-0018: The code-review Workflow runs the review, and its CI jobs keep a trust split

## Status

Accepted - 2026-11-29, in the work tooling before the fork (ADR-0021). Amended 2026-12-22: the publish job installs the recorded release from JSR. Amended 2026-12-23: ADR review uses the shared house guidance from the trusted Operator installation.

## Context

The review first ran as reusable GitHub workflows: one per bot, each running Claude Code with its prompt written in the file, and one shared poster that held the only write token.
The rules of a Round lived in GitHub workflow files, composite actions and the poster, and a step built a bundle of skills and opinions for each bot to read.
Nothing ran the review on a developer's machine, so a developer could not review their own changes before a push, or reproduce what a Round posted.
The rebuild moved every LLM role onto Domain-specific Agents on an embedded OpenCode host, with Steps whose results are recorded (ADR-0015, ADR-0016).

## Decision

The review is the code-review Workflow: one program that runs the same Steps, Schemas, model and guidance in CI and locally.
Its run state is a Schema tagged union, and one exhaustive match over the current state picks the next Step, with a nested match for each Reviewer.

Five Reviewers keep the bots' scopes and categories, and each Reviewer's report Schema holds its categories, so an off-scope category fails the decode.
The Reviewer that raised a thread judges it in a later Round.
A Consumer Project can opt into a sixth Reviewer, Comment Sicko, which judges the comments a change adds.
Its findings never block, and the verdict ignores it when it gives no report.
No model judges its threads: code resolves one when the comment is gone at the head, because that fact is read from the file.
No LLM re-checks the Reviewers' findings, and the citation and anchor check stays a deterministic Step, so a wrong finding still shows which Reviewer made it.
Two Verification Steps run beside them: a gate on the project's lint, format and typecheck before any model call, and mutation testing when the project turns it on.

In CI, each job runs the same command with a Step selection, and every Step it does not select must replay from the records earlier jobs uploaded, in `strict` mode.
A missing record fails the job, so the job that publishes proves that every earlier Step ran.
The jobs split trust:

| Job                                          | Runs                                                   | Holds                              |
| -------------------------------------------- | ------------------------------------------------------ | ---------------------------------- |
| Plan                                         | the gate and the plan                                  | the records key, when set          |
| Reviewers                                    | every Reviewer, on one embedded host                   | the model key, and the records key |
| Mutation shards                              | one shard of mutation testing each                     | no secret                          |
| Publish, from the default branch after a run | replays everything, then concludes and posts the Round | the App key, and the records key   |

One Reviewer job runs every Reviewer, because a rerun replays the Reviewers that finished and pays only for the one that failed, and each Reviewer has its own timeout.
A Reviewer that gives no report fails the Reviewer job, after the others' records are saved, and the publish job holds the Round while any Reviewer has no record: it fails before posting.
Re-running the run's failed jobs retries only that Reviewer, and the publish job of that attempt posts one complete Round.
The publish job knows the run's attempt from GitHub, and on the third attempt it posts a Reviewer that still has no record as not completed, so a Reviewer that never reports cannot hold a Round forever.
A run is the Round's identity, so a Round posted from a failed attempt would make every retry an already posted Round; holding it keeps the retried findings.
The plan job records the Operator release it ran, and every later job installs that exact release, so the build identity in each record's key matches.
The publish job accepts only a published Operator version, because the records reach it as an untrusted artifact, and it installs that version from JSR (ADR-0022).
It checks out the reviewed commit, because each record's key holds that commit's tree, so the App key sits beside the pull request's files: the job runs none of their code, takes no configuration from them, and leaves no credential in the checkout.
A mutation shard runs the pull request's code, so the publish job takes from a shard only that shard's own mutation result, and never a record of another Step.
A Consumer Project can also set a records key: a secret that the plan, Reviewers and publish jobs hold, and that no mutation shard ever receives.
With the key set, a job that holds it signs every record it writes, replays only a record with a valid signature, and treats any other record as missing.
So only the plan and Reviewers jobs can write a record that the publish job replays, whatever artifact or cache the pull request's code reaches.
The publish job signs the mutation results it takes from the shards, and they never leave that job.
A job that holds the key refuses an Operator release that cannot check a signature.
Without the key, a record is trusted by the name of the artifact it arrives in.

It never replays its read of the pull request's Round state: it reads it live on every run and passes that read into the recorded Step that concludes the Round (ADR-0016).

Consumer Projects call Operator's reusable GitHub workflows, whose inputs, secrets and permissions are frozen contracts.
Those GitHub workflows are thin callers that turn inputs and events into flags, and always pass the `ci` Profile.
Each Round posts one review as the bot, with markers that keep its Round count, threads and answers.
The bot approves a pull request only when its author is on a list that ships inside Operator, so a pull request cannot add its own author to the list.

Reviewers load skills, docs and ADRs themselves from a second worktree at the base commit, so a pull request cannot weaken its own review by editing them.
The head worktree holds only the code under review.

Review settings live in one file in the project, read at the base commit, so a CI run and a local run read the same values.
A CI input that duplicates a setting in the file still wins, with a warning that tells the consumer to move it.
Settings that only publishing needs stay CI inputs.

A local run reviews a Review Target: a pull request, or the developer's working tree against its base branch.
It never reads or writes the bot's markers.
It stops for the developer's Approval of each finding, unless the developer asks it to post at once, and a deterministic Step then posts one review through `gh` as the developer, with no markers.
Only a pull request target can post.

The ADR review is a Workflow of its own, behind its own pair of reusable GitHub workflows.
A Domain-specific Agent uses the Operator installation's `domain-modeling` Skill and house guide in both direct and isolated review, so a proposed change cannot set the rules it is judged against (ADR-0001).
A Verification Step checks numbers, titles and references, and code computes the verdict, which fails exactly on a Blocking finding. Missing trusted guidance leaves the review incomplete.
Its review job holds the model key and a read-only token, and its poster job replays the review job's records and holds the only write token, the pull request's own workflow token.
Its one summary comment carries a marker and that token's author, so a later run edits the failure comment when the review passes.
A local run never posts, because a comment by the developer would not carry the author that CI edits.

## Consequences

- A local run may find more than a Round, through the `local` Profile, and never less. Only a replay of a Round's downloaded records reproduces it exactly.
- A Reviewer's guidance changes with the base branch, never with the pull request under review.
- A frozen caller input that loses its meaning stays declared and is ignored, so no consumer's caller fails on it.
- A records key that the publish job holds and the round does not, or two different keys, leaves the publish job with no record it accepts, so it fails and posts no Round.
- The records key is optional, so a Consumer Project that sets none keeps the weaker rule.

## Alternatives considered

One CI job per Reviewer, as the bots ran.
Rejected because recorded Steps make a rerun of one failed Reviewer free, and one host serves every Reviewer.

An LLM verifier that re-checks every finding.
Rejected because a deterministic check keeps a wrong finding traceable to the Reviewer that made it.

The ADR review as a Reviewer of the code-review Workflow.
Rejected because it would tie the ADR review to the App key, the settings file and Rounds, and judge two subjects in one scope.

A publish job that replays the plan's read of the pull request.
Rejected because the plan's read reaches the publish job as an untrusted record, and replies, labels and resolutions change without a new head, so the job that holds the write token concludes on its own read.

Related: ADR-0013 (the Round lifecycle as a state machine). ADR-0015 (the host and Profiles the Reviewers run on). ADR-0016 (the records each job replays). ADR-0012 (the mutation testing Verification Step). ADR-0007 (Operator-owned refs at the default branch).
