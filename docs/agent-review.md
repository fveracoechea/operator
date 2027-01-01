# Agent review setup

This is the setup reference for the code review. The [README](../README.md#run-the-review-bots-on-your-pull-requests) says what the review does.

The review is the code-review Workflow (ADR-0018). It runs the same Steps, Schemas, model and settings in CI and on a developer's machine.
Five Reviewers review every change: correctness and security, frontend quality, architecture and patterns, performance, and accessibility.
A project can opt into a sixth, Comment Sicko, whose findings never block.

## The Reviewers

Each Reviewer is a Domain-specific Agent with an agent file in [`opencode/agents/`](../opencode/agents/), and its report Schema holds only the categories in its scope, so an off-scope finding fails the decode and goes back to the model.

| Reviewer id               | Agent file                     | Reviews                                                           |
| ------------------------- | ------------------------------ | ----------------------------------------------------------------- |
| `review-correctness`      | `correctness-reviewer.md`      | defects and security holes                                        |
| `review-frontend-quality` | `frontend-quality-reviewer.md` | React and UI quality, and the use of the design system            |
| `review-architecture`     | `architecture-reviewer.md`     | placement, module depth, the ADRs, code style and release hygiene |
| `review-performance`      | `performance-reviewer.md`      | waterfalls, loading, collection work and re-renders               |
| `review-accessibility`    | `accessibility-reviewer.md`    | focus, keyboard, ARIA, labels, landmarks, motion and contrast     |
| `comment-sicko`, opt-in   | `comment-sicko.md`             | comments the change adds that its code should say instead         |

The roster, in [`src/modules/review/roster.ts`](../src/modules/review/roster.ts), maps each id to its agent file.
Each agent file names the operator skills and the [`my-opinions`](../skills/tooling/my-opinions/SKILL.md) it reads, and `bun run lint:skills` checks that every reviewed opinion has one Reviewer that owns it.

A Reviewer reads the code from a detached worktree of the head, and loads skills, docs, ADRs, `AGENTS.md` and `CODE_STYLE.md` from a second worktree at the merge-base, so a pull request cannot weaken its own review by editing them.
A head `opencode.json` cannot add MCP servers, plugins or permissions to it.

## Rounds

In CI the review runs in Rounds, and each Round posts one review as the bot.
Opening the pull request, marking it ready and each push start a Round. A draft starts none.
Round 1 reviews every line the pull request adds. A later Round has each Reviewer judge the open threads it raised, and raise new findings only on the lines changed since the commit it last read. A Reviewer with no such line and no thread skips the Round.
After Round five with a blocker still open, the Round asks a person and the Rounds stop.

The review follows fixed rules, and the model never chooses it:

- A blocker, or a mutant that survives mutation testing, requests changes.
- A Round with no blocker approves only when approval is on and the author is on the approval list. Otherwise it posts a comment that says why.
- A fixed trigger, such as a change to a workflow, the lint config, a skill or an ADR's decision, adds `needs-human` and asks the review team.

The Round's state lives only in the hidden markers of the bot's reviews and threads, so a pull request keeps its Round count, threads and answers from the 2.x review.

### The jobs of a Round

A consumer wires two caller workflows, whose files are in the header comments of [`agent-review.yml`](../.github/workflows/agent-review.yml) and [`agent-review-post.yml`](../.github/workflows/agent-review-post.yml).
Each job runs `operator workflow code-review --profile ci` with the Steps it owns, and replays every other Step strictly from the Step Records of the jobs before it:

1. **Plan the round**, with no secret, waits for the quality checks on the head commit, reads the pull request's earlier Rounds and plans the Round.
2. **Review the round** runs every Reviewer on one embedded OpenCode host, with only the model key, `ANTHROPIC_API_KEY`.
3. **Mutation testing (shard k/4)**, when the project turns it on, runs beside the Reviewers with no secret.
4. **Post the round** runs from the default branch once the round workflow completes. It reads the pull request live, concludes the Round and posts it as the App. It is the only job that writes.

A Reviewer that gives no report fails the Reviewers job, and the post job holds the Round: it fails and posts nothing.
"Re-run failed jobs" on the round replays the Reviewers that reported and retries only the others, and the post job of that attempt posts one complete Round.
On the run's third attempt, the post job posts a Reviewer that still has no report as not completed, and the Round does not approve.

Every job installs the operator release that the plan job recorded, from JSR, with no token.
Each job uploads its Step Records as an artifact, kept for 7 days, which anyone with read access to your repository can download. They hold the Reviewers' reports, never a token.

### The wait for checks

A Round waits for your quality checks on the head commit before any Reviewer runs.
By default it waits for each check whose name holds the whole word lint, format or typecheck, case-insensitive, such as "Lint, Format, Knip, Typecheck" or "Typecheck", and not "Check oxlint rule drift".
Name the checks instead with `quality-checks`, as GitHub lists them on the commit.
When one fails, no Round runs. The plan job passes, and its summary says which check failed.
A cancelled check gets 2 minutes for a newer run of it to appear, because a CI that cancels superseded runs cancels a check that it runs again.
The plan job fails when a named check does not appear within 2 minutes, when no check matches, or when checks still run after 20 minutes, so a renamed job never disables the review without a sign.
Set `wait-for-checks` to `false` to run the Round at once.

## Set up CI

### What a personal repository needs

A repository under a personal account needs these, each one explained below:

- A GitHub App that you own, installed on the repository, with the repository permissions Contents read and Pull requests read and write. The post job mints its token with only those two. The App needs no access to fveracoechea/operator, because every job installs operator from JSR, which is public.
- The repository variable `AGENT_REVIEW_APP_CLIENT_ID`, the App's client ID, and the repository variable `AGENT_REVIEW_BOT_LOGIN`, the App's slug followed by `[bot]`, such as `my-app[bot]`.
- The repository secrets `AGENT_REVIEW_APP_PRIVATE_KEY`, a private key of the App, and `ANTHROPIC_API_KEY`, the model key of the Reviewers job and of the ADR review. Prefer an environment for the App key, as [The App key](#the-app-key) says.
- Optional: the repository secret `AGENT_REVIEW_RECORDS_KEY`, and the repository variable `AGENT_REVIEW_APPROVAL` set to `on`.
- The two caller files from the header comments of [`agent-review.yml`](../.github/workflows/agent-review.yml) and [`agent-review-post.yml`](../.github/workflows/agent-review-post.yml), with `bot-login: ${{ vars.AGENT_REVIEW_BOT_LOGIN }}` in the round caller.
- No `review-team` input. A personal repository has no teams, and the empty default asks nobody.

### `bot-login`

Set the round caller's `bot-login` input to the login the post job's App posts as, such as `my-app[bot]`.
A Round reads only the Rounds that login posted, so a Round with no `bot-login` fails its plan job, and the post job fails a Round planned as another login than its App.

### Permissions

The round caller grants `contents: read`, `pull-requests: read`, `issues: read` and `checks: read`, also with mutation testing or the wait for checks off.
GitHub checks the permissions of every job when the run starts, so a caller that grants less gets a startup failure on every Round.
The post caller grants `contents: read`, `actions: read` and `pull-requests: read`, because GitHub rejects a called job that asks for more than its caller grants.

### The App key

The post job mints a GitHub App token, and the caller gives the App key in one of two ways:

- **From an org or repository secret.** The caller passes `AGENT_REVIEW_APP_PRIVATE_KEY: ${{ secrets.AGENT_REVIEW_APP_PRIVATE_KEY }}` under `secrets`, and the App ID or client ID in the `app-id` input or the `AGENT_REVIEW_APP_CLIENT_ID` variable. No environment is involved.
- **From an environment that only the default branch may deploy to.** The environment holds the `AGENT_REVIEW_APP_PRIVATE_KEY` secret and the `AGENT_REVIEW_APP_CLIENT_ID` variable. The caller sets `environment` to its name and passes `AGENT_REVIEW_APP_PRIVATE_KEY: ${{ secrets.AGENT_REVIEW_APP_PRIVATE_KEY }}` under `secrets`, because GitHub gives a called job an environment secret only when the caller passes it.
  `secrets: inherit` also works, but it hands every org and repository secret of the caller to the operator workflow at `main`.

The post job fails with an error that names both forms when it finds no key.

**The environment is the stronger setup.**
Any workflow in your repository can read an org or repository secret, also a workflow that a pull request branch edits.
An empty `environment`, the default, names no environment, so GitHub creates none.
A name that does not exist yet creates an environment with no branch policy, so create it and limit it to the default branch first.
A caller can also name a main-only environment and pass the key from an org or repository secret. The environment then limits the post job to the default branch, but the org or repository key stays readable by any workflow in your repository.

### Records key

Each job of a round hands its results to the next as Step Records in artifacts and a cache, and a mutation shard runs your pull request's code, which could try to upload a record under another job's artifact name.
The optional `AGENT_REVIEW_RECORDS_KEY` secret closes that: the plan and Reviewers jobs sign each record they write, they and the post job replay only a signed record, and no mutation shard ever receives the key (ADR-0018).
Generate a value with `openssl rand -hex 32`, save it as a repository or organization secret, and pass it in both callers as `AGENT_REVIEW_RECORDS_KEY: ${{ secrets.AGENT_REVIEW_RECORDS_KEY }}` under `secrets`.
Without the secret nothing changes.
Add it to both callers in one change. With the key in the post caller alone, or with two different values, the post job finds no signed record, fails, and posts no round.
A round already running when you add or change the key is not posted, so push again or re-run it.
A key under 32 characters fails each job that gets it, as does a round whose operator release is from before signed records.

### Approval and the review team

Approval here is the bot's approving review on GitHub, a Round's verdict, and not the Approval Step of a local run.

The post job approves a Round with no open blocker only when the repository variable `AGENT_REVIEW_APPROVAL` is `on` and the run is on the default branch. Any other value posts the same review as a comment.
It also approves only a pull request whose author is on the approval list in [`src/modules/review/approval.ts`](../src/modules/review/approval.ts), compared without case. A clean Round by any other author posts a comment review that says so.
The list lives in operator, so to add or remove a person, open an operator pull request.

When a pull request needs a person, the post job adds `needs-human`, mentions the `review-team` input, and asks that team of an organisation's repository for a review.
An empty `review-team`, the default, mentions and asks nobody.
The Round never approves while `needs-human` is on, and removes the label only when its own login added it last.

Turn on "Dismiss stale pull request approvals when new commits are pushed" in your repository, or a push after the bot's approval merges on that approval before its Round ends.
A fork or Dependabot pull request gets no secrets, so it gets no Round.
A pull request that changes its round workflow gets one comment review, `needs-human` and the review request instead of a Round.

## Settings

Review settings live in `.github/agent-review.json`, read at the merge-base, so a CI run and a local run read the same values and a pull request cannot change its own settings.
The file decodes strictly: a key it does not know fails the run.

| Key                                              | Value                                                                                                        |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `project-context`                                | Project facts for every Reviewer but accessibility.                                                          |
| `accessibility-project-context`                  | Project facts for the accessibility Reviewer.                                                                |
| `quality-checks`                                 | The checks a Round waits for, as a list of names. Unset waits for the default match.                         |
| `wait-for-checks`                                | `false` runs a Round without waiting for the checks.                                                         |
| `gate.commands`                                  | The commands a local run runs before any Reviewer, in order.                                                 |
| `mutation-testing`                               | `true` runs mutation testing in the Round.                                                                   |
| `mutation-selection`                             | `focused` (default) checks decisions, arithmetic and block removal; `broad` also checks values and ordering. |
| `mutation-enforcement`                           | `strict` (default) requests changes for survivors. `advisory` reports them without blocking.                 |
| `mutation-install`                               | The command that installs the project's dependencies for mutation testing.                                   |
| `mutation-time-limit`                            | The minutes each mutation testing shard may take, 20 by default.                                             |
| `review-correctness`, and each other Reviewer id | That Reviewer's own guidance: `skills`, a list of skill IDs, and `docs`, a list of doc paths.                |
| `adrs`                                           | ADRs that Reviewers other than architecture check, with the paths each covers.                               |
| `reviewers`                                      | The opt-in Reviewers to run, today only `comment-sicko`.                                                     |
| `vendored`                                       | The folders the review and `comment-cleanup` leave out, such as `["third-party/"]`. None when unset.         |

```json
{
  "project-context": "An invoicing app on TanStack Start.",
  "gate": {
    "commands": [
      "bun install --frozen-lockfile",
      "bun run lint",
      "bun run typecheck"
    ]
  },
  "review-correctness": {
    "skills": ["errors-as-values"],
    "docs": ["docs/code-style/errors.md"]
  },
  "reviewers": ["comment-sicko"]
}
```

A Reviewer loads its guidance from the merge-base as pointers its first message lists, never as a bundle, so there is no size limit and nothing to exclude.
A round caller input that duplicates a setting still wins over the file, with a warning annotation that asks you to move it into the file. An input left at its default is not passed.

### ADRs

The architecture Reviewer reads every ADR in `docs/adr`.
To have another Reviewer check an ADR, map it under `adrs`, with the paths it covers and the Reviewers that check it:

```json
{
  "adrs": {
    "docs/adr/0030-phased-local-state-is-a-state-machine.md": {
      "paths": ["**/*.tsx"],
      "reviewers": ["review-frontend-quality"]
    }
  }
}
```

When a change touches a path an ADR lists, each Reviewer it names reports one check for it: the change holds it, breaches it, or does not touch it. A breach is also a finding that cites the ADR.

### Comment Sicko

Add `"reviewers": ["comment-sicko"]` once the project adopts the `no-comments` skill.
Comment Sicko reviews only the comments the change adds or changes. Each deletion it proves comments-only posts as a suggestion block, which applies with one click, also from a fork, and each symbol that should say what its comment says posts as a Reshape Flag.
Its findings never block, and its threads resolve once the comment is gone at the head.

### Mutation testing

With `mutation-testing` on, the Round runs [`operator mutate`](../src/commands/mutate.md) in 4 shards beside the Reviewers, with no model, dealt by each unit's cached run time.
Round 1 mutates the lines the pull request changes. A later Round starts at the newest passing Round when its commit is still in the head's history and its selection matches.
A changed test, a changed selection or an older marker with no recorded selection starts the run at the pull request base again.
When only the beside test changes, even if it just loses an assertion, the Round checks the whole unit. If the source also has changed lines, it checks those lines.
The Mutation Testing Row shows the effective selection and survivor count, with the findings underneath.
To keep the previous broad selection, upgrade Operator, then set `"mutation-selection": "broad"` in the base branch's `.github/agent-review.json`.
The head's `operator.mutate.selection` setting applies to the standalone Command only.
By default a single survivor requests changes, regardless of the Command's score threshold.
For a new setup that reports survivors without blocking, merge these settings into `.github/agent-review.json` on the base branch:

```json
{
  "mutation-testing": true,
  "mutation-enforcement": "advisory"
}
```

Enforcement alone never enables Mutation Testing. Existing projects need no change to retain strict review. To migrate, upgrade Operator before adding the new key; older versions reject unknown settings. Set `strict` or remove the key to restore blocking.
Advisory findings remain in the review and the Round marker records `survivors`. With no other blocker or hold the review can approve. A later Round retests advisory survivors rather than advancing its baseline past them.
A failed baseline or interrupted shard keeps earlier findings and reports why it did not complete. In either mode the review can only comment or request changes, never approve.
Units with no beside tests (`untested`) and suites that ran no tests (`not tested`) are listed separately and do not block review.
The shards install your dependencies with `mutation-install`, `bun install --frozen-lockfile` by default.
A local `--pr` review runs the shards in the pull request's head worktree and installs there with `mutation-install` too, so a rerun after an interrupted run has its dependencies.

## Profiles

A Domain-specific Agent runs under a Profile, which sets its tools:

- **`ci`**: read, grep and glob the checkout, load its skills and call its report tool, nothing else. Every operator GitHub workflow passes `--profile ci`, and a host that sets no Profile gets `ci`.
- **`local`**, the CLI's default: also the web, read-only `gh`, the shell commands that verify such as `bun test`, scripts in `.operator/scratch/`, and the `explore` subagent. It never changes the checkout and never posts.

So a local run may find more than a Round, and never less.
The gate follows the Profile too: `ci` waits for the head commit's checks, and `local` runs `gate.commands` on the reviewed code and stops before any model call when none is configured.
A pull request's commands run in a fresh worktree of its head, so list the install command first when the others need dependencies.

## Run it locally

`operator workflow code-review` reviews your working tree, with uncommitted and untracked files, against its merge-base with origin's default branch, or the branch `--base` names.
`--pr <number>` reviews a pull request.
With `--pr`, the project's `gate.commands` run on the pull request's head, so its author's code runs on your machine: look at a branch that is not yours before you review it.
A completed local review writes a Draft to `review.md` in `.operator/runs/<run>/`, next to `input.json` and `result.json`.
For a pull request, `operator workflow code-review --continue <run>` lets you keep, drop or edit each finding, choose the event and post through `gh` as you, with no markers.
`--post` posts at once with no Approval, and a post on your own pull request falls back to a comment.
In OpenCode, the `operator_code_review` tool drafts the same review, and `publish_review` posts it once you approve.

A local run defaults to the signed-in OpenCode service and uses its resolved default model.
Run it on projects whose OpenCode configuration and Plugins you trust.
Use `--model-source subscription` for an embedded host that uses your Claude Code login, or `--model-source api-key` for an embedded host that uses the models named in the Reviewer files.
A CI job passes `--profile ci` and defaults to the API key.
See [model selection](opencode-setup.md#model-selection) for authentication and Plugin requirements.

### Run checks in the project's development environment

When your checks need a project's toolchain or environment variables, set `gate.commands` in the base branch's `.github/agent-review.json` to launch them in that environment.
The CLI and `operator_code_review` read the same commands from the merge-base.
Each command starts in its own Bash process, so run each check that needs the environment through the launcher, or use the same launcher for the project's verification script.
Commands that already work with the inherited environment can run directly.

For example, this project has a Nix development shell that puts PostgreSQL 18 on `PATH` and sets `PLAYWRIGHT_CHROMIUM_EXECUTABLE` for its browser tests:

```json
{
  "gate": {
    "commands": [
      "exec bash \"$HOME/.config/example-project/review-env\" bash -ec 'bun install --frozen-lockfile; bun run verify; bun test'"
    ]
  }
}
```

In this example, the maintainer copies `flake.nix`, `flake.lock` and any files they reference from a trusted revision into `$HOME/.local/share/example-project/dev-shell`, outside the reviewed checkout.
Install this launcher at `$HOME/.config/example-project/review-env`:

```bash
set -eu
command -v nix >/dev/null || { echo 'Install Nix for this project review environment.' >&2; exit 127; }
exec nix develop --no-update-lock-file "path:$HOME/.local/share/example-project/dev-shell" --command "$@"
```

From the project directory, check both prerequisites with the launcher:

```bash
bash "$HOME/.config/example-project/review-env" bash -ec \
  'psql --version; test -x "$PLAYWRIGHT_CHROMIUM_EXECUTABLE"'
```

The same pattern works with another environment manager or a trusted script that exports variables, sets `PATH` and ends with `exec "$@"`.
Nix is only needed for projects that choose it.
Keep the launcher's path and the environment definition under maintainer control, independent of the reviewed files.
A base-sourced command such as `nix develop .` would still load the reviewed checkout's `flake.nix`.
Run the launcher as an ordinary user and keep the gate's working directory for the checks.
An environment launcher is no sandbox: for untrusted code, use an isolated account or runner without credentials the code must not see.
The launcher supplies prerequisites; tests and install commands still execute the reviewed code.
The Consumer Project chooses which checks to run and when to close its issues.

### Recover a stopped run

A failing gate command stops `code-review` before any Reviewer and returns a nonzero CLI status or an OpenCode tool error.
The run folder still has `input.json` and `result.json`, with `Stopped` and the `GateFailed` reason, but no Draft to approve or post.
Read the failing command and its exit code, then open the `gate-failure.log` linked in the summary.
It is a local, mode-0600 file with bounded excerpts from the start and end of stdout and stderr.
The CLI, tool response, and `result.json` carry the failure status and the artifact path; captured stdout and stderr stay in the artifact.
If the artifact cannot be written, the run still reports the gate failure.

Operator does not dump the environment.
It masks labeled credential values such as `DATABASE_URL=...`, recognized credential formats, and known values from inherited credential variables, including individual lines of multiline values.
Operator omits a stream containing a standalone environment assignment, including names with dots or hyphens, because later lines may continue its value without a label.
A diagnostic line that starts with `actual=wrong` has the same shape and triggers the same omission.
Prefixing the diagnostic with context (for example, `comparison failed: actual=wrong`) lets Operator keep bounded excerpts.
It also omits a stream when truncation makes a private-key boundary uncertain.
Redaction cannot identify every secret, especially custom, unlabeled, or deliberately disguised values printed by a project.
Keep launchers and checks from printing environment dumps or secrets, and read diagnostics locally before sharing them.

Use the numbered entry in `gate.commands` at the merge-base SHA in the summary (`git show <merge-base>:.github/agent-review.json`) to reproduce the failure.
Entry numbers start at one, and the displayed command can contain redactions.
For a working-tree review, run it in the project directory.
For a pull request, recreate the temporary worktree (`git worktree add --detach <path> <reviewed-head>`) at the head SHA in the summary.
Run the same command there with the same trusted launcher.
If Bash could not start, check that it is installed and on `PATH` and that the gate directory is accessible.
For a launcher failure, restore the trusted launcher or shell definition and check that it supplies the executable and variable your tests expect.
If the environment starts and a check still fails, investigate the check's own diagnostic.

On Unix, the local gate gives the command’s process group a short grace period after a termination signal, then kills members that are still running.
If the launcher has exited while a descendant holds its pipes open, Operator bounds the drain and preserves the launcher’s exit status.
Processes that move into another process group or session are outside that cleanup.

After fixing the problem, start a new review of the target, for example `operator workflow code-review --records fresh` or the same command with `--pr <number>`.
You can also invoke `operator_code_review` again after a failed gate.

## Opinion fixtures

The opinion fixtures are a smoke set in `tooling/opinion-fixtures/smoke-set`: one flag diff and one pass diff for each Reviewer, each pair about one opinion.
Run the smoke set locally with `bun run tooling/opinion-fixtures/main.ts`. Each fixture passes on its first hit and fails when both attempts miss.
The 80% bar applies only to `--samples`, where a fixture passes when it hits in at least 80% of its samples.
`bun run tooling/opinion-fixtures/main.ts --fixtures <id> --samples 5` measures one fixture's hit rate, using `ANTHROPIC_API_KEY` or your Claude subscription with `OPERATOR_MODEL_SOURCE=subscription`.
