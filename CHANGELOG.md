# @fveracoechea/operator

## 8.0.3

### Patch Changes

- eddeac8: Keep bounded, redacted stdout and stderr diagnostics in a private file when a code-review gate fails or times out.
  The CLI and OpenCode tool link to the file and identify the commits and project environment needed to rerun the gate.

## 8.0.2

### Patch Changes

- 9248a1b: Have `operator-init` confirm a project's long-term vision and deliberate non-goals with its owner before drafting `LLMS.md`, and reuse settled decisions on reruns.

## 8.0.1

### Patch Changes

- d5b784b: Point the published README and `operator structure` reference to the current setup guide.

## 8.0.0

### Major Changes

- 4f1facf: Focus `operator mutate` and code-review Mutation Testing on decisions, arithmetic and block removal by default. An existing command can now exit 0 instead of 2 when only mutants outside the focused selection survived.

  To retain the previous mutation selection, merge this into `package.json`:

  ```json
  {
    "operator": {
      "mutate": {
        "selection": "broad"
      }
    }
  }
  ```

  For code review, upgrade Operator first, then merge this into `.github/agent-review.json` on the base branch:

  ```json
  {
    "mutation-selection": "broad"
  }
  ```

  Keep any existing mutation and enforcement settings when merging these keys.

### Minor Changes

- 4f1facf: Rename `unit-testing` to `testing`. [Check for a local `testing` skill before syncing, refresh project and device installs and update explicit references](https://github.com/fveracoechea/operator/blob/main/docs/upgrading-to-8.md#migrate-unit-testing-to-testing).

  This is a minor change under [ADR-0009](https://github.com/fveracoechea/operator/blob/main/docs/adr/0009-one-version-for-operator.md): `testing` is the direct replacement and the migration covers both installations and explicit references.

- 4f1facf: Set `mutation-enforcement` to `advisory` in `.github/agent-review.json` to report survivors without requesting changes. Mutation testing remains opt-in and strict by default. Incomplete runs still prevent approval.

  Review now checks the unit beside a test-only edit. Both review and `operator mutate --since` detect removed assertions.

### Patch Changes

- 4f1facf: Have `@operator-init` verify focused local tests and a fast handoff suite using the project's existing runner. Include a short owner interview and project-specific README and LLMS guidance in the setup plan. Local setup leaves CI unchanged.
- 4f1facf: Guide agents through choosing and running behavior-focused tests, reproducing defects, selecting collaborators and checking assertions. Align Code Style and Reviewer guidance with the `testing` skill.
- 4f1facf: Add optional `@operator-init` guidance for running existing project test commands in CI, keeping critical journeys before merge, and verifying Bun test-file shards before adopting them.

## 7.1.0

### Minor Changes

- f6dff34: - Existing TanStack `useQueries` calls can now fail `operator/suspending-query` under the same shared config. Switch to `useSuspenseQueries` when the reads can share a Suspense boundary, or keep `useQueries` with an `oxlint-disable-next-line operator/suspending-query -- <reason>` at the call site when the UI needs independent loading, partial results, or local recovery.
  - The React skill points to loading guidance for both initial loads and changes to visible data through filtering, sorting, pagination, or refresh.
  - The Effect query guidance shares a tagged outcome schema between client runtime reads and TanStack Start server functions. It covers cancellation, safe Start rejections and failed refreshes. Project setup adds a Code Style pointer when the project uses both Effect and TanStack Query.

## 7.0.1

### Patch Changes

- efce026: `code-review --pr` reads the pull request over REST instead of GraphQL, so it runs where only GitHub's REST API is open, such as a Claude Code cloud session.
  It asks who the viewer is only when it posts an approval or a change request as the developer, so CI's Actions and App tokens, which cannot read `GET user`, are never asked.
- 37a4263: `code-review --pr` outside CI runs mutation testing on the pull request's head worktree, not on the developer's checkout, so it no longer mutates and reports code that `main` gained after the pull request's base. Each shard installs into that worktree with `mutation-install` first, so a rerun after an interrupted run still has its dependencies.
- ff1b134: Mutation testing no longer hangs on a machine with no IPv6, such as a Claude Code cloud session: Stryker's logging server now listens on 127.0.0.1 instead of `::`.

## 7.0.0

### Major Changes

- 1c10f00: Retire `tanstack-tools`.
  TanStack's installed packages and upstream docs cover API usage.
  `deep-modules` still covers feature ownership.

  Replace the old skill reference in a TanStack project's `CODE_STYLE.md` with:

  ```md
  - TanStack API changes: Start with the closest example in the app.
    Use the matching topic from the installed package if available, or read the installed types and upstream docs for the pinned version.
  ```

  See the [Operator 7 upgrade guide](https://github.com/fveracoechea/operator/blob/main/docs/upgrading-to-7.md) for topic IDs and install cleanup.

## 6.0.6

### Patch Changes

- aca12ba: Document how to model state-machine unions at their boundaries, keep transitions pure, and share a scoped machine snapshot with React consumers using TanStack Store.

## 6.0.5

### Patch Changes

- 3c9b8bf: Explain how to recover when a direct OpenCode subagent launch selects an unavailable explicit Operator model.
  Document how to load an upgraded Operator plugin when OpenCode still has the old module in memory.

## 6.0.4

### Patch Changes

- d3e0a75: Limit Herdr worktree preparation to Git-ignored `.env` and `.env.*` files at the checkout root. Existing worktree copies are preserved.

## 6.0.3

### Patch Changes

- b1b43e7: Show the flat `AGENTS.md` bullet format in `operator-init` and adapt the example to each project's checks and conventions.
  Use Operator's `CODE_STYLE.md` as the example for organizing tasks and upstream references.
  For projects that use TanStack, include Intent skill discovery and a TanStack CLI docs search example in `CODE_STYLE.md`.

## 6.0.2

### Patch Changes

- 1329110: Describe agent orchestration workflows in `operator --help`.
  Shorten the README and move setup details and workflow reference to `LLMS.md`.
- 1329110: Have `operator-init` propose Bun's built-in lint and format setup, with migration checks and standalone fallbacks.

## 6.0.1

### Patch Changes

- da7a09f: Use Bun 1.5 for Operator's local typechecking, linting and formatting, and keep standalone Oxlint for Effect diagnostics.
  The Claude Code format-on-save hook uses Bun fmt for projects with a `[fmt]` table in `bunfig.toml`.

## 6.0.0

### Major Changes

- c0d8e23: Remove the `adr` Skill. Invoke `domain-modeling` to grant edits under `docs/adr/`, and read the shared ADR guide before writing. Direct and Workflow reviews use the trusted guide from the Operator installation. See [Upgrading to Operator 6](https://github.com/fveracoechea/operator/blob/main/docs/upgrading-to-6.md#replace-adr-with-domain-modeling) for Skill, guide and Hook setup.

  Remove `setup-ts-deep-modules` and add `implement-spec` and `retro`. The scheduled vendor sync now follows `main` for Matt Pocock's skills as well as pstack.

  Replace references to `setup-ts-deep-modules` with `deep-modules` for TypeScript module design and testing. Update any explicit skill selections and remove stale installations. See [Upgrading to Operator 6](https://github.com/fveracoechea/operator/blob/main/docs/upgrading-to-6.md#replace-setup-ts-deep-modules).

  Remove the `pr-review` and `chief-of-staff` skills. Run `operator workflow code-review --pr <number>` from the pull request's repository to draft a review that waits for approval. See [Upgrading to Operator 6](https://github.com/fveracoechea/operator/blob/main/docs/upgrading-to-6.md#replace-pr-review-and-remove-chief-of-staff) for the review route and stale installations.

### Minor Changes

- 08cc99a: The shared Oxlint config now fails React `useEffect` calls with an inline arrow or anonymous function expression under `operator/named-effect`.

  If this error appears after upgrading, start with the `react-best-practices` skill's `effects.md` to see whether the effect belongs in render, an event handler or another React primitive. If the effect needs to stay, pass a named function expression such as `function connectToRoom() { … }`. Callbacks passed by reference are accepted.

### Patch Changes

- 36cd76f: Add a runnable `deep-modules` example that shows bounded Effect retries, safe write replay, resource cleanup on interruption, and deterministic Bun tests.
- 217b79c: Claude Code grants ADR editing only after the authoring Skill succeeds in the current session.
  Update the `adr-gate` settings wherever you registered it: change the `PreToolUse` matcher from `Skill|Write|Edit|MultiEdit|NotebookEdit` to `Write|Edit|MultiEdit|NotebookEdit`, add a `PostToolUse` group with matcher `Skill` and command `operator claude-hooks adr-gate`, and keep the `SessionEnd` group without a matcher.
  Run `operator claude-hooks list` for the settings fragment. OpenCode needs no configuration change.
- 90c6a5e: Route built-in lint diagnostics to `lint-fixing`, test value and survivors to `unit-testing`, module seams and adapters to `deep-modules`, and test-first work to `tdd`. Survivor reports now point to the same guidance from `operator mutate` and the Mutation Testing Row.
- 467a002: Teach when React work belongs in render, an event handler, or an effect, with examples that show when notifications, subscriptions, and connections start and stop. The frontend-quality smoke fixture now checks that the Reviewer catches a click relayed through a named effect that React lint accepts.
- ea100d0: Teach `deep-modules` how to preserve the primary Effect failure and report safe shutdown context while keeping optional cache misses quiet.

## 5.0.2

### Patch Changes

- 00d46ec: Invoke `@operator-init` in OpenCode to set up a TypeScript project's local Bun checks, Operator rules, OpenCode integration and agent instructions. The skill proposes changes before editing and reports existing violations separately.

## 5.0.1

### Patch Changes

- d841507: Add pstack's `how` skill for codebase walkthroughs and `why` skill for tracing design decisions through project history.

## 5.0.0

### Major Changes

- d1b6806: Local Workflows now use the running OpenCode service's resolved model and existing provider sign-in. Update the Operator CLI and OpenCode plugin together. CI keeps its embedded host and API-key default.

  To keep the previous local behavior, configure the CLI and OpenCode tool subprocesses with:

  ```sh
  export OPERATOR_MODEL_SOURCE=subscription
  ```

  See [OpenCode model selection](../docs/opencode-setup.md#model-selection) for both paths.

## 4.0.2

### Patch Changes

- 98bde75: Direct Operator agents use OpenCode's default model and existing provider connection. Set `OPERATOR_MODEL_SOURCE=subscription` to retain Claude Agent for direct use. Workflow model selection is unchanged.

## 4.0.1

### Patch Changes

- 1b3b14f: Fix the JSR install: `bun node_modules/@fveracoechea/operator/src/bin.ts` exited 1 on 4.0.0 with `Cannot find package 'npm:effect@4.1.0'`, and so did every Workflow the OpenCode Plugin started and every `operator mutate` run.
  JSR left the bin, the CLI and the mutation-testing child outside its rewrite of `npm:` specifiers, since no `jsr.json` export reached them. They are exports now, so their imports resolve from `node_modules` and their packages, such as `@effect/platform-bun` and `@stryker-mutator/core`, install with Operator.

## 4.0.0

### Major Changes

- 8acb34b: Operator 4.0.0 replaces the whole tool.
  The SuperAgent and WorkerAgent CLI is gone, with its device state, its Herdr pane events and its skill installer.
  In its place, Operator ships Workflows on an embedded OpenCode host (`code-review`, `comment-cleanup`, `adr-review` and `rule-changes`), Domain-specific Agents, Policies that the Claude Code Hooks and the OpenCode Plugin both apply, the `structure`, `code-style` and `mutate` Commands, and the `operator/*` Oxlint rules.
  Follow [Upgrading to Operator 4.0.0](https://github.com/fveracoechea/operator/blob/main/docs/upgrading-to-4.md) once on each device and in each project.

  What leaves:

  - The Commands `source`, `next`, `dispatch`, `ask`, `report`, `pr`, `commit`, `project`, `config`, `host`, `install`, `ready`, `claude hook`, `opencode hook`, `herdr install` and `lint structure`, and every `--json` envelope.
  - The device state under `~/.config/operator/` and `~/.local/state/operator/`. 4.0.0 reads none of it and migrates none of it.
  - The `super-agent`, `worker-agent` and `performance-highlights` skills, and the install of upstream skills. The release now ships its skills in the `skills/tooling`, `skills/frontend` and `skills/vendor` layout, Matt Pocock's skills and `unslop` included.
  - The Herdr plugins `operator`, for pane events, and `operator.wake`.
  - The OpenCode plugin file that `operator install --opencode` wrote to `~/.config/opencode/plugins/operator.ts`, and the `operator claude hook` groups in `~/.claude/settings.json`.
  - The `deep-modules/*` Oxlint rule ids and the `recommended.json` config.

  What comes:

  - `operator herdr link` links a Herdr plugin that prepares each new worktree: it copies the env files git ignores and runs `bun install --frozen-lockfile`. The plugin keeps the `operator` id, so replace the old link with `operator herdr link --replace`.
  - A `no-co-authored-by` Policy denies a `git commit` whose message carries a Co-authored-by trailer, as the Claude Code Hook of that name and as an OpenCode Plugin Policy that `options.disable` names.
  - The OpenCode Plugin no longer formats. Add the `formatter` entry from `docs/opencode-setup.md` to `opencode.json`.
  - `@fveracoechea/operator/oxlint` is a config to spread, with `operator/<rule>` ids. Paste the built-in rules it does not turn on into the project's own `oxlint.config.ts`:

    ```ts
    rules: {
      ...oxlintConfig.rules,
      complexity: ['error', {max: 14}],
      'func-style': ['error', 'declaration', {allowArrowFunctions: false}],
      'unicorn/no-abusive-eslint-disable': 'error',
    }
    ```

  - The reusable code review workflows install Operator from JSR, and run in a personal repository with your own GitHub App, as `docs/agent-review.md` says.

## 3.2.0

### Minor Changes

- d2a6ae1: Bring the `deep-modules`, `tanstack-tools`, `react-best-practices` and `my-opinions` skills up to the module conventions the work tooling rebuild settled.
  `deep-modules` gains the `effect.md` and `domain-driven-design.md` topics, and its topics now teach one-parameter functions with named `Input` and `Result` types, private `schemas.ts` and `errors.ts` re-exported from the entry, tagged expected failures, and `src/lib` files that own nothing.
  A feature's groups are now `selectors`, `queryOptions`, `mutationOptions` and `formOptions`, each starting as a file and becoming a folder on its second file, and a read names another feature's write in `meta.staleOn`.
  `tanstack-tools` teaches the feature's form options, a zod or Effect boundary Schema, `mutationKey` on every mutation and `meta.staleOn`.
  The glossary is now `GLOSSARY.md`, and `CODE_STYLE.md` routes each coding task to its skill or doc.
- 1cdbb39: Ship the deep-modules Oxlint plugin inside Operator as `@fveracoechea/operator/oxlint`, with its rules aligned to the file-first feature groups.

  To use it, install an exact Operator version and `oxlint@1.93.0` as development dependencies, and point the Oxlint configuration at the shipped recommended config:

  ```json
  {
    "extends": ["./node_modules/@fveracoechea/operator/oxlint/recommended.json"]
  }
  ```

  A configuration that names the plugin directly uses `{ "name": "deep-modules", "specifier": "@fveracoechea/operator/oxlint" }` in `jsPlugins`, and `normalizeProjectConfig` comes from `@fveracoechea/operator/oxlint/configuration`.
  Oxlint loads the plugin under Node 22.18+, Node 24.11+ or Bun, so plain `oxlint` works.
  `operator lint structure [--config path] [--json]` checks missing module entries, missing entry tests and misplaced production files. It runs under Bun with no Operator device state, and exits 0 for clean, 1 for findings and 2 for invalid usage or configuration.
  Every Operator install now also downloads `@oxlint/plugins` and `@babel/parser`.

  The rules follow these conventions:

  - A feature exposes `selectors`, `queryOptions`, `mutationOptions` and `formOptions` under those exact names, and each group starts as `selectors.ts`, `query-options.ts` or `form-options.ts` beside its entry before it becomes `selectors/main.ts`, `query-options/main.ts` or `form-options/main.ts`.
  - `deep-modules/synchronous-selectors` checks `selectors.ts` and every file below a `selectors/` folder, and reports a selector with no parameter that returns a function.
  - `deep-modules/query-options-owner` requires each exposed `queryOptions` and `mutationOptions` group to come from the module's own `query-options.ts` or `query-options/main.ts`.
  - `deep-modules/module-interface` reports a value an entry re-exports from any file other than its own `schemas.ts`, configured schema entries and `errors.ts`. Type re-exports, including `export type *`, pass.
  - `deep-modules/form-options-owner` reports a TanStack Form `formOptions()` call outside the `form-options` group and inline `defaultValues` in `useForm` or `useAppForm`.
  - `deep-modules/module-imports` lets the feature's own files, `ui/` included, import its group files by relative path, and lets a sub-module import its ancestors' `errors.ts`.

### Patch Changes

- 97fb88b: Remove the bundled `bun` skill. `CODE_STYLE.md` now points agents at the `llms.txt` docs for Bun, Oxc, Zod, Drizzle and the Claude Agent SDK instead.
  `operator install` removes a `bun` copy that the owned-skills ledger proves unchanged. A modified, unrecorded or linked `bun` copy stops the install with `skill_copy_conflict`; move or delete it, then run `operator install` again.

## 3.1.4

### Patch Changes

- 1ff44e2: Make a local mutation campaign run its admitted tooling copy when the caller names the repository root through a symbolic link, such as the default macOS temporary directory under `/var`.
  Before this fix, the campaign ran the live checkout's mutation worker inside the admitted snapshot.
  The worker now receives the physical repository root.
- e577114: Update the `my-opinions` skill with the decisions from the work tooling rebuild on Effect and OpenCode.
  New opinions cover strategic Domain-Driven Design, Effect and CLI conventions, agent workflows, lint configs, one-parameter functions, named input types and rewrite releases.
  Outdated opinions on comments, ADR renumbering, mutation testing, the `$` prefix and Zod-only schemas are replaced.

## 3.1.3

### Patch Changes

- 10dc079: Fix `operator ready` after a fresh `operator install --opencode --claude`, which reported `guide_skill_unresolved` blockers for `handoff` and `resolving-merge-conflicts`.
  The PR feedback guide no longer requires `resolving-merge-conflicts`, which the upstream catalog removed, and gives plain conflict guidance instead.
  Research, prototype, review, and PR feedback briefs now give the absolute path of the installed `handoff` skill, and the guides read it from the brief.
  Readiness now checks the same `handoff` file that the brief names, which on OpenCode is in `~/.agents/skills`.
  A launch recorded before this release keeps its earlier brief without the `handoff` path; replace that worker to get the path.

## 3.1.2

### Patch Changes

- 3aba16e: Simplify the global agent instructions and remove the bundled `no-slop` skill.

## 3.1.1

### Patch Changes

- 215f9e7: Remove the bundled browser-development skill.

## 3.1.0

### Minor Changes

- 166d815: Add explicit commit completion for new ticket assignments, with fresh internal review and exact-candidate checks before local and remote main delivery. Preserve PR delivery defaults and approval guards.

### Patch Changes

- 0e3d153: Make local mutation campaigns inspectable and bounded, with live progress, fail-fast execution, stable input snapshots, dependency-aware reuse and supported resume. Preserve exact-candidate qualification and real command coverage while testing the worker Git observation protocol directly.

## 3.0.0

### Major Changes

- 9e7732f: Hand draft PRs to the recorded next worker kind without an implementer note. Recover failed handoffs through dispatch instead of a separate handoff command.
  Replace the removed `operator handoff --source <id> --assignment <key>` with `operator dispatch --source <id> --assignment <key>`.
  Use dispatch only when the recorded next step requires handoff recovery; do not start the successor through host commands.
  The outgoing worker stops after its closing command starts the handoff.
- 91c8eae: Require the current PR-feedback owner to record `operator pr validate --file <text|->` evidence after a changed known ready head.
  Validation is exact-head and readiness-bound, preserves ordinary review rounds and readiness, and does not replace GitHub approval or fresh stack review.
  Unknown migration heads retain their existing policy.

  Enforce source-wide merge holds for new owner and parked-supervisor merge or enqueue effects.
  A hold cannot cancel an accepted direct request or queue entry.
  Persist direct request intent before submission and recover its original UUID without duplicate submissions.
  An uncertain request without a UUID remains unresolved rather than being blindly retried.
  Keep queue membership readback, parking, batch-owned completion, and unlanded-work cleanup protections.

  Add explicitly requested local HTTP(S) opening through one fixed direct-argv opener.
  Unsupported desktop contexts refuse with a manual next step; acceptance does not prove that a browser opened.

- f6a2399: Map in-flight PR assignments to worker kinds from recorded facts and allow registered dispatch to fill remaining null kinds.
  Do not assume every older assignment keeps a null kind.
  For eligible null-kind PR records in open sources, the shipped migration uses these recorded facts:

  - Unstarted or running work without a PR association or adoption becomes `implementation`.
  - An active internal review or unfinished review handoff becomes `review`.
  - Other associated PR-open work becomes `pr-feedback`, with migration-origin readiness and parking records when absent.

  Reports, unassociated adopted PRs, ended assignments, and cleanup-only records remain null; registered plans and historical launch snapshots stay unchanged.
  When `next` requests a kind, use `operator dispatch --source <id> --assignment <key> --kind <kind>`.
  There is no general-kind fallback, and this fill cannot replace an existing kind.
  Migration-origin unknown readiness heads remain unknown; the mapping invents no historical review or ready evidence.

- 683f641: Keep three event-driven waits. Coordination now owns review upkeep instead of a separate review command.
  Replace the removed `operator review wait` command with `operator next --wait`.
  `operator review next` remains available for a nonblocking review read.
  The remaining waits are `operator next --wait`, `operator pr wait`, and `operator question wait`.
  All default to 540 seconds and accept longer whole-second `--timeout` values.
  Set an explicit timeout if a caller depends on the previous default.
  A quiet coordination or question timeout prints one line whose next step repeats that wait.
  Use `--json` when a caller needs the structured timeout result.
  A question's person-escalation notice returns once, then its wait continues until an answer or an end.
  Coordination waits return new review actions and events, not every unchanged review request.
  An explicit `--source` scope includes only that source's assignment review requests; `--all` changes the returned board, not wake conditions.
- ef43879: Render compact worker briefs from record facts and kind data, with the task and quoted intent.
  Leave workflow commands and authority rules in the worker guide, and omit empty sections.

  Replace references to removed role-skill topics with the compact routers and kind guides.
  The following paths are relative to the installed skill root:

  - Under `super-agent/`, remove references to `answers.md`, `delegation.md`, `dispatch.md`, `obligations.md`, `pull-requests.md`, `questions.md`, `reports.md`, `reviews.md`, `sources.md`, and `steering.md`.
  - Use `super-agent/SKILL.md` for coordination, questions, steering, obligations, review intake, and authority rules.
  - Use `super-agent/plans.md` for plans, one-off dispatch, adoption, report decisions, parking, and supervised merge guidance.
  - Keep `super-agent/setup.md` for registration, readiness, and installation boundaries.
  - Under `worker-agent/`, remove references to `internal-review.md`, `pull-requests.md`, `responsibility.md`, and `steering.md`.
  - Use `worker-agent/SKILL.md` for shared worker rules and the guide named by the launch's brief.
  - The six guides are `worker-agent/kinds/research.md`, `worker-agent/kinds/answer.md`, `worker-agent/kinds/prototype.md`, `worker-agent/kinds/implementation.md`, `worker-agent/kinds/review.md`, and `worker-agent/kinds/pr-feedback.md`.

  Update external links, prompt templates, and explicit skill-file inventories; the removed topic paths have no bundled aliases.
  Load the kind guide for work methods and follow CLI `next` results for workflow steps instead of expecting command lists in each brief.

- 6a74b6c: Add next-step and checked-state result fields, compact migrated refusal output, and next steps on coordination and review rows.
  Update consumers of assignment action and reason identifiers:

  - Use `worker_attention` with `worker_idle` instead of `owner_attention` with `pr_owner_idle`.
  - Replace `resume_worker` with `worker_attention`, retaining `follow_up_returned`.
  - Replace `retry_cleanup` with `clean_up`, retaining `cleanup_failed` or `cleanup_stopped`.
  - Replace the cleanup reason `cleanup_unfinished` with `cleanup_stopped`.
  - Use `replace_worker` with `handoff_failed` instead of `retry_handoff` with `internal_review_handoff_failed` or `internal_review_handoff_stopped`.
  - Use `wait` with `kind_handoff` instead of `wait` with `internal_review_handoff`.
  - Without a live worker, use `replace_worker` with `worker_interrupted` instead of `owner_attention` with `pr_wait_stopped`.

  Assignment rows no longer emit `owner_attention`, `resume_worker`, `retry_cleanup`, or `retry_handoff`.
  They also drop the reasons `kind_not_dispatchable`, `pr_feedback_loop`, `pr_wait_timed_out`, `pr_wait_stopped`, `pr_owner_idle`, `pr_not_open`, `cleanup_unfinished`, and `internal_review_running`.
  The three `internal_review_handoff` reasons also leave the assignment action set.
  Use each row's `next` instead of dispatching commands from these retired identifiers.
  A running handoff uses `wait` with `kind_handoff`; ordinary active PR work uses `wait` with `assignment_active`.
  Parked changes use `resume_pr_feedback` with `pr_feedback`, `ci_failed`, or `pr_relay_blocked`.
  A PR closed without merge uses `clean_up` with `pr_closed`, whose next command is `operator abandon --source <id> --assignment <key>`.
  Abandonment preserves the worktree and branch; deleting unlanded work still requires the person's permission.
  Review-request, message, and source rows are outside the ten-action assignment set.
  Each scope returns renamed rows once under their new keys, without rewriting stored wait keys.

  Stop parsing the former multiline refusal text.
  Use `--json` for structured results, read `next` for the command or decision, and treat `state` as only the facts that refusal checked.

- 7b8ec7f: Replace JSON input for `operator pr round`, `operator pr ready`, and `operator obligation add`.
  All three commands read files or stdin through `--file <path|->`; `--json` still selects output, not input.

  For `pr round`, write `## Findings` followed by `- <severity>, <axis>, <location>: <claim>` bullets.
  Severity is `blocker` or `nice-to-have`; axis is `Spec`, `Standards`, or `Skills`.
  For `pr ready`, write a prose `## Overview`, then `## Dispositions`.
  Disposition bullets use `- <round>.<finding> applied` or `- <round>.<finding> declined: <reason>`, with numbering starting at 1.
  Keep the Findings or Dispositions heading without bullets when there are no findings.
  Malformed review input reports line-numbered errors.

  Use `operator obligation add --source <id> --key <key> --kind <kind> [--reference <ref>] --file <path|->`.
  The file contains only the plain-text summary, not the former JSON envelope.
  The trimmed summary must contain 1 to 2000 characters.
  JSON documents, including JSON strings and scalar values, are refused.

- f446b6e: Limit each assignment to two report returns across replacement launches.
  A third `operator report return` now refuses with `report_return_limit_reached` instead of scheduling more follow-up.
  It preserves work and asks the person whether to accept, abandon, or start a new assignment.
  Replacing the worker does not reset the limit.
  Preserve the original report transaction refusal or Defect when staged follow-up cleanup also fails, and report the cleanup failure separately.
- 82cec32: Replace the Slack review transport with manual review requests that apply the author policy and keep optional thread links for SuperAgent status replies.
  This breaks the previous transport commands, channel setting, and bundled Slack workflow skill contract.
  Remove calls to `operator review ingest`, `operator review slack-done`, and `operator review slack-drop`.
  Remove `review.channel` from new configuration and stop using `review wait --slack`.
  Use `operator review add <pr-url> [--slack-thread <permalink>]` to register eligible PRs under `review.repos` and `review.authors`.
  Replace references to the removed `slack-pr-review-workflow/SKILL.md` with `super-agent/SKILL.md` for request intake and status replies.
  The SuperAgent reads Slack through its own tools and replies in the linked thread after each posted review round.
  Operator no longer reads Slack or records reply acknowledgements and retries.
  Update review-origin consumers from `slack` to `manual`; `assignment` remains the other origin.
  Read the optional thread permalink from `slackThread`.
  The shipped manual-review migration renames the stored origin and removes the retired Slack watch/effect tables.
  Previously valid channel-bearing configuration remains readable without rewriting managed files.
  Installation removes unchanged managed copies of the retired workflow and preserves unowned or modified copies.
- ccbc684: Replace JSON question, message, and report inputs with plain text or Markdown.
  Move identifiers out of JSON envelopes into flags:

  - Use `operator question ask --key <key> --file <path|->` for plain-text questions.
  - Use `operator question answer --source <id> --assignment <key> --key <key> --by super-agent|person --file <path|->` for plain-text answers.
  - Use `operator message send --source <id> --assignment <key> --key <key> --file <path|->` for plain-text messages.
  - Use `operator message ack --key <key> --file <path|->` for optional plain-text replies.
  - Use `operator report submit --file <path|->` for Markdown reports.

  The answer and message commands no longer accept `--text`.
  `--file -` reads stdin; use a quoted heredoc to preserve literal shell punctuation.
  JSON input is not a compatibility format.
  The `--json` output flag remains supported.

  Reports require these level-two headings: Conclusion, Evidence, Unresolved points, Supporting files, Human answers, and SuperAgent decisions.
  Write the conclusion as prose and the other sections as bullets, using `- None.` for empty sections.
  Use absolute supporting-file paths and `<question> Answer: <answer>` for decision bullets.
  Keep human answers separate from SuperAgent decisions.
  Source plans and report-promotion files remain JSON.

- d25ace3: Add one-off dispatch with a kind and a brief, without a plan file.
  Keep ask as the answer-kind preset, and support ordinary source reset, prune, and report promotion for one-off work.
  Promoted PR launches resolve the implementation kind and review policy without changing the report's snapshot.
  Refuse promotion before resource changes when the implementation guide is not installed for the worker's host.
  Read optional intent from `--intent-file <path|->` and questions from `ask --file <path|->`, without inline prose aliases.
  Replace the removed `operator ask --question <text>` form with `operator ask --file <path|->`.
  Write the question to a file or pass quoted-heredoc stdin with `--file -`.
  Refuse two stdin selectors before startup compatibility checks, input reads, or command effects.
- f7e2c7a: Park quiet PR feedback waits after a 540-second default timeout while retaining the worktree.
  Batch parked PR observations every 15 minutes across coordination waits.
  Resume fresh feedback workers with durable events and park-only notes, including after interrupted launches.
  Verify parked merges and run cleanup; preserve unlanded work when a closed PR requires abandonment.
  A quiet `operator pr wait` now ends the worker launch instead of keeping that worker available indefinitely.
  Checks running on the worker's pushed head keep the wait active.
  Use `operator next --wait` for parked changes; do not send commands to the ended launch.

  On the person's instruction, the recorded supervisor can run `operator pr merge --source <id> --assignment <key>` for a parked assignment.
  The selector refuses a live worker and uses the same approval, checks, threads, default-base, relay, readiness, and head guards.
  For a base that requires a merge queue, a passed gate enqueues the guarded head instead of requesting a direct merge.
  Treat `pr_enqueued` as queue acceptance, not assignment completion.
  The assignment remains `pr-open` and parked, with its worktree retained.
  Retries check queue membership before another enqueue, including after a lost response.
  Follow its `next` to `operator next --source <id> --wait`.
  Only a parked batch read that verifies the merge completes the queued assignment and starts cleanup.
  A merge retry that sees an already merged queued PR returns `pr_merge_awaiting_batch` until that batch records completion.

- 54da94e: Start fresh PR feedback workers at guarded readiness and retain complete reviewer dispositions and optional handoff notes.
  Require recorded readiness and a non-draft PR before merge.
  Record person-approved skips without eagerly marking the PR ready.
  The reviewer no longer remains the feedback owner after `operator pr ready`.
  Ready-PR association with internal review off also hands ownership to fresh `pr-feedback`.
  Stop issuing worker commands from the outgoing launch after either transition.
  The successor retains the assignment and worktree, not the outgoing conversation.
  Do not use an ended review, skipped review, or GitHub draft-state change as a substitute for recorded readiness.
  After `operator internal-review skip --source <id> --assignment <key> --person-instructed`, the live reviewer must still run `operator pr ready`.
  That skipped-review ready step needs no rounds, input file, or summary comment.
- c573bfd: Upgrade the dependency toolchain and move application sources to src and development tools to tools before Spec #373 implementation.
  Preserve installed CLI, plugin, migration, and built artifact paths.
  For direct source execution, replace `bun cli.ts` with `bun src/cli.ts`.
  Update direct development-script paths from `scripts/` to `tools/`, and use `tools/drizzle.config.ts` for Drizzle configuration.
  The installed `operator` command and the package's exported `./cli` entry remain unchanged.
  Require explicit authorization before release publication; ordinary main merges only prepare the version PR.
- f98e8f0: Require a worker kind in new assignment plans instead of an explicit completion type.
  Resolve kind defaults, preserve launch snapshots, and link the six installed kind guides in worker briefs.
  Update each new plan assignment to name `kind`, such as `research` or `implementation`, and remove its explicit `completion` field.
  The kind fixes completion; plans can still override resources and start profiles.
  Install the matched owned guides and their required upstream skills before dispatch, then check `operator ready --json`.
  Older assignments follow the separate in-flight kind mapping and explicit kind-fill rules.
- 8fbc132: End assignments whose worker resources are gone, and add `operator abandon` to end one assignment without deleting work or closing its PR.
  A worktree assignment ends when its worker and worktree are both gone; a pane assignment ends when its pane is gone.
  Resource disappearance does not prove successful completion.
  Cleanup no longer treats ignored output as unlanded work, except changed environment files.
  Preserve valuable ignored output before completion removes its worktree; ignored output no longer blocks that removal.
  State migrations no longer block on assignment state alone, but retain live-process and lease guards.
- 2d1dd34: Run worker kinds through one phase decision table with guarded exits and kind, phase, and next-action context on worker results.
  Worker commands now refuse when their kind's required exit facts are missing.
  Follow the returned `next` rather than assuming any PR or report command is valid at every phase.
  PR association and new merge requests require a clean worktree; merge also requires recorded readiness.
  A returned report reopens submission, not acceptance of the previous report; resume it and submit a fresh report before acceptance.
  The reported work phase names the command's current phase, not proof that the worker completed earlier reasoning.

### Minor Changes

- 7f3e729: Add owner-scoped open-parent refresh, audited sibling prerequisites, and dependency-only multiple-parent stacks with durable recovery and fresh-review handoff.
  Changed integration heads or review bases archive old readiness and require a fresh reviewer, including after exhausted or skipped review.
  Parked batches observe every required prerequisite before resuming a managed relay.

### Patch Changes

- 6dca374: Resolve internal review policy for live report promotions and add explicitly authorized recovery for associated drafts missing their required review.
- c88acb0: Allow person-defined worker kinds in device settings, including linked and read-only configuration.
  Validate definitions, installed guide skills, and completion-compatible next kinds before registration and launch.
- 89a10a0: Require an actionable next step on every CLI refusal, including setup, review, and merge failures.
  Preserve each owner's recovery decision and checked state through CLI output.
  Remove redundant refusal instructions from bundled skills without changing authority or safety rules.
- 7284ff2: Narrow both hosts' turn-end guards to supervised sources with a live worker launch and no covering coordination wait. Other waits and decisions no longer keep a turn open.
- 5c329a4: Update owned skills to prefer functional and procedural implementations behind named application module objects, with worked examples and meaningful constant exports.
  Clarify internal object and namespace interfaces, promotion to shared capabilities, pure selectors, and shared query/mutation-options ownership.
  Unify guidance for function-level injection, public collaborator mocks, and shared versus transient state ownership.
- 1ab6171: Adopt the person's own PR or pushed branch through one-off dispatch or a plan's numeric PR selector.
  Validate entry kinds and existing ownership, retain branch-preservation refusals, and copy ended owners' facts into briefs.
  Ready adoption records readiness without an internal review or an outgoing-worker handoff.
- 96f1be5: Give workflow refusals a structured next command or decision. Preserve guard-owned checked state and authority, quote linked-checkout recovery commands, and keep workflow syntax and startup errors within three lines.
- 27dc395: Check every built-in kind guide's skill references during readiness. Report unresolved required skills as blockers and unresolved show-me links as warnings. Include absolute show-me paths in answer launch snapshots and briefs for hosts with separate owned and upstream skill directories.

## 2.3.2

### Patch Changes

- c3a72cc: Recover missing workers during a person-instructed source reset when Herdr confirms that both the recorded pane and named agent are absent. Preserve unlanded work and refuse recovery for live workers, changed launch identities, mismatched sessions, or failed Herdr queries.
- f7f2af7: Select OpenCode's configured `worker` primary agent when dispatching WorkerAgents, including reviewers.
  Session creation previously omitted the agent, so OpenCode used its default instead.
  Refuse startup if OpenCode does not confirm the worker selection, while preserving the selected model, effort, and directory.
  Native subagents and Claude Code launches remain unchanged.

## 2.3.1

### Patch Changes

- 009a5f6: Correct the Claude turn-end guard integration test for session-scoped coordination waits.
  Consume the other session's initial wait result before checking its background wait.
  This fixes the reproducible release-check failure without changing runtime behavior or weakening session isolation.
- 0690538: Add reusable OpenCode v2 `super` and `worker` Markdown agents under `agents/opencode/`.
  Each mode loads its matching Operator skill before other tool calls.
  Shared prompts and permissions replace the inline SuperAgent configuration while dotfiles retain machine-specific model overrides.

## 2.3.0

### Minor Changes

- 7e0a682: Add `operator review slack-drop <effect-id> --person-instructed`, which drops one pending Slack effect without sending it, so a stale reply no longer has to post as the person.
  The effect is recorded `dropped` and never returns from `review wait --slack`.
  It refuses without `--person-instructed`, for an unknown effect, and for an effect that is already done or dropped.
- da8ceda: `operator message send` takes `--key <message> --text <text>` in place of a JSON file, and `operator question answer` takes `--text <answer>` in place of `--file`, so a SuperAgent steers and answers without writing a file first.
  `--file` keeps working for both, and the `super-agent` skill shows the short form.
- 493707d: Add an obligation ledger per source. `operator obligation add`, `close`, and `list` record what the SuperAgent owes the person, and `operator next` shows each open obligation in the source's `owed` field until it is closed.
- b9e99f1: Add `operator ask --question <text> [--profile name]`. It registers one research question as its own source with a read-only report assignment and dispatches its worker in the same command, so a SuperAgent delegates a question without a plan file. The `super-agent` skill now sends every question that needs more than one status call through `operator ask`.
- 05c298a: Make `operator next --wait` return only the actions that its scope has not returned yet, and wait without a source from an agent session on every source that the session supervises. A wait no longer returns for an action that turned back into a wait, for a change that its own session made, or for an owner's PR wait timeout or idle worker that clears within a minute. `next` leaves ended sources out except their prune and owed cleanup, and `operator review wait` returns only the requests its events name and those with an action. `--all` on either wait, and on `next`, returns the whole board.
- a22e1ef: One agent session supervises a source. A wait or a dispatch records the caller's session beside its Herdr pane, another session's coordination commands for that source refuse with `source_supervised_elsewhere`, and `operator source take-over --person-instructed` moves supervision on the person's instruction. The turn-end guard now speaks only to the supervising session, so a new session in the same pane gets no reminder.
- bf9520e: A PR assignment can adopt an open PR that Operator did not create. Set `adopt` to the PR number and `branch` to its head branch in the plan.
  Dispatch reads the PR, puts its branch at the PR head in a new worktree, and starts an owner whose brief says to read the PR and its review threads, associate it, and run the feedback loop and guarded merge.
  It refuses, and names the work, when the local branch has commits that the PR lacks or a worktree has the branch checked out.
  A ready adopted PR gets no internal review. An adopted draft keeps the resolved setting, and with internal review off its owner marks it ready.

### Patch Changes

- dc960f6: Guide the SuperAgent to show long answers in a `glow` pane, delegate reads, ask in plain text, and offer fallbacks.

## 2.2.4

### Patch Changes

- b424afe: Launch OpenCode workers in the full TUI so Herdr reports working and idle transitions. Create each session with the selected model and effort before attaching, without changing existing workers.
- bb20cbb: Install Anthropic's frontend-design skill through the upstream installer when running `operator install` for either supported host.

## 2.2.3

### Patch Changes

- 05918ec: Run the Nix flake release check only on Linux.
  The macOS package remains supported, but CI does not build it.
- f74b869: Add a browser-development skill for focused browser QA, debugging, accessibility checks, screenshots, and measurements.
  Guide agents to reuse an approved existing login and keep artifacts in temporary directories outside Git.

## 2.2.2

### Patch Changes

- bb7ac50: Fix Nix flake installation by updating the locked dependency cache.
  Check the Nix package on Linux and macOS before release publication.
- 5628d62: Document the complete Nix flake setup, including Home Manager inputs, host hooks, skill links, and lock updates.

## 2.2.1

### Patch Changes

- 0dd6a8e: Sync the `collections-and-iteration`, `deep-modules` and `react-composition` skills with the work tooling, so every skill from the work tooling matches it file for file, except one command line there that `bun` leaves out.
  `react-composition` treats a nullable prop as a mode when null renders other parts than a value, and as a slot when it fills one place.
  `deep-modules` no longer has the `entry-file-lint.md` topic, and `collections-and-iteration` is one `SKILL.md` again.

## 2.2.0

### Minor Changes

- 5a1fd71: New `operator next --wait [--source id] [--timeout seconds] --json`: a coordination wait that blocks until the next actions other than waits change, or until its timeout (300 seconds by default), and then returns the normal next answer with `next_actions_changed` or `next_wait_timed_out`.
  Device state records the set that each scope's last wait returned, so a change between two waits returns at once, also after a restart. It also records the running wait with its process and Herdr pane.
  The pane that last ran a source's wait or dispatched its work becomes the source's supervising pane. A wait without `--source` claims only open sources that no pane supervises yet.
  The `super-agent` skill runs the wait as a background command between coordination steps, so worker events arrive as a new turn instead of text typed into the SuperAgent's pane.
  The device database gains the `coordination_waits` table and a `supervising_pane` column on `sources`. Its migration runs once active assignments are idle, as earlier migrations do.
- 0139777: `operator report accept --promote <file>` accepts a report and promotes it into a new PR assignment of the same source (ADR-0023). The PR assignment depends on the accepted report and takes over the report's worktree, whose branch takes the PR branch. A worker that still runs keeps its pane under a new Herdr name, its brief is rewritten from the PR template, and the promotion records the steering message `promoted` that tells the worker to read that brief. When the worker had stopped, the PR assignment is ready, and dispatch starts it in the same worktree. The device database gains a `promotions` table through a migration.
- 5f7be31: `operator install --opencode` now writes Operator's OpenCode plugin to `~/.config/opencode/plugins/operator.ts`. The plugin runs the new `operator opencode hook` command for the same two guards as the Claude Code hook. It refuses a shell `git commit` whose message carries a Co-Authored-By trailer, and when a SuperAgent's session goes idle while the sources its Herdr pane supervises have running work and no `operator next --wait` from that pane runs, it continues the session once with the reason to start the wait. Another continuation needs a person prompt or a background wait that ran in between. The plugin finds the session's pane through Herdr, because one OpenCode server runs every session.
  `install --check` and `operator ready` report `opencode_plugin_missing` or `opencode_plugin_outdated` until the plugin file carries the release's version marker, so run `operator install --opencode` after the update. A linked or unmanaged plugin file stays unchanged and reports `opencode_plugin_external`. The Nix package ships the plugin at `share/opencode/plugins/operator.ts` for consumers to link.
- 7a4899b: SuperAgents now steer WorkerAgents on the record.
  `operator message send` records a keyed steering message for a running worker and types a fixed doorbell line that names the key into the worker's pane. The line carries no instruction.
  The worker reads the message with `operator message read` and acknowledges it with `operator message ack`, with an optional `--file` reply.
  `operator next` shows a reply as `read_reply` until `operator message close`, and a message whose doorbell failed or that stays pending for 15 minutes as `worker_attention`. `operator message ring` rings a pending message again.
  An answer to a worker question now reaches the worker as the steering message `answer:<question>`, which rings the worker's doorbell, and `operator question wait` acknowledges it.
  A pending or replied message is abandoned when its assignment ends.
  A promoted report's kept worker now gets the steering message `promoted` for its new brief, and `next` no longer shows `notify_worker`.
  The state migration adds the `worker_messages` table, and the `super-agent` skill replaces its steps that typed requests into a worker's pane with steering messages.
- 581ea60: `operator claude hook` now also handles Claude Code's `Stop` event as the SuperAgent's turn-end guard. It blocks the end of a turn once while the sources that the agent's Herdr pane supervises have running work and no `operator next --wait` from that pane runs. The block tells the agent to start the wait as a background command. A turn that the block continued may end, and missing or unusable device state lets the turn end.
  `operator install --claude` adds a `Stop` group beside the commit hook's `PreToolUse` group. Settings that have one of the groups get only the missing one. `install --check` and `operator ready` report `claude_hook_missing` until Claude Code settings run the hook on both events, so run `operator install --claude` after the update. A linked settings file needs the `Stop` group added to its owner.
- aaccc2d: The internal reviewer ends its review with `operator pr ready --file <summary.json> --json`.
  It refuses until every recorded finding has one disposition, each declined finding has a reason, a round 1 blocker that was applied has a round 2, and the worktree is clean at the PR head.
  It then posts one summary comment, which the CLI renders with a line for each finding, marks the PR ready, and records the ready head. A retry after a lost answer finds the earlier comment and posts no second one. When the head or the rounds changed since, the retry updates that comment.
  On the person's instruction, the SuperAgent skips a running review with `operator internal-review skip --source <id> --assignment <key> --person-instructed --json`, which marks the PR ready with no comment.
  `operator pr merge` refuses, and `operator pr wait` reports no `merge_eligible`, until the internal review ended ready or skipped. `mergeConditions` gains `reviewEnded`.
  With `review.assignments` on, the assignment reviewer is queued when the internal review ends instead of at the association.
  A launch after the review ended gets the PR owner brief, which says how the review ended. A new state migration adds the end of the review.
- bea5acb: A plan and each of its assignments accept an optional `intent` with the person's own words. An assignment's `intent` wins over the plan's.
  The brief shows it as quoted acceptance criteria after the task instructions, and the internal reviewer judges the Spec axis against it.
  The `super-agent` skill tells the SuperAgent to copy the person's words verbatim into `intent`.
- 43eb605: A plan can set an optional `maxRunning` running cap (ADR-0006).
  While that many of its assignments have a starting or live worker, `operator next` lists none of its ready assignments and shows each one as a wait with `running_cap_reached` and its `runningCap`.
  `operator dispatch` refuses a held assignment with `running_cap_reached`, and the launch reservation checks the cap again, so two dispatches cannot both pass it.
  PR owners in their feedback loop and internal reviewers count toward the cap. A recorded merge or accepted report frees its place. A replacement worker is not held.
- 7bb7506: WorkerAgents now ask their SuperAgent on the record.
  `operator question ask` records a keyed question from the worker's pane, and `operator next` shows it as `answer_question` until the SuperAgent answers with `operator question answer --by super-agent|person`.
  `operator question escalate` moves a question to the person, and `next` shows it as `person_decision` until the person's answer is recorded.
  The worker reads the answer with `operator question wait` and can withdraw a question with `operator question withdraw`.
  A question that is unanswered when its assignment ends is abandoned.
  The state migration adds the `worker_questions` table, and the brief and the `worker-agent` and `super-agent` skills describe the protocol.
- 9a61591: The CLI now owns the internal review handoff and its rounds.
  With internal review on, `operator pr associate` refuses a PR that is not a draft and a worktree with uncommitted, untracked, or unpushed work.
  A successful association records the review, closes the implementer's pane, and starts a fresh reviewer as the next launch in the same worktree. `next` shows the handoff and the running review as waits, a failed or stopped handoff as `retry_handoff`, and `operator handoff` repeats it.
  The reviewer records each round's findings with `operator pr round --file <findings.json> --json`, which refuses a third round, a second round at the first round's head, and malformed findings.
  Each launch records its resolved internal review value, and the reviewer brief comes from the recorded review instead of the PR's draft state.
  A new state migration adds the review and round records. The ready step and the summary comment stay skill text for now.
- c2f43a8: WorkerAgents no longer send text to their SuperAgent's pane.
  A worker update can no longer land in the middle of a prompt that the person is typing.
  The `worker-agent` skill and the assignment and reviewer briefs drop every step that told a worker to message its SuperAgent.
  `operator next --wait` now returns a submitted report, a draft PR ready for internal review, and a finished merge.
  `operator review wait` returns a posted review.
  A worker that meets a refusal it cannot fix records a question with `operator question ask`.
  A PR brief now puts the conclusion, evidence, and unresolved points in the PR body.
  `bun run lint:skills` fails when a line of the `worker-agent` skill tells a worker to message its SuperAgent.

### Patch Changes

- 55760e7: `operator pr merge` now merges a PR that GitHub keeps in a stack. GitHub refused these with `http_403: Merging stacked PRs via this endpoint is not supported`.
  The guarded merge now sends every PR to GitHub's asynchronous merge endpoint as a direct merge, still pinned to the guarded head.
  It reads the merge request until it ends, and it reports `pr_merged` only after GitHub shows the PR merged at that head.
- a6c0f12: Cleanup no longer stops at the worktree step when an install lifecycle script wrote ignored files, such as Husky's hook stubs in `.husky/_/`.
  Preparation now records each ignored file that appeared during the install, with its content hash, and cleanup disposes such a file only while it is unchanged.
  A changed or unrecorded ignored file still blocks cleanup. A worktree prepared before this release has no record, so its install output still needs `operator cleanup --person-instructed`.
- 01d9772: `operator pr merge` now refuses a draft PR with `pr_merge_blocked`, and `operator pr wait` no longer reports `merge_eligible` for a draft. It still reports a draft's feedback and failing checks.
  Both commands read the draft state from GitHub and report it as `notDraft` in `mergeConditions`. A PR that leaves draft at an eligible head reports `merge_eligible` on the next wait.
  The `worker-agent` and `super-agent` skills drop their prose rule against merging a draft, because the merge gate now owns it.

## 2.1.1

### Patch Changes

- 2abfc18: The `worker-agent` and `super-agent` skills and the PR brief now allow only `gh stack view --json` from the gh-stack extension.
  The relay and `operator pr merge` own every rebase, push, base change, and merge of a stack, so another `gh stack` command would race them.

## 2.1.0

### Minor Changes

- 3c8267c: New `operator claude hook` command: a Claude Code `PreToolUse` hook that denies a `git commit` whose message has a Co-Authored-By trailer, and tells the agent to commit again without it.
  `operator install --claude` adds the hook to `~/.claude/settings.json` after your own hooks, and reports it in `data.claudeHook`.
  When that file or its folder is a link or read-only, for example a dotfiles link, install changes nothing and reports `claude_settings_external` with the hook entry to add.
  `install --claude --check` reports `claude_hook_missing`, and `operator ready` blocks a Claude Code device until the hook is in its settings.

## 2.0.0

### Major Changes

- 8878458: `operator install --opencode | --claude` now also installs the upstream skills globally, so one command follows each install or update of Operator.
  After the owned skills, it installs Matt Pocock's productivity and engineering skills, `unslop` from `cursor/plugins`, and `show-me` from `humanlayer/skills`.
  Each repository is pinned to its current full commit, and the pinned `skills` installer gets one positive skill list for each repository.
  An owned refusal stops the command before the upstream install, and `--check` checks only the owned skills.
  The JSON result adds an `upstream` field with the installer version, the hosts, and the repository, commit, and skills of each source.
  `operator install matt` is removed, with no alias. Run `operator install` instead.
  `operator ready` still requires only `code-review` from the upstream skills.

## 1.2.0

### Minor Changes

- 4cf14c4: Internal review of a draft PR is on by default (ADR-0020).
  A PR brief now tells the implementer to open a draft PR, run `operator pr associate`, tell the SuperAgent, and stop. When a PR is already recorded, the brief tells the owner of a draft PR that it is the internal reviewer.
  `operator config apply --set review.internal=false` turns internal review off for the device. A plan's `internalReview` field turns it off or on for all its assignments, and a PR assignment's `internalReview` field turns it off or on for that assignment. The most specific value wins. A report assignment refuses the field.
  With internal review off, the brief is unchanged and the implementer opens a ready PR.

### Patch Changes

- 620ff52: Rewrite the `no-slop` skill.
  It now adds ASD-STE100 Simplified Technical English rules, a buzzword rule, and a business casual voice.
  It has one topic each for GitHub text, Slack messages, and replies to the person.
  Rule ids that other skills cite do not change.
- 2c2e93d: The `worker-agent` skill has a new `internal-review` topic for the internal reviewer of a draft PR: its inputs, the Spec, Standards, and Skills axes, at most two rounds, one summary comment, and `gh pr ready`.
  Its pull-requests topic tells an implementer with internal review on to commit and push everything, open a draft PR, associate it, and stop.
  The `super-agent` pull-requests topic covers the manual handoff from the implementer to the reviewer, the skip, and two rules while a PR is a draft: keep `review.assignments` off, and approve or merge no draft.

## 1.1.0

### Minor Changes

- 896fedd: A posted review is shorter and requests changes less often.
  The main comment gives the result, the counts, and one short bullet for each finding.
  The detail of an anchored finding is only in its line comment.
  `REQUEST_CHANGES` now needs a blocker with an `impact` of `breaking` or `security`.
  A breach of style or design is a comment.
  Each finding in a review draft can name its `source`, such as a skill, the project code style, an ADR, or best practice.
  It replaces the `breach` field, which the draft now refuses.
  A nice to have now needs a `short` of at most six words.
  The `pr-review` skill asks for a snippet, a `suggestion` block, or a diagram in most line comments.

### Patch Changes

- acba2b5: Sync the `react-composition` skill with the work tooling.
  The state machine topic now has one short document search example beside each rule.
  A new rule says that the transition, not the part, refuses an event that the status does not accept.
- 23b821e: An approval now cleans up the reviewer of a review request.
  `operator review post` closes the reviewer pane and removes its worktree and local branch.
  Its result has a `cleanup` field.
  The request record stays, so a renewed review request after approval starts a new round.
  `operator review next` gives that round to a replacement reviewer, which reads the earlier drafts.
  `operator review cleanup` now accepts an approved request.
  It also cleans up the reviewers that earlier Operator versions kept after an approval.
  Unlanded reviewer work stays with the person, and a failed cleanup stays visible, as for a closed or skipped request.
  A renewed request after a cleanup that kept unlanded work gets no replacement until the person runs `operator review cleanup`.
- 67471e1: Dispatch and reviewer starts now find an open project workspace by its panes when Herdr gives the workspace no checkout.
  Each pane must be in the controlling checkout or in a folder below it. Operator creates a project workspace only when none is open.
  Operator labels the root tab of a new project workspace with the repository name, and the root tab of each new or reopened worktree with the launch name. Before, these tabs showed only a number.
  The `super-agent` and `worker-agent` skills tell an agent to name its own Herdr tab for its work, in three words when possible and never more than four.
- acba2b5: Sync the `deep-modules` skill with the work tooling.
  A new topic, `errors-as-values.md`, tells a module to return each expected failure as a Result, to fold the Result once at the client boundary, and to match each error tag with no catch-all.

## 1.0.1

### Patch Changes

- d644662: `operator install --check` now reports missing skills as `skills_missing` with exit code 3, not as `skill_copy_conflict`.
  A path with different contents is still a conflict, and a conflict takes precedence.

## 1.0.0

### Major Changes

- dedd0bd: Replace the checkout-local Operator with one device-level release.
  One installed release serves every registered project on the device, and projects select no release.
  Install it globally from JSR with Bun, from the repository source at a full commit, or from the Nix flake.
  Settings and state are on the device, and each project registers once with `operator project register`.
  SuperAgents and WorkerAgents replace the old role names.
  Assignment plans, dispatch, report assignments, the PR feedback loop with the guarded merge, review requests, and source reset and prune have new commands.
  The old project setup, release selection, live probes, tracker operations, integration-branch publication, and project gates are removed.
  The bundled `operator`, `operative`, and `parallel-pr-review` skills are removed.
  `super-agent`, `worker-agent`, and `slack-pr-review-workflow` replace them.
  There are no aliases or forwarding skills.

  Before you update, finish all old crews and their work with the old release.
  The new release does not migrate, repair, or delete legacy checkout-local `.operator` state.
  It refuses to register a checkout that has that folder.
  After the old work is done, remove the folder yourself.

### Patch Changes

- 5c73bce: Require direct beside-tests for private logic and lib functions in the bundled deep-modules guidance.
  Clarify that interface tests cover the interface unit rather than every private file.
- fc21724: Ship the `my-opinions` skill.
  It holds Francisco's opinions on building software as a router with one topic for each area, so an agent reads only the topics that its task needs.
  It replaces the global `~/OPINIONS.md` file, and `pr-review` loads it before each review.
- c70d4fa: Ship the user-invoked `performance-highlights` skill.
  It updates Francisco's yearly performance highlights workbook with his merged PRs, issues, ADRs and cross-team threads since the last update, and waits for his approval before it writes the file.
  Bundled skills can now set `disable-model-invocation: true`.

## 0.9.0

### Minor Changes

- c3f0419: Ship the `parallel-pr-review` skill.
  It runs one `pr-review` for each pull request at the same time, each in a Claude agent in its own Herdr worktree, and returns one short bullet for each pull request with the verdict and the main feedback.
  Each agent bases its review on the opinions in `~/OPINIONS.md`.
  It gives each pull request of a stack its own base, verifies each verdict on GitHub, and can post the summary to a Slack thread or channel.
  `operator install` copies it into a project beside the other bundled skills.

### Patch Changes

- befa525: Sync the `react-composition` skill with the work tooling.
  A new topic covers a compound whose parts share state with phases, such as closed and open.
  The provider runs the state machine, and the context gives its states and its events to the parts.
  The compound steps now start with the machine when the shared state has phases.

## 0.8.0

### Minor Changes

- 44f008e: Ship the `collections-and-iteration` skill from the work tooling.
  It covers how to sort an array you do not own, narrow a map that can miss with one typed `reduce`, index a collection that a loop reads, and walk a collection or an object.
  `operator install` copies it into a project beside the other bundled skills.

### Patch Changes

- 6db320b: A Claude Code Operative now starts with any number of write paths and allowed commands.
  Dispatch writes the allow list to `.operator/local/claude-settings.json` in the worktree and passes `--settings <file>` in place of `--allowedTools <entries...>`.
  The launch line has the same length for every brief, so it stays inside the 1024-byte terminal input limit of macOS.
  The permissions do not change: `dontAsk`, the same allow list, and no permission prompt.
  The launch identity covers the settings content, so a recovery starts with the same permissions.
- 44f008e: Sync the `tanstack-tools` skill with the work tooling.
  A new topic covers how to transform query data with `select`.
  The Start topic tells an agent to render a date in the zone of the viewer, not in a zone that the server pins.
  The charts topic follows TanStack Charts 1.0: a ranked, a categorical, and a tone paint, a neutral for a folded tail, one shared animation object, and an exact version pin.
  The `intent` steps run `list` and `load` through the project's `intent` script when one exists.
- 44f008e: The `bun` skill now has a `bun test` section from the work tooling.
  It tells an agent to run each test file with `--isolate`, to name no path root in the `test` script, to import the code under test after `mock.module`, and to set each mock default again after `jest.resetAllMocks`.
  It also tells an agent to assert the parts of an `Intl` format, and to wait for a removed element without `expect` on a DOM node.
- 44f008e: The `deep-modules` skill no longer offers `main.client.ts` as an entry file, as in the work tooling.
  TanStack Start renders every route component on the server, so a module has `main.ts` and, for server-only code, `main.server.ts`.
  The entry-file lint pattern no longer allows `main.client`.

## 0.7.0

### Minor Changes

- 77b8700: After you upgrade, run `setup plan` and apply the plan.
  Until you apply it, `setup readiness` reports `instructions_missing` and names the earlier Operator section of `AGENTS.md`.
  `setup plan` proposes the new section in place of the section that an earlier release wrote.
  The new section tells an agent to read and change Operator configuration and state only through CLI commands.
  It no longer names the configuration file.
  It says that an agent reads its dispatch brief, the fixed artifacts, and each file that a CLI result names.
  It also says that an agent may write JSON requests for `--input`.

### Patch Changes

- 6a086c7: `operator crew next` now names the submitted commit in the `dispatch_attempt` action of a review and of a findings or diagnostic rework.
  The `command` reads `operator attempt dispatch --attempt <id> --commit <sha>`, and the `detail` names the same commit.
  Before, the action named no commit, `attempt dispatch` with no `--commit` refused with `commit_required`, and the Operator had to read the commit from Git.
- 77b8700: `operator --version` now also shows the release that the project selected.
  `operator --version --json` reports it under `data.selection`.
  A selected release has its `delivery`, `version`, `commit`, `packageVersion`, and `invocation`.
  The `invocation` is the command that runs Operator in the project.
- 77b8700: `operator config plan` now ends with the exact `config apply` command to approve, with the same `--set` and `--unset` flags.
  Only `config plan` shows that command.
  When `config apply` refuses with `approval_required` or `approval_stale`, it shows the current plan and points to `config plan` again.
  So the person approves each changed plan before an agent can apply it.
- 649c40f: `operator gate run` now reports a started runner as `pending` with `gate_run_started`.
  Herdr accepts the runner line with exit 0 and an empty answer.
  Before, Operator read that empty answer as `uncertain` with `gate_runner_not_typed` while the runner ran.
  An answer that is lost, or that Operator cannot read, is still `uncertain`.
- 0d4cd77: A producer brief now states how to compute the content identity of a path artifact: the SHA-256 hex digest of the file bytes.
  The rule appears beside `attempt submit` with the `artifact_identity_changed` refusal, so an Operative builds its result from the brief alone.
- 86009c8: `operator cleanup close` no longer refuses an Operative because its checkout holds Git-ignored files, such as the `node_modules` that an install command of the gate writes.
  A closure deletes no file, and `operator cleanup remove` still refuses a checkout with ignored files that nobody registered.
  The `unexpected_work` and `unexpected_files` blockers now name the first 20 paths, and `omitted` counts the rest.
- 77b8700: In `--json` results, a missing configuration and a configuration that needs recovery now give a `nextAction`.
- 77b8700: In `--json` results, readiness next actions and the probe fixture credential now name the command that runs the selected release.
  The other commands already do this.
- 9f51c22: `attempt dispatch` no longer refuses a launch because crew work changed an Operator-owned skill that the project tracks.
  Before, a result that edited a tracked skill copy made every later launch at that commit fail at `input_preparation` with `skill_copy_conflict`, so the result could not be reviewed and no later production dispatch could start from the integration branch.
  Now a launch keeps a committed copy that changed after the integration base, and the launch snapshot and the brief name it.
  A skill directory that crew work removed after the integration base stays removed, so the worktree holds the commit under review.
  A copy that already differs at the integration base still refuses, so a copy that a person changed is never replaced.
- 77b8700: A cleanup that refuses with `identity_mismatch` now names a malformed control reference apart from a missing one.
  For a malformed reference, the `control-reference` mismatch reports `found` as `malformed:` with the problem and each field that has no usable value.
  A missing reference still reports `none`.
- 17a1207: An Operative takes every fact of its attempt from its brief and from CLI results, and never opens the control reference.
  A command that an Operative runs now refuses with `attempt_reference_malformed` when the control reference is not a readable file, is not JSON, is not an object, or is not complete.
  The refusal names the problem and each field that has no usable value, and it no longer says that the directory carries no reference.
  Each brief now states each of these refusals beside each command that can give it: `attempt acknowledge`, `attempt submit`, `question raise`, `question acknowledge`, and `review report`.
  The answer that `question deliver` sends states the refusals of `question acknowledge` in the same words.
  The `operative` skill tells the Operative to read only the brief and the files it names under `.operator/local/`.
- 77b8700: The `operator` skill now reads the selected release from `operator --version --json` and takes the invocation from it.
  It no longer reads the release selection file.
  No shipped skill names the configuration, its editor schema, the release selection, the readiness evidence, the control reference, the launch record, the setup journal, or the crew database as a file to read.
  The skills and the README call a plan file that a CLI result names a CLI output.
- 77b8700: A missing probe fixture, an unnamed host, and an invalid configuration now name the `operator config` command that sets or shows the setting.
  The probe fixture message also names the flags that `operator config apply` takes.

## 0.6.0

### Minor Changes

- 0aaee1e: A project declares its project gate in `operator-gate.json` at the repository root: an ordered list of commands, each with a unique `name`, an `argv` array, and a required `timeoutSeconds`. The release publishes its schema as `gate.schema.json`.
  Operator reads the file at a commit and never from the working tree.
  The new readiness check `project-gate` reports a missing or invalid file at HEAD, and it does not hold back a live probe. Setup does not write the file.
  A production dispatch or replace refuses with `project_gate_missing`, `project_gate_invalid`, or `project_gate_unread` when its base commit holds no valid gate.
  The producer brief lists each gate command beside the submit command and permits it. `operator attempt submit` refuses a code result with `project_gate_not_passed` when its checks do not show each gate command, by name, as `passed`.
  A review brief permits the gate commands.
- 351f5ef: Complete the tickets of a code result only after its pull request merged.

  `crew next` no longer offers the tracker steps of an accepted code result. While a published pull request is open, it shows the wait `stack_open` with the read `operator publish status --source <id>`, which the Operator runs when the user reports a merge or a close. `crew next` never reads GitHub. `operator publish status` reads each pull request and records its state, head, base, merge commit, and merge method. After a merge commit, `crew next` offers `record_tracker`. The resolution of a code result is rendered from the merge and takes no body, and a body refuses with `code_resolution_body_not_allowed`. A step before the recorded merge refuses with `merge_not_observed`. The `publish` approval now names the resolution and the completion of each item as targets, and the plan file shows each resolution already rendered. When the source has a map issue, it also names the map amendment of each item. After the merge, the first record of a map amendment renders its exact comment to a local file, writes nothing, and refuses with `map_amendment_approval_required`, and the write runs only under a `map-amendment` approval of that exact text. A squash or rebase merge, a merge into another base, a moved head, and a close with no merge are each a stack fault: `crew next` offers `settle_publish` with the blocker `stack_fault`, and only the items of a squash or rebase merge still complete. A finished source has its gate checkout removed by an unforced Herdr removal, and every branch stays. The crew state moves to version 16.

- d37f63a: A new `operator work register` of a registered source records what changed on the tracker.
  A new open sub-issue is added at its stored position.
  A changed parent issue is a new source revision, and a changed item with no attempt takes its new content and has its dependencies checked for a cycle again.
  Both need the person's `registration-change` approval of the exact plan revision, which the preview reports as `approval`, and a registration without it is refused as `approval_required`.
  The preview names each item as new, updated, or unchanged, and its counts are `new`, `updated`, and `unchanged` in place of `items`.
  A changed item that has an attempt or is accepted is refused as `recorded_item_changed`, a recorded item that is closed and not accepted as `recorded_item_closed`, and another source kind as `source_kind_changed`.
  A recorded item is matched by its issue database id, so a renamed repository makes no second item.
- 0a95155: `work register` now refuses input that it accepted before.
  It reads the file of each path fixed input and refuses a missing file or other bytes, as `fixed_input_mismatch`, and a path outside the checkout, as `invalid_work_input`.
  `attempt dispatch` refuses a launch of production work whose base commit does not hold a path fixed input with its registered content identity, before any agent starts.
- 104e1fe: Each source now has one integration branch, `operator/integration/<source slug>`. The first code dispatch of a source creates it at the integration base, after that base passed the project gate, and records its name, its base, and the project gate on the source. Nothing pushes it.
  Every later production dispatch of the source starts from the recorded tip, so `operator attempt dispatch` takes no `--commit` for it. A `--commit` that differs refuses with `dispatch_base_not_tip`. A branch that holds another commit refuses with `integration_branch_moved` and names both tips and each worktree that has it checked out. A branch of that name that exists before the first code dispatch refuses with `integration_branch_exists`. Operator never resets or adopts a branch.
  Two sources never share a source slug: an id that loses a part in the slug, by its punctuation or by the cut at 40 characters, ends with a short identity of the whole id. A branch name that another source records refuses with `integration_branch_held`.
  The brief and the submit check of every attempt of the source read the project gate fixed on the source.
  `operator work register` refuses a new production item with `blocker_completed_after_base` when its blocker in another source completed after the integration base was fixed.
  The crew state moves to version 12. `operator update` migrates it.
- 36623a8: `operator attempt dispatch` now writes a planning records section into the brief.
  It holds the planning record of each accepted planning assignment that the assignment directly depends on, and dispatch copies the artifacts of those records into `.operator/local/planning/` in the worktree, each checked against its content identity.
  Planning work that an earlier release accepted has no record, and the brief says that it has no recorded decision.
  A recovery and a replacement attempt carry the planning records that the launch plan recorded, so they restore the same words, also after a later acceptance.
  The spec copy that a result review reads holds the same planning records as the producer brief, and the reviewer receives the same artifact copies.
  The crew state moves to version 8, so run `operator update` to migrate it.
- 7da0ae6: `operator work invalidate` of executable work now opens its correction cycle in the same change.
  The brief of that cycle carries the defect, the accepted submission, and the landed commit, and its dispatch starts on the parent of the landed commit.
  A dispatch that names another commit refuses with `correction_base_changed`.
  The cycle counts against the shared budget of three correction cycles.
  An invalidation that finds that budget spent still records the defect, pauses what read it, and records a direction request, and the claim after the user answers opens the cycle.
  A direction that the user already gave no longer withholds a dispatch or appears as `direct_limit`.
  Planning work opens no cycle.
- a4911d3: The brief is now the contract of one attempt.
  Each rule that a command refuses is one line beside that command, with its refusal name.
  A review brief names a fixed copy of the spec, the fixed point it diffs from, and the read-only `git` commands of `code-review`, which it also authorizes.
  A rework brief renders one fixed sentence for its reason, and the Operator instruction no longer reaches it.
  Every brief tells the Operative never to address the person directly.
  The `operative` skill now holds only the method of the work.
- 0c8b24f: The acceptance of a correction of a landed commit rewrites the integration branch in place. The correction takes the place of the landed commit, each later commit lands again with an equal patch after it passed the project gate at its new place, and the branch moves once. A later commit whose patch changes, that fails the gate, or that needs a commit taken out returns to awaiting review and lands again on the tip later. A correction now starts at the landed commit. Cleanup refuses with `rewrite_pending` while a rewrite has no recorded outcome, and a withdrawal refuses while a landing or rewrite intent moves the commit of the item. The crew state moves to version 17.
- 03379c8: An integration cycle now answers a result that no longer lands as it was reviewed. `operator work rework` with the reason `integration` plans the landing again and names no revision in its input: it combines the submitted commit with the recorded tip, carries a failed gate run as a fixed artifact, and refuses with `lands_cleanly` when the commit lands cleanly and no failed or flaky run exists. `crew next` offers `delegate_rework` with no blocker after a conflict, a changed patch, or a failed or flaky candidate. The cycle dispatch starts from the recorded tip, and the review of the new commit receives the reviewed patch and the interdiff.
- d79a847: `operator work accept` of planning work now records a planning record, named with `--input`.
  An acceptance with no record refuses with `planning_record_required`, also for invalidated planning work, and planning work whose own dependencies are not accepted refuses with `dependency_pending`.
  Each entry is a `human-answer`, a `requirement` whose quote is checked against its source, or an `operator-decision`, which only a `research` item may record.
  A requirement can quote the recorded revision of a work source with `{ "kind": "source-revision", "sourceId": "<id>", "revision": "<revision>" }`, and a revision that is no longer recorded refuses with `source_revision_changed`.
  The `resolve_planning` action of `operator crew next` names the record of each direct planning dependency by id, identity, and entry count, and the new read-only `operator work record --assignment <id> [--record <id>]` prints a record in full.
  `operator tracker record` renders the resolution of planning work from its record and refuses a free body with `planning_body_not_allowed`.
  A comment over the GitHub limit refuses with `comment_too_long` before the write.
  A refused requirement quote no longer stores a copy of its source.
  The crew state moves to version 7, so run `operator update` to migrate it.
- 357176d: `operator work take-out --source <id> --plan-revision <revision>` takes every withdrawn commit out of the integration branch of a source. It rebuilds the branch in the same order with nothing in the place of the withdrawn commits, lands each later commit again with an equal patch after it passed the project gate at its new place, and moves the branch once. It is bound to the registration plan revision that recorded the withdrawals, and the plan now lists the later commits that the take-out rebuilds under `rebuilds`. `crew next` offers `run_gate` with `operator gate run --source <id>` for each commit that lands again, then `take_out_commit` ahead of every landing of the source, and `settle_landing` for a take-out whose move stopped. While a take-out waits, the frontier withholds the production work of the source with `take_out_pending`, `work accept` of a code result of the source refuses with `take_out_pending`, and a registration that withdraws more landed work refuses with `take_out_pending`. A later accepted result that does not land again returns to awaiting review. A rewrite or a take-out that would return a result to awaiting review while a tracker step of it is recorded refuses with `rewrite_tracker_recorded`.
- 917dab7: The CLI now runs the project gate itself. `operator gate run` starts one gate run on a commit of a source. An Operator runner in the pane of the gate checkout of the source spawns each command from its arguments with no shell, records each outcome and its output, and wakes the Operator at the end. `operator gate show --run <id>` reports the outcome of each command and where its output is stored.
  The first code dispatch of a source refuses with `gate_pending`, `gate_running`, `gate_failed`, or `gate_flaky` until its base commit passes the gate. `operator crew next` offers the new action `run_gate`, shows the new wait `gate_running`, and names the new blockers `gate_failed` and `gate_flaky`.
  A failed run blocks, and a later pass at the same key makes the key flaky. Only a person starts a fresh series at a key, with an approval that names the key and each failed run.
  The crew state moves to version 10. `operator update` migrates it.
- 27402f7: `operator question answer` checks the exact words of a `requirement` against a stored copy of its source.
  The `source` of a requirement is now `{ "kind": "copy", "path": ... }` or `{ "kind": "approved-scope", "assignmentId": ... }`, and the old `{ "id", "revision" }` shape is refused.
  A quote that is not in the source refuses with `quote_not_in_source`.
  The crew state moves to version 3, so run `operator update` to migrate it.
- c067ebc: Dispatch records a scan of the folder that holds an Operative worktree and of the controlling checkout before a production agent starts.
  After the submit checks pass, `operator attempt submit` scans them again and records each difference on the submission as an outside change. It never refuses for one.
  The scan leaves out every worktree that `git worktree list` names, reads no home folder, and does not walk below one level.
  `operator work accept` refuses with `outside_changes_undisposed` until each outside change is disposed.
  The new `operator work dispose` command records `explained`, with a reason and the evidence, or `removed`, which passes only when a new scan no longer finds the change. It never deletes a file.
  A change in `.git/hooks/` or `.git/config` is kept only under an `outside-change-keep` approval of the user, and `operator crew next` offers `dispose_outside_changes` with the `approval_required` blocker for it.
  `operator review show` lists each outside change.
  The crew state moves to version 5.
- 5667e41: A person withdraws a registered item by removing its issue from the parent.
  The next `operator work register --plan` lists each recorded item that the read does not find under `withdrawals`, with its state and its recorded landing, and counts it as `withdrawn`.
  The withdrawal is recorded only under the person's `registration-change` approval of the exact plan revision, and Operator writes nothing to the tracker for it.
  The plan refuses while an attempt of the item or of a review of its result is active (`withdrawal_attempt_active`), while a tracker step of the item has no recorded outcome (`withdrawal_effect_unsettled`), and while a recorded dependent still names it as a blocker (`withdrawal_dependent_pending`).
  `withdrawn` is a terminal assignment state: it never satisfies a dependency, the frontier lists it under `withdrawn`, and a claim of it is refused as `assignment_withdrawn`.
  Its open cycle, open invalidation, open direction request, and each review of it that no attempt holds close with it, and its history stays.
  A withdrawn issue added to its parent again is refused as `withdrawn_item_readded`, and a new link to withdrawn work as `blocker_withdrawn`.
  The refusal `recorded_item_missing` is removed.
  A registration now reports only `counts` of the registered, updated, and withdrawn assignments and the command `operator work frontier`, and no longer lists each assignment.
  `operator cleanup remove` refuses a checkout of withdrawn work that holds a commit as `unlanded_work`, and `operator cleanup show` lists it under `unlanded`. Only the person removes it.
  The crew state moves to version 11, which records the plan revision of each withdrawal.
- 0b692f6: The brief of a rework cycle now carries what the crew state recorded about the earlier rounds of the assignment.
  It holds the concerns, the decisions, and the behavior changes of the submission that the cycle corrects, every question that an earlier attempt asked with its exact words, its interpretation, and its authority, and every earlier finding with its disposition, its reason, and the rework cycle that delegated it.
  Dispatch derives these records and the brief identity covers them, so a replacement attempt of the cycle receives the same text.
  The review brief also names the rework cycle that delegated each earlier finding.
  `operator work rework` no longer takes an `instruction`, and an input that names one refuses with `invalid_rework_input`.
- 49e3f1f: Recall an open published range before a change, and publish it again.

  `work invalidate` of a commit in an open pull request, or a withdrawal of an item whose commit is in one, makes `crew next` offer `recall_stack` with `approval_required`. `operator publish recall --source <id>` plans the recall and changes nothing. With an approval of action `stack-recall` bound to its plan revision, `operator publish recall --source <id> --plan-revision <revision>` turns each open pull request from the affected part up into a draft and adds one comment, rendered from the defect or the withdrawal record. The parts below stay open. Until the recall is done, the rewrite and `work take-out` refuse with `rewrite_published_range`.

  The next stack publication has a new number and new remote names, starts above the parts that stay open after they merge (`stack_part_open` until then), and closes each recalled pull request with a pointer to its replacement, under its own publish approval. When every code item above the recalled point is withdrawn, the recall also closes the pull requests.

  A merge before the recall is the stack fault `merged_before_recall`, and `work invalidate` of a merged commit refuses with `invalidation_merged`. When the person settles that fault, the open invalidation closes with no correction, its paused dependents return to their earlier state, and the merged part counts as landed. A close of a replaced pull request whose head is not the published commit writes nothing to it. After a settled fault that ends a part, `crew next` offers `publish_stack` for a new publication. A conflict that a retarget, a recall, or a close finds names a `stack-fault` settlement, and the person's approval of it ends the conflict.

- ab7a7b9: Publish the integration branch of a source as one integrated pull request.

  `operator publish plan --source <id>` changes nothing. It reports every refusal at once, in a fixed order, and writes every title and body in full to `.operator/local/publish-plans/<revision>.md`. `operator publish apply --source <id> --plan-revision <r>` plans again, refuses with `plan_revision_changed` when anything that ships differs, needs a `publish` approval of that revision, pushes the new remote branch `operator/<source slug>/<n>/1` in one atomic push with no force option, and opens the pull request ready for review. A repeat settles an unfinished publication by reading GitHub first. `crew next` offers `publish_stack` and `settle_publish`. The branch reviewer writes the published text in its report, and for a source with one code commit the result reviewer writes it, or the report refuses with `review_published_text_missing`. Operator never merges, never turns on auto-merge, and deletes no branch. The crew state moves to version 15.

- cb87846: Every `operator attempt submit` input now requires a `behaviorChanges` list, for code and non-code results. `[]` states that there is no behavior change.
  Each entry is `{ statement, basis }`. The basis is the approved scope, one acceptance requirement by its position, or one answered question of the assignment whose answer is a requirement or a human answer. An Operator decision is never a basis.
  Submit refuses with `behavior_change_basis_missing` when a basis does not exist, as the last check after the write paths, and names each entry.
  Each axis of a result review must state `behavior-changes` in `checked`, or `operator review report` refuses with `review_coverage_incomplete`.
  The brief numbers the acceptance requirements, states the basis rule beside the submit command, and the review brief lists each behavior change with its basis.
  The crew state moves to version 6. A submission recorded before this release keeps no list, and its review does not require the token.
- 2847a13: The Herdr plugin installs the dependencies of each new worktree from its bun or npm lockfile, so agent hooks that run a package bin work in the checkout.
  Relink the plugin from this release to get the new hook.
- 2f70420: `operator work register` refuses a write path that is not in its canonical form, and a production item with no write path, and reports every refusal at once.
  The registration report gives the number of pairs of production items of one source whose write paths overlap and that no dependency orders, and the new read-only `operator work overlaps --source <id>` lists each pair.
- 5a1a234: A person can grant more write paths to one assignment with one `write-paths-grant` approval.
  `operator work write-paths` prints the effective write paths of an assignment, and for asked paths the exact approval and each started assignment of the same source that the grant would overlap.
  `operator approval grant` refuses a grant target that is not a canonical write path.
  The brief, `operator attempt submit`, and the crew frontier read the registered write paths plus every current grant, and the grant covers rework until the registered write paths change.
- 0cf7f39: `operator work rebase --source <id> --base <commit>` rebuilds the integration branch of a source on a new base, a fetched tip of its target branch, behind one `integration-rebase` approval of its plan revision. The plan is a summary with the full plan in a local file. The new base and each commit that lands again pass the project gate first, through `operator gate run --source <id> --base <commit>`, so a failing new base is never recorded. A commit whose pull request merged into the target leaves the branch, a commit whose patch changes is taken out and returns as an integration cycle, and the new head gets a new branch review. A rebase refuses while a published pull request of the source is open, unless the person settled every stack fault of its publication; then the next stack publication carries the stopped commits and closes each pull request it replaces, with one comment that names the replacement. A pull request whose head a person moved gets no write: the plan only names it. `crew next` offers `rebase_integration` and `settle_rebase`, and a landing and cleanup refuse with `rebase_pending` while a rebase has no recorded outcome. The crew state moves to version 18.
- 584eb63: `operator cleanup remove` proves the handed-over work from the local integration branch, and it reads no remote, so a removal never waits for publish.
  The checkout must be on its attempt branch at the submitted commit, or at the dispatch base for a review. Any other head, and a detached head, refuses as `head_moved`, which names both.
  An accepted result passes when the integration branch is at its recorded tip and holds the recorded commit that carries the result, also after a merge landing.
  A moved branch refuses as `integration_branch_moved`, a deleted branch as `integration_branch_missing`, and a landing of the same source with no recorded outcome as `landing_pending`.
  A replaced commit, whose assignment was accepted through a different submission, now holds unlanded work: `cleanup remove` refuses it as `unlanded_work` with the cause `replaced`, `cleanup show` lists it under `unlanded`, and `crew next` offers no removal of it. Only the person removes it.
  The `unpushed_commits` blocker is removed, and each `unlanded` entry and each `unlanded_work` blocker names its `cause`.
- d23ae4a: Publish a pull request stack of more than one part.

  The branch review report now takes `published.cuts`: each cut names the commit `after` which the part below ends, the reason for the cut, and the text of the part above it. A cut that does not fall between two neighbouring commits of the head refuses the report with `review_cut_not_between_commits`, and the plan with `cut_not_between_commits`. The plan file shows each cut with its reason. Part `k` gets the remote branch `operator/<source slug>/<n>/<k>`, the pull requests are created from the bottom up, the lowest one targets the target branch, and each higher one targets the branch below it. Each body covers only its own commits, has a stack section, and says "Based on #m. Merge #m first." for the part below.

  After `operator publish status` records a merge commit of part `k`, `crew next` offers `retarget_pull_request` for part `k+1`. `operator publish retarget --source <id> --part <k>` changes its base to the target under the publish approval, reads GitHub first, and writes nothing when GitHub already changed it. A fault on one part stops every part above it, and the retarget refuses with `stack_fault`.

  A person settles a stack fault with an approval of action `stack-fault`, which `publish status` names under each fault. A settled squash or rebase merge counts as landed, so the source can finish. Any other settled fault ends its part, and the parts above it stay stopped.

- 07cba4b: `operator attempt submit` reads the Operative worktree with Git and refuses a result that breaks its authority limits.
  It names each refusal at once, in this order, and the first one is the reason of the result: `result_not_one_commit` when a code result is not exactly one commit on the base commit of its dispatch, `uncommitted_work` for each file that is not committed, `outside_write_paths` for each file a commit touches outside the write paths, and `result_check_not_run` for a check that could not run.
  A refusal records nothing, so the attempt keeps running and its Operative can submit again.
  A submission no longer names a pull request, and `pr_authority_missing` is gone.
  The brief states the one-commit rule beside the submit command, with its refusal name.
  The crew state moves to version 4. `operator update` refuses with `code_submission_waiting` while a code submission waits for review or acceptance, and names each one.
- 9b60e7e: `operator work accept` now lands a code result on the integration branch of its source as its last step. Every other gate of acceptance passes first, then the gate run on the planned commit, then the branch moves, then acceptance is recorded. A commit whose parent is the tip lands as itself. Any other commit lands as one new unsigned commit with an equal patch, which copies the author, the committer, both dates, and the message. A commit whose equal patch the branch already holds lands nothing and is only accepted.
  `--pr-head` is removed and is refused as an unknown option, and so are the `pr_head_required` and `pr_head_changed` refusals.
  `operator gate run --assignment <id>` gates the planned commit of one landing. `work accept` refuses with `gate_pending`, `gate_running`, `gate_failed`, or `gate_flaky` until it passes, and with `integration_branch_moved`, `integration_branch_checked_out`, `landing_conflict`, `landing_patch_changed`, or `landing_pending` when the branch cannot take the commit. Each refusal lands nothing.
  `operator crew next` offers `run_gate` for a reviewed code result, and `settle_landing` for a landing whose outcome was not recorded. Its command is a repeat of `work accept`.
  Readiness refuses a Git older than 2.40.0 with `git_too_old`.
  The crew state moves to version 13. `operator update` migrates it.
- 22bc35b: Register one branch review of each integration branch when the branch becomes final.

  The acceptance or the withdrawal that leaves every code assignment of a source accepted or withdrawn now registers a branch review in the same change, and `work accept` and `work register` report it as `branchReview`. A source with one code commit registers none. The branch reviewer starts at the head of a recorded branch snapshot, reads the fixed text of the source, which `work register` now stores, the spec copy of every item, and every earlier review of the source, and names the target commits of each finding. Its report refuses with `snapshot_drift`, `review_finding_untargeted`, or `review_finding_target_unknown`. A corrected branch finding names one `target` assignment and invalidates it in the same change, and `review dispose` refuses with `correction_target_required`, `correction_target_unknown`, or `correction_target_not_expected`. A fourth branch review of one source waits on a direction request of the scope `limit:branch_reviews`. The crew state moves to version 14.

- fb13ae9: `operator work register` reads the structure of a new source from GitHub: a specification or a wayfinder map is a parent issue with its sub-issues, and a ticket is one issue.
  The input holds only the execution fields, keyed by `<owner>/<repo>#<number>`, and the hand-written structure input is refused as `invalid_work_input`.
  `work register --plan --input <path>` previews the registration, changes no crew state, and reports a summary, a `planRevision`, and the path of the full plan.
  `work register --request <id> --owner-token <token> --input <path> --plan-revision <revision>` registers that plan and refuses `plan_revision_changed`, naming each changed part, when the tracker or the input changed.
  Each refusal of the plan is reported at once, in item order and then by blocker key.
  The crew state moves to version 9: each assignment records the identity of its issue text, and each tracker binding records its repository.
- d61175d: `operator work frontier` withholds production work that has not started when its write paths overlap the paths that unaccepted work of the same source holds, and names each holder, the number of overlapping pairs of paths, and the `operator work overlaps` command that lists them in the new blocker `write_paths_overlap`.
  `operator work claim` refuses such work with the same blocker.
  A write path that an earlier release stored is read in its canonical form, so the hold sees its overlaps, and a stored path with no canonical form fails the command and names the path.

### Patch Changes

- 7c89644: The `operator` skill router now states the five rules of the person, R1 to R5, as a whole, before every topic: the Operator is read-only, nothing merges a pull request without the explicit approval of the person, nothing tears down unlanded work, an Operative never addresses the person directly, and the Operator keeps its own context as low as possible. When a topic or a report seems to ask for something that a rule forbids, the Operator obeys the rule and brings the conflict to the user.
- d9716b5: `install matt plan` and `install matt apply` now refuse a symbolic link at a file inside a skill folder, before any write, as they refuse a link at the skill folder.
  The refusal is `upstream_unavailable` with the detail `Symbolic link in skill path: <path>`.
- a31b7de: Crew state now waits for a lock that another Operator process holds while it opens the state file. Before, the open failed at once with "database is locked". A gate runner that started while the `gate run` process still held the file then left its run running with no outcome.
- 01614d0: Dispatch starts a Claude Code Operative with `--permission-mode dontAsk` and an allow list built from its brief: the Operator CLI commands the brief names, its allowed commands, its write paths, and an outbox for `--input` files.
  The Operative never stops on a permission prompt that nobody answers.
  It raises a blocked report for each tool that its host refuses.
  A producer may also run `git status`, `git add`, and `git commit`, so it can commit its result, and a reviewer may not.
- 1dd1c64: `operator work accept` accepts an invalidated planning assignment again, so the dependents that the invalidation paused resume.

## 0.5.1

### Patch Changes

- 62038e0: Split the `deep-modules` skill into smaller topics, and point `tanstack-tools` at it.

  `deep-modules` now states the find-the-feature steps in its router, and moves sub-modules, the entry-file lint rule, and environment and per-request state into topics of their own.
  An entry file may export one interface object, and a sub-module follows the same rule one level down.
  In `tanstack-tools`, a feature's own components import its query slice through a relative path, and the `$` aggregator is for route loaders and other modules.

## 0.5.0

### Minor Changes

- 9bbd987: Run the selected JSR devDependency through a project-local Bun script. Check the project installation and reject a different running release before a live probe starts.
- 39e9704: Add a read-only `operator healthcheck` for the selected release, configuration, host selection, Herdr connection, and GitHub access.
  It lists live checks that still lack proof and reports the optional wake plugin separately.
  Add an approved `--stale-only` probe mode that declares the cost of each selected group and avoids unrelated host or tracker groups.

### Patch Changes

- 91fcbe3: Show an Operative's project, ticket, task, and role in Herdr workspace, tab, and agent labels. Name probe repository and worktree workspaces by project, while keeping attempt and agent handles stable.
- ae384c3: Record live probe resources and fixture write identities before external effects. Block repeated applies after an interruption, show remaining resources, and require scoped approval to stop probe agents and remove their worktree and scratch repository.

## 0.4.0

### Minor Changes

- d94e6c3: Let projects set Operative reasoning effort and change Operator configuration through approved CLI plans.

### Patch Changes

- 95f554c: Use an absolute worktree path for partial results and recognize the returned shell in live readiness probes.
  Give each probe run a distinct fixture amendment section so reruns do not conflict.
- 6061af2: Catch unsafe type assertions, copied reducer accumulators, conditional empty-object spreads, and high-complexity functions during lint.

## 0.3.0

### Minor Changes

- f89ce93: Ship an Operative skill for production and rework assignments.
  Add an approved CLI plan to install and update Matt Pocock skills from a pinned upstream commit.
  Pass the selected model to Herdr when launching crew agents and live probes.
- 9a8944b: Resume Operator after crew changes through a one-shot Herdr wake binding.
  Keep new Operative worktrees in the Operator pane's Herdr workspace.
  Ship the Herdr plugin with the release artifact.

## 0.2.0

### Minor Changes

- 6de2ec8: Ship six more skills: `adr`, `bun`, `deep-modules`, `react-best-practices`, `react-composition`, and `tanstack-tools`.

  `operator setup` copies them into a project beside the skills Operator already ships.
  `adr` records and maintains architecture decisions in `docs/adr/`, `bun` points an agent at current Bun docs and Bun-native APIs, and `deep-modules` sorts a TypeScript app into one module per feature or capability.
  The three frontend skills carry conventions for React effects, rendering and loading, for component API shape, and for the TanStack libraries.

## 0.1.1

### Patch Changes

- 6b9db67: Keep concurrent GitHub calls in the release test log and locate Bash through the test environment, so quality checks do not fail on a lost log entry or a machine without `/bin/bash`.
- Ship an installation guide and CLI documentation with the JSR release.

## 0.1.0

### Minor Changes

- 90574e6: Update and release one matched Operator version.

  `operator update` selects the exact release a project coordinates with, refuses while work is in flight, verifies a backup before it migrates a recorded format, and installs the CLI code and the owned skills together.
  The release artifact carries runnable ESM, public declarations, the complete owned-skill directories, and the generated configuration schema, so neither delivery path runs a build.

- 8474842: Review a pull request on a design axis beside Standards and Spec.

  The `pr-review` skill asks where the functionality landed, which module owns the use case, and what a caller must now know.
  It runs that pass whether or not `code-review` is available, because `code-review` judges lines and this axis judges placement.
  The rules arrive as `DESIGN.md` inside the installed skill, and the three axes compete for the same caps of three blockers and two nice to haves.
