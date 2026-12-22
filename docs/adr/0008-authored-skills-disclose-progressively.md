# ADR-0008: Authored skills disclose progressively

## Status

Accepted - 2026-08-31, in the work tooling before the fork (ADR-0021).

## Context

Portable Frontmatter has no field that turns off model invocation, so every authored skill is model-invoked, and its description is loaded on every turn in both Supported Agents.
A Consumer Project install copies every file in the skill, so a file no task reads is still carried by every repo that installs it.
Both costs are paid per turn and per consumer, not once by the author.
Upstream skills that were evaluated carried dozens of rule files and a compiled copy of all of them beside the skill, and no task read more than a few.

## Decision

An authored skill discloses progressively: its `SKILL.md` is a Router, and the rules sit in Topic Files that load only when a task needs them.
The `writing-for-agents` skill is the source of truth for how to write a skill; this record fixes what Operator requires.

- The Router carries the trigger, the one or two claims the skill turns on, and the pointers to the Topic Files. It does not carry the rules.
- A Topic File groups the rules that fire together, so one task loads one file.
- A skill an agent reads in full is one `SKILL.md`, and it carries its rules there. Below roughly 150 lines there is nothing to disclose, and a Router plus one Topic File buys a migration at the price of a second read on every use. Split on the second topic, not before.
- Related rules fold into one statement with one worked example, rather than one section per rule.
- Every folded rule is still stated as a rule, and its section heading is that statement, written in the imperative. A rule taught only inside a worked example is not stated, and folding that hides guidance is a worse skill, not a cheaper one.
- The headings are the rule index, so a Topic File carries no separate `## Rules` list. A list beside the sections states each rule a second time, and the two copies drift on the first rewording.
- A `## Steps` list earns its place only by stating a procedure the sections do not. A list that mirrors the section order one for one is the same rule stated a third time, so it goes.
- No compiled document. A compiled copy of the whole skill beside the skill doubles what a consumer carries and adds a second source of truth for every rule.
- The description says when to use the skill, in one or two sentences, and nothing else. It is the whole trigger surface and the only part every agent pays for on every turn, so it opens on the trigger, names the distinct cases, and stops. What the skill is, contains or does stays in the body, because the agent reads the body only after the pointer fires.

## Consequences

- A Router costs a second read when the agent picks the wrong Topic File. The cure is the pointer wording in the Router, not a fatter Router.
- A skill that predates this record changes shape when someone next edits it, not before.
