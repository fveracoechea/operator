# Enforcement over prose

## Turn a rule into a check, not a paragraph

Determinism wins over documentation and context files. A lint rule or a CLI check steers an agent at the moment it breaks the rule, costs no context until it fires, and saves a turn.
Evidence: the diff adds a rule to a doc, a skill or an agent instruction file that a lint rule or a check could enforce.
Not a finding: a judgment that no tool can check, such as where a use case belongs.
Strength: opinion

## Delete a rule from the doc when a check enforces it

A rule stated only in a document or a context file is a suggestion. The agent can skip it, and it costs context on every run. Make it a lint rule, a ruleset, or a CI check, and delete it from the document.
Evidence: the diff adds a lint rule or a check and keeps the same rule as prose in a doc or a skill.
Not a finding: a one-line pointer from the doc to the check.
Strength: opinion

## Answer recurring drift with a lint rule, not a stronger ADR

When drift recurs, write a lint rule, not a stronger ADR.
Evidence: the diff rewords an ADR or a doc to stress a rule that code keeps breaking.
Not a finding: an ADR that records why a new lint rule exists.
Strength: opinion

## Give coding agents one predictable way to write each thing

Give coding agents one predictable way to write each thing, so the result is easy to review. A constraint earns its place when it prevents a real class of mistakes or removes a second way to write the same thing. An equivalent style rewrite is no reason to turn a rule off. A real false positive is.
Evidence: the diff turns a rule off because the fix is an equivalent style rewrite, or adds a constraint that prevents no real class of mistakes and removes no second way to write the same thing.
Not a finding: a rule turned off for a real false positive, with the reason.
Strength: opinion

## Make every rule error or off

Every rule is error or off. A warning never reaches an agent, so it does nothing.
Evidence: the diff sets a lint rule or a check to warn.
Not a finding: a rule set to error or off.
Strength: opinion

## Enforce the part of a convention that has no exceptions

Enforce the part of a convention that has no exceptions, and keep the rest as the documented default. A rule that needs many disable comments teaches authors to suppress it.
Evidence: the diff adds a rule that needs many disable comments, or adds many disables of one rule.
Not a finding: a rule that enforces the part with no exceptions, with the rest documented as the default.
Strength: opinion

## Ship only the custom rules in a shared lint config

A shared lint config ships only the custom rules nobody else publishes. A consumer installs upstream presets directly and picks its own built-in rules.
Evidence: the diff adds an upstream preset or a built-in rule to a shared lint config that consumers install.
Not a finding: a custom rule that no other package publishes.
Strength: opinion

## Turn strict settings on one folder at a time

A gradual migration turns strict settings on one folder at a time, so the config shows what is done and nothing migrated slips back.
Evidence: the diff turns a strict setting on for the whole codebase with disables in the folders not yet migrated, or turns it off again for a migrated folder.
Not a finding: an override that turns the setting on for one more folder.
Strength: opinion

## End a lint message with the topic that explains the fix

A lint message ends with the skill topic that explains the fix, and a test checks that the topic covers it. A pointer that no test checks goes stale, and the agent reads a topic that does not explain the fix.
Evidence: the diff adds a lint rule whose message names no skill topic, or names one with no test that checks it.
Not a finding: a rule whose message alone is the full fix.
Strength: opinion

## State the reason in a lint disable comment, through the linter's own check

A lint disable comment states its reason. Turn on the linter's own check for it, not a bespoke branch in a custom rule.
Evidence: the diff adds a disable comment with no reason, or adds a reason check to one custom rule in place of a check that covers every rule.
Not a finding: a disable comment with its reason after `--`.
Strength: opinion

## Enforce in CI, and treat an agent hook as a nudge

An agent hook is a nudge that saves a turn. Enforcement lives in CI. A mis-wired hook fails open.
Evidence: the diff adds a rule to an agent hook that no CI check also enforces.
Not a finding: a hook that runs a check that CI also runs.
Strength: opinion

## Give every adapter of one check a parity test

Every adapter of one check, such as the CLI, the hook, and the plugin, gets a parity test that gives each adapter the same input and expects the same findings. Adapters drift on settings that only one of them reads.
Evidence: the diff adds or changes an adapter of a check with no test that runs it against the same input as the others.
Not a finding: a check with one adapter.
Strength: opinion

## Read review tooling from the base ref

Review workflows read their tooling from the base ref, so a PR cannot choose the tooling that scores it.
Evidence: the diff adds a review step that runs scripts, prompts or configs from the pull request head.
Not a finding: a step that only reads the pull request's diff and files as the input it judges.
Strength: principle

## Pin a third-party action by commit SHA

Pin third-party actions by commit SHA. A tag is a name its owner can move.
Evidence: the diff adds a `uses:` of a third-party action at a tag or a branch.
Not a finding: an action from the same repository, by local path.
Strength: principle

## Verify each guard against a deliberate break

Verify every guard against a deliberate break. A guard that cannot fail is vacuous.
Evidence: the diff adds a guard, such as a check or a test of a safety rule, with no evidence that it fails when the rule breaks.
Not a finding: a guard whose test suite already breaks it on purpose.
Strength: opinion
