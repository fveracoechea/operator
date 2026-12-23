# Working with agents

# Skills

## Keep a skill a small router with topic files

A skill is a small router with topic files that load only when a task needs them. Split on the second topic, not below about 150 lines.
Evidence: the diff adds a second topic to a one-file skill, or a skill file well over about 150 lines with no topic files.
Not a finding: a one-topic skill under about 150 lines.
Strength: opinion

## Say only when to load in a skill description

A skill description says when to load and nothing else. Every agent pays for it on every turn.
Evidence: the diff adds a skill description that says what the skill holds or how it works, not when to load it.
Not a finding: a description that names the tasks or triggers that load the skill.
Strength: opinion

## Turn a proven skill procedure into software

Skills are not software. A skill is a prompt that you pay for every time it runs. When its procedure has proven to work, turn it into a CLI command, a lint rule, or a check. The skill then shrinks to a pointer to that tool.
Evidence: the diff grows a skill with a procedure that already runs the same way every time, where a command, a lint rule or a check could do it.
Not a finding: a skill step that needs judgment.
Strength: opinion

## Name and run the check that a skill's edits feed

A skill that edits what a check reads names that check and runs it, because the skill can delete what the check requires. The check is the software, and the skill defers to it.
Evidence: the diff adds a skill that edits files a check reads, and the skill does not name or run that check.
Not a finding: a skill that only reads those files.
Strength: opinion

## Prove a skill example that says what a tool reports

A skill example that says what a tool reports is a claim. Run it through that tool, or make it a fixture test. Three React Compiler examples in one skill were wrong, and the linter found each error in a minute.
Evidence: the diff adds a skill example that states what a linter or a tool reports, with no fixture test and no run of the tool.
Not a finding: an example whose output a fixture test checks.
Strength: opinion

## Let headings be the rule index

Headings are the rule index. A separate rules list is a copy that drifts.
Evidence: the diff adds a list of rules that repeats the headings of the same document or skill.
Not a finding: a router that links to topic files.
Strength: opinion

## Give a skill one seam, and name its neighbours

A skill owns one seam and names its neighbours. The package skill covers the API, the team skill covers the conventions on top.
Evidence: the diff adds content to a skill that another skill owns, or a skill that does not name the neighbour for the next seam.
Not a finding: a pointer to the neighbour skill.
Strength: opinion

## Author a skill instead of shadowing a vendored copy

Every skill has one home. Author it instead of shadowing a vendored copy.
Evidence: the diff adds a skill with the name of a vendored skill, or edits a vendored copy by hand.
Not a finding: a pull request that drops the vendored name from the allowlist and authors the skill in the same change.
Strength: opinion

## Install personally only what no project owns

An agent resolves a personal skill before a project skill of the same name, so a personal install of a team-managed skill shadows it everywhere with no warning. Install personally only what no project owns.
Evidence: a setup step installs a skill in the personal skill directory that a project also ships.
Not a finding: a personal skill that no project ships.
Strength: opinion

## Write to the portable frontmatter floor

Write to the portable frontmatter floor. A field one agent silently drops makes a skill look correct in both and behave differently.
Evidence: the diff adds a skill frontmatter field that one of the supported agents drops.
Not a finding: a field that the skill also repeats in its body, because one agent drops it.
Strength: opinion

# Agent workflows

## Let agents judge, and let deterministic steps act

Workflows are deterministic code, and agents only judge. An agent returns findings and code changes as data. Deterministic steps do every side effect: git, posts, lint, tests and applying patches.
Evidence: the diff gives an agent a side effect, such as a git command, a post, or a patch it applies itself.
Not a finding: an agent that returns findings or a patch as data for a step to apply.
Strength: opinion

## Use several Domain-specific Agents, not one general reviewer

Several Domain-specific Agents, each with one kind of review or check, beat one general reviewer. Each stays in its lane, and a report outside its scope fails to decode.
Evidence: the diff adds one agent that reviews several kinds of concern, or a report schema that accepts findings outside the agent's scope.
Not a finding: a new agent for one more kind of review.
Strength: opinion

## Decode an agent's report against a schema at the tool call

An agent's report is decoded against a schema at the tool call. A malformed report goes back to the model, and a silent drop loses a real finding.
Evidence: the diff reads an agent's report from free text, or drops a report that fails to decode.
Not a finding: a report tool whose schema decodes each call and returns the error to the model.
Strength: opinion

## Record each step's result for a replay

Record each step's result, so a rerun replays finished steps instead of paying for them again.
Evidence: the diff adds a workflow step whose result is not recorded, so a rerun runs it again.
Not a finding: a step that is cheap and has no side effect, with the reason.
Strength: opinion

## Let a local run use more tools than CI

A local run may use more tools than CI, such as the web, `gh` and scripts, so it finds more and never less. CI stays within the org's policy.
Evidence: the diff gives a CI run a tool that the org's policy does not allow, or gives a local run fewer tools than CI.
Not a finding: a local run with extra tools beside a CI run within policy.
Strength: opinion

## Get a person's approval before anything posts as them

A person approves before anything posts as them. A local run drafts, and an explicit flag skips approval.
Evidence: the diff posts as a person from a local run with no approval step and no explicit flag.
Not a finding: a draft that waits for approval, or a run that the person starts with the skip flag.
Strength: principle

## Hand back a short summary and file paths from a tool

A tool hands back a short summary and file paths, never the full result, so the caller's context stays small.
Evidence: the diff adds an agent tool that returns a full result in its reply.
Not a finding: a tool whose full result is shorter than a summary would be.
Strength: opinion

# Context for agents

## Vendor a core library's source for agents

Vendor a core library's source as a git subtree pinned to the installed tag, and point `AGENTS.md` at its LLM docs. Agents learn from real code and tests, and they rarely search `node_modules`.
Evidence: the diff bumps a vendored core library with no subtree update to the installed tag, or vendors one with no `AGENTS.md` pointer.
Not a finding: a library that agents do not need to read.
Strength: opinion

## Route every agent through one routing doc

One routing doc links agents to `llms.txt` pages, documented patterns and the skill for each task. Every agent reads the same `AGENTS.md`, and `CLAUDE.md` only points at it.
Evidence: the diff adds agent guidance to `CLAUDE.md` or another agent file in place of `AGENTS.md`, or a second routing doc.
Not a finding: a `CLAUDE.md` that only points at `AGENTS.md`.
Strength: opinion

# Acting for Francisco

## Mark facts verified or unverified

Mark facts verified or unverified. Settled decisions stay settled.
Evidence: a report states a fact with no mark of whether it was verified, or opens a decision again that was settled.
Not a finding: a new fact that changes a decision, raised as a question.
Strength: opinion

## Name the checkable rule

Name the checkable rule, such as a lint rule id, instead of asserting a prohibition.
Evidence: a report or a doc says something is not allowed, with no rule id or check that holds it.
Not a finding: a judgment that no tool can check, with its reason.
Strength: opinion

## Track the feedback you receive

Track the feedback you receive, so a mistake corrected once does not repeat in the next module.
Evidence: the diff repeats a mistake that a review already corrected in an earlier module.
Not a finding: a new kind of mistake.
Strength: opinion

## Keep write tokens away from the step that reads untrusted content

The step that reads untrusted content never holds a write token. One audited write path.
Evidence: the diff gives a write token to a step that reads untrusted content, such as a pull request's diff or an issue body, or adds a second write path.
Not a finding: a read-only token in the step that reads untrusted content.
Strength: principle
