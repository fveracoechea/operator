# Tooling

The scripts and tests that build, check and release operator itself.
Nothing here ships to a Consumer Project.

Lint allows one JSDoc sentence above a top-level declaration in this folder, so the reasons that need more room live here.
Each section is named for one file and holds what its code cannot show: why the script works the way it does, and what a test relies on.
Where a file has a main declaration, its JSDoc names the section with `@see tooling/README.md`.
`vendor-sources.ts` is the exception: lint leaves it alone, because each entry of the manifest carries the reason operator vendors it.

## Release scripts

### `changesets.ts`

What the release scripts need to know about the changesets directory.
A pending changeset is the whole state machine.
While one exists on main, the release pull request is still open and nothing publishes.
Once `changeset version` consumes it, the published version is the manifest's.

### `check-changeset.ts`

`bun run check:changeset` is the mirror of the publish guard (#22).
The guard itself is the changeset file: no changeset, no publish.
The guard fails in one direction only, and silently: a consumer-facing change that ships nothing.
This check closes that direction, and it is the only place the rule is enforced.
The release trigger deliberately has no second path filter.

A released file is one that `package.json` `files` ships, or any file under `skills/`.
Operator is one package and releases on one tag, so a skill that lands with no changeset waits for an unrelated change to carry it out (ADR-0009).

A changeset with no released change is allowed: a version bump for its own sake is a judgement, not an error.

### `release-pr.ts`

Step one of the package release, run by the `Version Packages` job on every push to main.
It runs `changeset version` and, if that changed anything, puts the result on a branch and opens a pull request.
Merging that pull request is what makes a release happen: main then holds a bumped version and no changesets, which is exactly the state `release-package.ts` publishes.

The bump is a pull request and not a push to main because an org-level ruleset protects main.
A bot push would need a bypass actor.
A pull request needs no exception, and it shows the version and the changelog entry to a human before either is published.

The push carries the app token while the commit is authored by `github-actions[bot]`.
That mismatch is deliberate: no ruleset covers `changeset-release/main`, so only the author shown on the commit is generic.

The branch is disposable and always rebuilt from the tip of main, so `git checkout -B` recreates it: no merge, no rebase, no stale state.

On an open pull request the script edits the title after the force-push.
The force-push moves the branch, and the title carries the version, so the title has to move with it.
Without the edit the title keeps whatever version was pending when the pull request first opened, and every release after the first advertises the wrong one.

`changeset version` is a no-op on changesets it cannot apply, so the tree, not the file count, says whether a release exists.

### `release-package.ts`

Step two of the package release, run by the `Release` job.
It publishes `@fveracoechea/operator` at whatever version the root manifest holds, then cuts the `v<semver>` tag and the GitHub Release.
The order is on purpose: a tag that points at a version nobody can install is worse than a published version with the tag one step behind, because the tag is immutable and cannot be moved to correct it (ADR-0004).

Publishing runs through `bun publish`, not `npm publish`, because the manifest refuses npm (ADR-0002).
The manifest carries a devEngines guard that fails every npm command in this directory, and mystique answers the same wall by stripping the field before releasing.
Operator needs no such step: `bun publish` reads `publishConfig` for the registry and the access level, reads `.npmrc` for the token, and packs the `files` allowlist, so the guard stays intact.

The script holds while a changeset is pending.
The release pull request has not merged yet, so the manifest's version is the one already published, and publishing would re-publish it.

### `run.ts`

Running a command and reading its output, for the release scripts.
The release path is a sequence of git, gh and bun invocations where a swallowed failure would publish the wrong thing, so the throwing form is the default and the tolerant form is named.

## Skill scripts

### `skill-tree.ts`

Reading the skill tree, shared by the sync script and the skills lint.
The frontmatter `name` is read by hand because the frontmatter floor is five flat string fields (#17).

### `link-skills.ts`

`bun run link:skills` rebuilds the dogfood links.
Operator uses its own skills through symlinks, so the prose is stored once.
The links are relative and committed, so a fresh clone has working agents with no setup step (#17).

An agent directory is flat while `skills/` is nested by category, so the links flatten the categories: one link per skill, never one per directory.
A symlinked directory is invisible to the skills CLI walker, which filters on `isDirectory()`, so these links cannot be discovered a second time (#17).

### `lint-skills.ts`

`bun run lint:skills` makes five assertions over the whole `skills/` tree, and checks the review form of each team opinion topic.
It runs standalone, and also as the last step of `bun run sync:skills`.
Sync must not be the only path to it: the failures it prevents are created by authoring, not by syncing (#20).

### `hardcoded-runner.ts`

The runner check behind `bun run lint:skills`.
A skill ships to projects on Bun and to projects on npm, so a command that names one runner breaks on the other.
The verify script of nuke-comments and the tanstack-tools skill both shipped with `npx`.
A skill detects the runner from the lockfile instead, and this check fails the tree on a bare runner command in a file a consumer receives.

Adding a name to `RUNNER_SUBJECT_SKILLS` is a review decision.
Use `EXEMPT_MARKER` for one line, and rarely.

### `check-discovery.ts`

`bun run check:discovery <ref>` is the end-to-end gate on the thing operator exists to do: a consumer runs `skills add fveracoechea/operator#<ref>` and finds every skill in the tree.
It runs the real CLI against the real remote, so it catches what a tree lint cannot see: a path the walker never reaches (#15).

It asserts the set and never a total.
A count says "37 against 38" and leaves working out which skill went missing to a human.
`skills/vendor/<slug>/<name>/` sits at exactly the walker's depth ceiling, so a source that publishes one level deeper is the failure most likely to need naming.

The ref must be pushed, so on a pull request this checks the head branch, not the merge commit.

The CLI version is pinned, not floating.
The CLI's discovery rules are a hard constraint on this repo's layout (#15), so an upstream change to them has to be a deliberate bump, seen in review, and not a Tuesday morning surprise on an unrelated pull request.

What excludes a description from the listed names is the shape of the line and not its indent: a name is a lowercase slug alone on the line.

The frontmatter `name` is what the CLI lists, so it leads the expected names.
The directory name covers a skill whose frontmatter declares none.
`lint:skills` runs first in the Skills job and rejects such a skill, so the gate never reaches the fallback, but a hand run on a tree that fails the lint does, and naming the directory there beats reporting `undefined`.

The CLI runs outside the repo, so a change that drops `--list` cannot write a lockfile into the tree.
`--list` itself prints and exits, and discovery reads the lock from the clone and not from the working directory.

### `check-discovery.test.ts`

The problem for an empty list names the ref and not the lockfile.
The CLI drops a skill for the lockfile only when the skill resolves under an agent directory, and this repo publishes from `skills/`.

The CLI lists whatever it finds, so the check asserts only about what `skills/` owns.

### `sync-skills.ts`

`bun run sync:skills` regenerates `skills/vendor/**` from the manifest.
Operator is a re-publisher, not a consumer, so the mechanism is `git clone` of a pinned ref and not the skills CLI: the CLI flattens the upstream path this script filters on, and it writes a `skills-lock.json` (#20).

The script fails loudly and never guesses.
It leaves nothing behind inside the repo: no temp directory, and no lock file.

A name that was vendored and is not now is a vendor-to-authored transition, which reads to every consumer as "deleted upstream" (#15), so it is a declared breaking change and not a silent one.

The `agents` folder of a skill is stripped inside the temp copy, so a partial filter never lands in the repo.

The generated block of `skills/vendor/README.md` is inside the idempotency promise, so it carries the pinned refs and no run date: a timestamp would make every run a diff.

A `skills-lock.json` in the repo fails the run and is never deleted silently.
Silent deletion hides whatever recreated the file, and that is a recurring failure, not a one-off (#20).

Sources are isolated from each other: one failing source leaves every other tree untouched, and the run still exits non-zero.

### `vendor-sync-pr.ts`

Step two of the `Vendor sync` job, run after `sync:skills` has regenerated `skills/vendor/**` from the manifest.
It turns whatever that left in the working tree into exactly one pull request: opened when none is open, force-updated when one is, and closed when a run finds the tree already matches what `tooling/vendor-sources.ts` names.

Closing on the clean path is what makes the state readable.
No open pull request, plus a green last run, means `skills/vendor/**` matches the manifest.
An open pull request is the current difference, not a snapshot of the morning it first appeared (#104).
The run has to be green because every failure ahead of the push leaves the same absence a matching tree does.

`skills/vendor/README.md` is the generated index and not a source, so it carries no slug and is left out of the changes.
A run that touches only it reports no sources, which is the honest answer.

`git diff --name-status` prints `R100\told\tnew` for a rename and `M\tpath` otherwise, so the destination is the last field either way.

`sources` is a parameter of `pullRequestBody` so a test can pin the refs it asserts on.
Reading the live manifest would make every ref bump fail the test, and surfacing ref bumps is what this job is for.

The commit identity is `github-actions[bot]`, matching `release-pr.ts`, and it is load-bearing, not cosmetic.
Both of main's pull-request rules carry `require_extra_approval_for_unattributed_changes`, so a commit authored by anything that does not map to a GitHub account needs a second approval.

The branch is rebuilt from the tip of main and never updated, so it can never sit behind its base and conflicts have nowhere to accumulate.

On an open pull request the force-push already carries the new tree, and the body is rewritten so it describes that tree and not the one the first run found.

An untracked file is a skill this run added, which `git diff` cannot see until it is staged.
The script reports it as an addition, so a new skill reaches the body.

### `vendor-sync-pr.test.ts`

A run that rewrites only `skills/vendor/README.md` reports nothing, where a naive parse would invent a slug called `README.md`.

The test of the default `sources` exists because the default is what runs in the job.
An empty default would label every source "no manifest entry" while every other assertion still passed.
It asserts through the absence of that label, so no ref is hardcoded in the test.

### `sync-skills-action.test.ts`

The copy half of the `sync-skills` composite action, run for real against a throwaway destination.
This is the subscriber-facing sync, and not `bun run sync:skills`, which pulls upstream into `skills/vendor/`.
The two names must never blur.

The action is bash a subscriber runs on its own repo, so a unit test of a TypeScript port would test the wrong thing.
These tests spawn the script.

What each fixture stands for:

- In the sweep test, `mine` is a skill the subscriber wrote itself. It carries no sentinel, so the action does not own it.
- In the first skip test, `alpha` is the subscriber's own copy under a name operator publishes. It has no sentinel and different bytes, so a run that touched it at all would show.
- In the symlink test, the destination has the shape of a repo that authors its own skill: the canonical copy in its tree, and a link to it in the agent directory.
- In the retired-name test, `beta` carries a sentinel and is no longer published, which is the sweep's exact deletion case. Skip outranks it.

The first skip test asserts the file before the output, because the output is the weaker half: a run that reported nothing and still overwrote the file is the failure the test prevents.

The test `without skip, that symlink is replaced by a copy, which is the control for the skip tests` is not an assertion about desired behaviour.
It shows what `skip` exists to stop, and it is there so the two skip tests above it cannot pass vacuously.

## Workflow and action tests

### `github-yaml.test.ts`

Guards on the `.github` YAML: no embedded script, and every operator workflow, action and file it names exists.

A reusable workflow is named by its file, an action by its directory.

Each ADR review job decides "skipped by design" on its own.
Both must agree, or the poster reports a review that never ran as not completed.

### `agent-review-workflows.test.ts`

Guards on the agent review workflows: no job of the round can write, and only the post job, run from the default branch, holds the App token.

The guards rely on these GitHub behaviours:

- GitHub runs a job whose `environment` is empty with no environment, and creates none. A missing name would create an environment with no branch policy.
- The pinned token action sends `client-id` or `app-id` as the JWT issuer, and GitHub takes a client ID or an App ID there.
- GitHub rejects a called job that asks for more than its caller grants, and a call that passes an input the called workflow does not declare.

### `agent-review-jobs.test.ts`

The agent review round and post workflows keep the trust split: each job runs its own Steps with its own token, and only the post job writes.

### `agent-review-jobs-fixture.ts`

Helpers for the agent review job tests: temporary folders, fake programs, and the action scripts run as their steps run them.

### `agent-review-scripts.test.ts`

The agent review job scripts: the run of a job's Steps, the plan's input, and what the post job posts.

`release` builds an operator release whose bin records its arguments and HOME, writes the run folder files the test gives, and exits with `exit`.
The `gh` fake answers the reviews list from `GH_REVIEWS` and logs every call.

### `agent-review-release.test.ts`

The agent review jobs each install one published operator release, and the post job refuses any version that is not one.

### `adr-review-action.test.ts`

The ADR review job script, as the review and post jobs run it, with a fake bun that records what operator was asked to run.

## Review ledger

### `review-ledger/ledger.ts`

The review ledger is the outcome of each agent review finding, rebuilt from the finding markers and the threads that GitHub stores.
It counts each outcome under its reviewer and category, and under the rule that the finding cites.
An operator rule that people fix again and again gets a proposal for a lint rule, and one that people dispute again and again gets a proposal for a rewrite.

Fields whose names do not say everything:

- `LedgerThread.resolvedBy` is the login that resolved the thread, when GitHub reports it.
- `LedgerPull.closed` says whether the pull request is closed, merged or not.
- `LedgerPull.labeled` holds each label that was added to the pull request, as its timeline shows.
- `RuleRecord.key` is the repository and the path of the rule, with its anchor.
- `RuleRecord.operator` says whether the rule lives in operator, where the job can propose a change.
- `RuleRecord.disputed` holds disputed answers, and escalations decided for the author.
- `RuleRecord.forAuthor` counts escalations that a person decided for the author.

### `review-ledger/outcomes.ts`

The outcome of one agent review finding, rebuilt from its finding marker and its thread: fixed, disputed, decided for the author, or ignored.

A fixed answer counts as a fix, also when no later round resolved the thread.
The exception is a thread where the poster replied after the answer that the finding stays open, and no later round resolved it.

A thread is ignored when its pull request merged or closed with it open, and the poster's last comment got no answer and no reply from the author.
So a rejected fix that the author left is ignored.

### `review-ledger/reviewers.ts`

Every agent review finding of the ledger's window, counted by its reviewer, its category and its outcome.
The count includes a finding that cites no rule, such as a correctness defect.

- `Counts.ignored` counts findings left open with no answer, on a pull request that merged or closed.
- `ReviewerRow.category` is the finding's category, or `UNKNOWN` when its marker has none.
- `ReviewerRow.rule` says whether the findings cite a checked rule.

### `review-ledger/rules.ts`

- `RuleOfInput.repo` is the repository of the pull request the finding is on, as owner/name.
- `Known.folders` maps each operator skill's name to its folder in operator.
- `Known.files` holds every file of operator's skills, from the root of operator.
- `Known.anchors` holds the anchor GitHub gives each cited heading.

### `review-ledger/github.ts`

- `ReadPullsInput.repo` is the repository, as owner/name, and `since` is the first day of the window, as YYYY-MM-DD.
- `Publish.repo` is the operator repository, as owner/name.
- `Publish.jobLogin` is the login that the job's commits carry, such as `operator-cron[bot]`.
- `Publish.since` is the first day of the ledger window, as YYYY-MM-DD.

A branch that holds a commit by anyone else keeps its commits, and its pull request gets the new counts as a comment.

### `review-ledger/main.ts`

`ReviewLedgerInput.publish` says whether to open and update the proposal pull requests.
In `main.reads.test.ts`, `CountInput.wait` is how long the run may wait, on the test clock.

### `review-ledger/fixture.ts`

Builders of the pull requests, threads and finding comments that the ledger tests read.

## OpenCode tests

### `contract/policy-parity.test.ts`

The same input goes through the Claude Code Hooks and through the OpenCode Plugin running in a real OpenCode with a mock provider, so a Policy rewrite cannot change what either adapter decides.
The file skips when no OpenCode is on PATH.

### `contract/fixtures/mock-provider.ts`

The mock runs in the test process, not in a child, so it listens for as long as the session that started it.
A child mock could vanish without a trace: `bun test` kills every child process when any test times out, and the child's output was discarded.

### `contract/fixtures/opencode.ts`

`unpack` removes only what `pack` wrote and leaves any other path alone.
After a failed `pack` the tarball is still `''`, whose folder is the working directory.
`opencode-plugin/fixtures/consumer.ts` has the same guard for the same reason.

### `opencode-plugin/e2e.test.ts`

The plugin through the real OpenCode loader, from the packed package, in a consumer outside this checkout.
The callback tests cannot prove that OpenCode loads this plugin, that a denial stops a real tool call, or which resources OpenCode hands the evaluate hook.
Only this file does.

It runs against whichever OpenCode 2 is on PATH, through OpenCode's own openai-compatible provider, so it needs no model.
A `plugins` entry makes OpenCode install the package's dependencies from the npm registry.
The file skips with a visible reason when the binary is absent.

OpenCode 2 also reads `~/.claude/skills` and `~/.agents/skills`, so every run gets its own HOME and XDG directories, and no skill or config of the machine reaches it.

What the cases pin:

- `shell(command)` is the shell call the mock asks for. `write(path)` is a `write` of `path`, which may name the consumer directory.
- The scanner checks `cd` as a directory, not a resource, and keeps the program's arguments.
- A resource keeps its wrapper and its arguments: `npx prettier --write .` reaches the hook whole.
- In the `options.disable` table, disabling another policy is the control. It proves the entry with options loaded the plugin, so the first case is the option at work.
- That table's `prepare` writes a stand-in for prettier, which needs no network.
- A path inside the location reaches the hook relative to it. A path that is outside it as written reaches the hook absolute, in the test through an alias beside the project that links back into it.
- `unformattedWrite` is a `write` of a badly formatted `a.ts` in the consumer directory.
- `formattedWith` gives the `a.ts` that a write left behind when the consumer sets `command`, given the consumer directory, as its oxfmt formatter entry, with the recommended extensions and the shared config.

### `opencode-plugin/fixtures/consumer.ts`

A consumer project for the e2e test: the packed plugin installed outside this checkout, wired into OpenCode, and run in an environment of its own.

`Setup.wiring` has two values.
`plugins` names the package in `opencode.json`, which is the documented install, and OpenCode installs it into its own cache.
`shim` re-exports it from `.opencode/plugins/`, the alternative, which loads the project's copy.
`Setup.options` are the options of the `plugins` entry, which a shim cannot pass.
`Setup.packages` are other packages installed beside the plugin.
`Setup.agent` is the agent the run selects, `build` when left out.

A `file:` spec takes the registry install path with no registry: OpenCode installs it with npm into its cache and resolves `./server` there.

In the isolated environment the consumer's own `bin` comes first on PATH, so a test can stand in a program.

The mock fixture writes its port beside itself once it is listening.
`-alias` is the link a test may add beside the consumer, so the cleanup removes it too.

`Ran.toolResults` holds the tool results the agent read, as the mock received them.
`Ran.evaluated` holds each permission check that reached the evaluate hook.

### `opencode-plugin/fixtures/mock-provider.ts`

A stand-in for an LLM.
It asks for one tool call, then answers: a `shell` call by default, or the `MOCK_TOOL` call with the `MOCK_ARGS` JSON.
It reads the decision from the request, because OpenCode also asks this provider for a session title, and a turn counter would answer that instead.
Each tool result it is sent is appended to `tool-results.jsonl`, which is what the agent reads.
