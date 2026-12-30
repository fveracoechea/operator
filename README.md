# Operator

**Shared skills and workflows for coding agents.**

Operator is Francisco Veracoechea's toolkit for OpenCode, Claude Code and GitHub.
Use it to set up TypeScript projects, run the same checks across repos and coordinate agents that review pull requests.

<img width="1600" height="689" alt="An operator at a bank of monitors in The Matrix" src="https://github.com/user-attachments/assets/800655fa-8603-47d5-9f2e-6cf0b56dcad6" />

The name comes from _The Matrix_, where the operator loads programs and guides the crew.

## Get started

Install the CLI and device skills with [Nix and Home Manager](https://github.com/fveracoechea/operator/blob/main/LLMS.md#nix-flake) or [JSR and Bun](https://github.com/fveracoechea/operator/blob/main/LLMS.md#jsr-with-bun).

```sh
operator --help
```

| Task                        | Start here                                                                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Set up a TypeScript project | Open the project in OpenCode, type `@operator-init` and review the proposed changes before applying them.                                                            |
| Add skills to a repo        | Copy them with the command below or [sync them by pull request](https://github.com/fveracoechea/operator/blob/main/LLMS.md#sync-skills-in-github-actions).           |
| Enable agent checks         | Follow the [OpenCode setup](https://github.com/fveracoechea/operator/blob/main/docs/opencode-setup.md) or run `operator claude-hooks list` for Claude Code settings. |
| Share lint and format rules | Use the [oxlint and oxfmt configs](https://github.com/fveracoechea/operator/blob/main/LLMS.md#shared-lint-and-format-config).                                        |
| Prepare new Herdr worktrees | Run `operator herdr link`. It copies missing ignored root `.env` and `.env.*` files and installs dependencies when a Bun lockfile exists.                            |

To copy skills into a project without installing the CLI, run this from its root:

```sh
bunx skills add 'fveracoechea/operator#v6.0.1' \
  --skill '*' --agent claude-code --agent opencode --copy -y
```

Use the tag you want from [GitHub Releases](https://github.com/fveracoechea/operator/releases) and commit the copied skills.
See the [4.0 upgrade guide](https://github.com/fveracoechea/operator/blob/main/docs/upgrading-to-4.md) for Operator 3.x or the [6.0 upgrade guide](https://github.com/fveracoechea/operator/blob/main/docs/upgrading-to-6.md) for changes to the ADR workflow.

## Run the review bots on your pull requests

Five reviewers check correctness and security, frontend quality, architecture, performance and accessibility.
The first round reads the whole pull request.
Later rounds check open threads and new changes.

```mermaid
sequenceDiagram
    participant PR as Pull request
    participant Plan as Plan job
    participant Review as Reviewers
    participant Post as Post job
    PR->>Plan: New commit
    Note over Plan: Wait for required checks
    Plan->>Review: Assign reviewers
    Review->>Post: Return findings
    Post->>PR: Publish the review
```

Use the [pull request review setup](https://github.com/fveracoechea/operator/blob/main/docs/agent-review.md) or the [ADR review workflow](https://github.com/fveracoechea/operator/blob/main/.github/workflows/adr-review.yml) for changes to architecture decisions.

## Work on Operator

Use the Bun version in [`.bun-version`](https://github.com/fveracoechea/operator/blob/main/.bun-version).

```sh
bun install --frozen-lockfile
bun run ./src/bin.ts --help
bun run verify
bun run test
```

**Coding agents:** Read [LLMS.md](https://github.com/fveracoechea/operator/blob/main/LLMS.md) for repository layout, commands, config examples and workflow details.
