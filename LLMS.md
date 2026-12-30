# Operator project decisions

Operator helps TypeScript maintainers share guidance, checks and review Workflows across repositories.
Its main users are the people who maintain those repositories and the coding agents that work in them.

## Long-term vision

Give TypeScript maintainers a solid foundation for agentic engineering: reusable Skills, development tooling and guardrails that help coding agents get consistent, verifiable results across repositories.
As a practice proves useful across projects, share it as a Skill when it needs judgment or turn it into a deterministic check when the rule can be stated precisely.
Maintainers choose which practices to adopt and decide what their projects accept.

## Project boundaries

- **Share guidance; leave adoption with the project.** OpenCode and Claude Code are the [Supported Agents](GLOSSARY.md#agents).
  OpenCode hosts Domain-specific Agents, and Claude Code uses Skills and Hooks.
  A Consumer Project can adopt those pieces independently and keep its runner, test schedule and merge policy.
  [`operator-init`](skills/tooling/operator-init/SKILL.md) proposes local changes for approval and leaves CI to a separate decision.
- **Keep model choice with the project.** Use [OpenCode's model and provider configuration](docs/opencode-setup.md#model-selection) for agent-backed Workflows.
  Provider-specific integrations can be optional; a Workflow must not require a particular AI model provider.
- **Build for Francisco's setup.** Francisco Veracoechea is Operator's sole owner and chooses what to maintain based on his own setup.
  Ideas from other users are welcome without creating a support obligation.
  Francisco may reuse useful ideas from Operator in other projects.
- **Keep one product.** Bun runs the TypeScript sources directly, so a CLI change belongs in the root package and does not need a build target.
  A second workspace earns its place when there is a second publishable artifact.
  See [Bun as the runtime](docs/adr/0002-cli-is-bun-only.md), [the root manifest](docs/adr/0003-one-root-manifest.md) and [JSR and the flake](docs/adr/0022-operator-ships-through-jsr-and-the-nix-flake.md).
- **Choose the smallest durable form.** Put judgment and examples in a Skill.
  Prefer a rule or check when software can reliably make the same decision.
  Give each Skill [one Canonical Location](docs/adr/0006-single-home-not-shadow.md) so project installs and Operator's Dogfood Links use the same guidance.
  Treat a published Skill Path as a contract and use [the release policy](docs/adr/0009-one-version-for-operator.md) to size changes and document migrations.
- **Keep shared checks narrow.** The shared [Oxlint config](docs/adr/0010-operator-ships-a-shared-oxlint-config.md) ships Operator rules.
  Consumer Projects choose their built-in and framework-specific rules, so a new check can target a real invariant without imposing Operator's own verification stack.
- **Keep judgment separate from execution.** A [Domain-specific Agent judges and returns a typed report](docs/adr/0015-domain-specific-agents-judge-deterministic-steps-act-and-workflows-run-on-an-embedded-opencode-host.md).
  Steps run checks, write files and publish results.
  A new Reviewer can flag a problem, but a proposed fix or post belongs in a Step with the appropriate approval.
  Persist decisions that later runs must replay as [Step Records](docs/adr/0016-every-step-writes-a-step-record-that-a-later-run-replays.md).
- **Keep review policy outside the change it judges.** Read review guidance and settings from the trusted base.
  Jobs that execute pull request code do not get publishing credentials.
  Local agent-backed Workflows use the signed-in OpenCode service by default and trust its configuration.
  The [embedded host](docs/opencode-setup.md#model-selection) keeps Workflow sessions separate from that configuration.
  See the [review trust split](docs/adr/0018-the-code-review-workflow-runs-the-review-and-its-ci-jobs-keep-a-trust-split.md).
- **Keep test decisions with the project.** Mutation Testing is opt-in and uses the [project's test script and beside tests](docs/adr/0012-mutation-testing-runs-the-project-test-script-on-beside-tests.md).
  For example, a project that promises an ordering can opt into broad mutation selection without changing whether survivors block a review.
  See the separate [CLI](src/commands/mutate.md) and [review settings](docs/agent-review.md#mutation-testing).

## Out of scope

- **Supporting non-TypeScript projects.** Tooling and setup cover TypeScript, including the TypeScript parts of mixed-language projects.
  Skills and principles can be useful outside TypeScript without extending that support.
- **Building a general-purpose coding agent.** Operator builds Workflows for specific maintenance tasks.
  The agent hosts own the coding session.
- **Maintaining Claude Code Hooks long term.** Remove the current Hook integration and keep Skills available in Claude Code.
  OpenCode remains the host for agent-backed Workflows and runtime guardrails.
- **Owning a project's toolchain or CI.** Operator integrates with the project's existing runner and checks.
  The project owns its dependencies, test schedule and merge policy.
- **Automating maintainer decisions.** Workflows can run checks and publish review findings under the project's policy.
  Choosing what to build, accepting trade-offs and setting merge criteria belong to maintainers.
- **Commercializing Operator.** Operator is a personal toolkit and will not become a commercial product.

## Find the source of truth

Use [AGENTS.md](AGENTS.md) for repository instructions, [Code Style](CODE_STYLE.md) for coding and testing guidance, and the [glossary](GLOSSARY.md) for domain terms.

| If you are changing…           | Start here                                                                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| A CLI command or integration   | [Command definitions and docs](src/commands/), then the [`src/bin.ts`](src/bin.ts) entry point.                                         |
| A Workflow or a Reviewer       | [Workflow definitions](src/workflows/), [agent prompts](opencode/agents/) and the [review guide](docs/agent-review.md).                 |
| A shared rule or Skill         | [Lint rule registry](src/oxlint-plugin.ts), [Skill sources](skills/) and [maintenance tooling](tooling/README.md).                      |
| A Consumer Project integration | [Installation and setup](docs/setup.md), [OpenCode setup](docs/opencode-setup.md) or [Claude Code Hooks](src/commands/claude-hooks.md). |
| A Release                      | [Release policy](docs/adr/0009-one-version-for-operator.md) and [publication checks](docs/release-setup.md).                            |
