# ADR-0015: Domain-specific Agents judge, deterministic Steps act, and Workflows run on OpenCode

## Status

Accepted - 2026-11-25, in the work tooling before the fork (ADR-0021).
Amended 2026-12-23: Local Workflows can run on the developer's signed-in OpenCode service.

## Context

Every LLM call went through Claude Code: the review bots ran a GitHub Action around it, and other tools spawned its CLI.
The bots' limits were Claude Code's flags, and a bot wrote its findings to a file that the poster checked only after the session ended, so a malformed finding was dropped.
The same model that judged the code also wrote files the poster read, and a local run of a review could not reproduce what CI posted.
The goal was several narrow LLM roles beside deterministic checks, run the same way in CI and on a developer's machine.

## Decision

A Domain-specific Agent only judges.
It returns a typed report, and any code change it proposes is data in that report.
It never changes the checkout and never posts, in any Profile.
Deterministic Steps do every side effect: git, posts to a pull request, lint, tests, mutation testing and applying changes.
The Workflow's code fixes the Step order and the fan-out, so a model never decides what runs next.

Domain-specific Agents run on OpenCode only, in CI and locally.
Claude Code keeps what it has for local development, its Hooks and installed skills, and runs no Domain-specific Agent.

A Workflow is one TypeScript program that runs unchanged in CI, locally and in any later host.
Every difference between two runs is an explicit input, such as the Review Target, the Profile, the Step selection and the project's settings file.
A Workflow reads no CI variable and imports no GitHub Actions toolkit, and lint holds both, so a GitHub workflow is a thin caller that turns its inputs and event into flags.

The Step boundary is a report tool.
An OpenCode session has no structured output, so each Domain-specific Agent ends by calling its own report tool, whose input OpenCode decodes against the Step's result Schema.
A report that does not decode goes back to the model as an error, and the model retries.
The tool has no side effect, and the Workflow reads the decoded report from the session.
The agent then writes the same report as Markdown in its final message, because a parent OpenCode session receives only a child's last message, so a developer and a parent session read the same text.

A Profile, `ci` or `local`, sets a Domain-specific Agent's tool rights, and only where its Workflow runs chooses it.
An agent's own file never names a Profile, and nothing infers the Profile from the environment.
The host joins one agent with one Profile and puts the Profile's rules after the agent's, so a Profile can only narrow.
`ci` allows reading the checkout and the report tool.
`local` adds the web, reads outside the repo, read-only GitHub, shell commands that verify, a scratch folder and the explore subagent, and no other subagent.
A local shell is a guardrail and not a boundary, so the Workflow runs local agents in a detached worktree and fails an agent's Step when the tracked tree changed.
A `local` session runs with the developer's environment and may reach the web, so the `local` Profile keeps no secret in that environment from the model, and only `ci`, which allows neither a shell nor the web, does.
The command line defaults to `local`, the code default stays `ci`, and Operator's own GitHub workflows pass `ci` explicitly, so a host that never sets a Profile fails safe.

CI Workflow sessions run on an embedded OpenCode host that loads no project or user configuration, so a pull request cannot add tools, plugins or permissions to a Reviewer.
Local Workflow sessions default to the developer's existing OpenCode service, because it owns provider sign-in and model selection (ADR-0020).
The tool starts the same Workflow command a developer runs from a terminal.
The Workflow creates its own sessions and uses an Operator plugin to scope their tools and report tools, including when they delegate.
This requires the Operator plugin at the session's location before the first prompt.
Local Workflows on the service share its user and project configuration and trust its loaded plugins; the Profile and its tool allowlist are not isolation from that environment.
The embedded host remains available locally with an explicit Model Source.

Each Domain-specific Agent is also an agent mode and a subagent in the developer's own OpenCode, with the `local` Profile.
That direct use is not a Workflow run and writes nothing to disk.
A durable report comes from a Workflow run.

## Consequences

- A malformed finding goes back to its model inside the session instead of being dropped after it.
- A Claude Code user runs a Workflow from the command line, since no Domain-specific Agent runs inside Claude Code.
- A local run may find more than CI through the `local` Profile, never less, and only a replay of CI's Step Records reproduces CI exactly (ADR-0016).
- A new tool for a Domain-specific Agent is a Profile change, reviewed as a security fact with its own test.

## Alternatives considered

Always start a separate embedded host.
This gives CI its isolation, but locally would require a separate provider connection or a tool-capable inference API that reuses the service's connection without hosting the session.

A findings file that the agent writes, as the review bots did.
Rejected because a file is checked only after the session ends, so a malformed finding is lost, where a report tool's decode error reaches the model while it can still fix it.

Related: ADR-0014 (Effect runs the Workflow, Bun does its IO). ADR-0016 (each Step's decoded result is a Step Record). ADR-0018 (the code-review Workflow on this host). ADR-0020 (who pays for a Domain-specific Agent's model).
