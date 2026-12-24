# Operator

**Shared skills and checks for coding agents.**

Operator is Francisco Veracoechea's toolkit for OpenCode, Claude Code and GitHub.
Use it to set up TypeScript projects, run the same checks across repos and review pull requests.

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
| Prepare new Herdr worktrees | Run `operator herdr link`. It copies missing ignored env files and installs dependencies when a Bun lockfile exists.                                                 |

To copy skills into a project without installing the CLI, run this from its root:

```sh
bunx skills add 'fveracoechea/operator#v6.0.1' \
  --skill '*' --agent claude-code --agent opencode --copy -y
```

Use the tag you want from [GitHub Releases](https://github.com/fveracoechea/operator/releases) and commit the copied skills.
If you use Operator 3.x, read the [upgrade guide](https://github.com/fveracoechea/operator/blob/main/docs/upgrading-to-4.md) first.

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
bun install
bun run verify
bun run test
```

**Coding agents:** Read [LLMS.md](https://github.com/fveracoechea/operator/blob/main/LLMS.md) for repository layout, commands, config examples and workflow details.
