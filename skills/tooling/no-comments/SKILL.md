---
name: no-comments
description: Use before writing or editing a comment in any code, when the user wants comments cut, or when auditing a Comment Sicko report.
---

# No comments

A comment costs attention on every read, and goes stale the moment the code moves.
Comment Sicko enforces this rulebook, and so does every agent that writes code.

## Keep only what the keep-list names

A comment stays only when it claims one of these clauses, word for word, and the claim is true today.
Everything else dies.
A directive that is not a suppression claims no clause: it is machinery, so it stays untouched, and a report lists it neither as a keep nor as a deletion.
See [Directives](#directives).

- **Foreign constraint**: one JSDoc sentence that names something we cannot change: a vendor, platform or protocol behavior, an upstream bug, or a legal constraint.
  _"Safari fires no `blur` on a removed node."_
- **Public API**: one JSDoc sentence on a declaration that the package's `exports` map reaches, as its contract.
- **See link**: a `@see` to an ADR, an upstream issue, an RFC or vendor docs.
- **Allowed tag**: a tag from [Use only the allowed tags](#use-only-the-allowed-tags).
- **Justified suppression**: a suppression whose reason names a real false positive or a constraint we cannot change. See [Never delete a suppression alone](#never-delete-a-suppression-alone).

A surprise in our own code is never a keep.
The comment dies, and its symbol gets a **Reshape Flag**: a rename, an extraction, a type, a test, a lint rule or a redesign that makes the code say what the comment said.
A `@see` to our own tracker for a workaround dies the same way, with a Reshape Flag.

## Doubt deletes

`IMPORTANT`, `do not remove`, `too risky`, `fine for now` and long justifications are scent, not proof.
Read the code around the claim, and trace the named symbol or call with the tools you have.
A claim you cannot confirm today on a live path dies.
When you are not sure a keep clause applies, the comment dies.

When you judge a comment that is already there, it stays word for word or goes whole.
Never shorten, reword or polish one into a smaller alibi.
The rewrites below are for the author of the code: moving a keep into a JSDoc sentence in [Where a comment goes](#where-a-comment-goes), and cutting a JSDoc to one sentence in [One sentence](#one-sentence).

## Where a comment goes

Two lint rules hold the form of a comment, so lint finds a comment in the wrong place and this rulebook judges what is left.
`operator/jsdoc-only` allows prose only in a JSDoc block directly above a top-level function, constant, class, type or interface.
An `export` in front of the declaration is fine, and a directive may sit between the block and the declaration.

The rule fails every other comment:

- A `//` line comment or a `/* */` block comment, also at the end of a code line.
- A JSX comment, `{/* ... */}`.
- A JSDoc block on a class member, on an object method, on a `let`, or on a statement that is not a declaration.
- A second JSDoc block above the same declaration.

Move what the comment says into the JSDoc sentence of the declaration when it is on the keep-list, or delete it.
When a comment explains _what_ the code does, the code is the problem: rename or restructure it.

## Traps in a function body

`operator/jsdoc-only` fails every comment inside a function body, a JSDoc block too.
A foreign constraint inside a body moves out, in one of two ways:

1. Put it in the JSDoc sentence of the function or constant that holds it.
2. Give the value a name. A named constant at the top level, with its own JSDoc sentence, carries a magic number, an order or a unit.

_Before:_ `// 300ms, the Base UI exit animation` above `setTimeout(close, 300)`.
_After:_ `/** The Base UI exit animation, so the popover unmounts after it. */ const EXIT_MS = 300`, and `setTimeout(close, EXIT_MS)`.

## Dividers

`operator/jsdoc-only` bans a divider: `// ---- Column 2 ----`, `{/* HEADING */}`, or a `/*****/` run.
A divider labels a block that is too long to read.
Extract the block into a named function or component, and the name is the label.

## One sentence

`operator/one-sentence-jsdoc` fails a JSDoc description with more than one sentence or with a blank line in it.
A block that runs past one sentence is usually a constraint with a story around it.
Keep the constraint, and cut the story.

The rule also fails the `@param` and `@returns` tags, because the TypeScript types already say them, and every tag outside [Use only the allowed tags](#use-only-the-allowed-tags), such as `@remarks` or `@example`, because a tag must not carry the prose that the sentence left out.
A blank line between the sentence and the tags is fine.

## Use only the allowed tags

- `@see`, for an ADR, an upstream issue, an RFC or vendor docs: `@see docs/adr/0018-the-code-review-workflow-runs-the-review-and-its-ci-jobs-keep-a-trust-split.md`.
- `@deprecated`, with what to use instead.
- knip's tags, `@public`, `@internal`, `@beta` and `@alias`. A `@public` on an export that nothing references keeps knip quiet, so a deleted one turns a green unused-code check red.
- `@license`, `@preserve`, `@vitest-environment` and the JSX pragmas such as `@jsxImportSource`.

## Directives

A directive is text that a tool reads.
It is machinery, not prose, so `operator/jsdoc-only` allows it anywhere, also inside a function body, and it stays untouched:

- `oxlint-disable` and `eslint-disable`, with a reason after `--`, and the `oxlint-enable` or `eslint-enable` that closes one. `operator/jsdoc-only` fails a disable with no reason, and `operator/disable-reason` fails one that turns off a `operator/*` rule.
- `@ts-expect-error` and `@ts-ignore`, with a short reason after it, and the file-level `@ts-nocheck` and `@ts-check`.
- `Stryker disable` and `Stryker restore` comments.
- `prettier-ignore`, `biome-ignore` and `@vitest-environment`.
- A coverage ignore: `istanbul ignore`, `v8 ignore` or `c8 ignore`.
- A bundler annotation: `#__PURE__`, `@__PURE__`, `#__NO_SIDE_EFFECTS__`, `@__NO_SIDE_EFFECTS__` or `@vite-ignore`. A deleted one changes the bundle, and no check turns red.
- A webpack magic comment: `webpackChunkName`, `webpackIgnore`, `webpackMode`, `webpackPrefetch`, `webpackPreload`, `webpackInclude`, `webpackExclude`, `webpackExports` or `webpackFetchPriority`. A deleted one changes the bundle too.
- A triple-slash reference, `/// <reference types="..." />`.
- A legal comment, `/*!`, `//!`, `@license` or `@preserve`. A human exempted it from cleanup, so it stays word for word.

A stylesheet is not in these rules.
The comment above a bare class in the app stylesheet is a directive: `operator structure` requires it.

## Never delete a suppression alone

A lint, TypeScript or Stryker suppression is judged like a comment, with one difference: it is never deleted alone, because deleting it without the fix turns lint red.

- It survives when its reason names a real false positive or a constraint we cannot change.
- Otherwise its symbol gets a Reshape Flag that names the rule id, and the suppression stays until the fix removes it.

## Noise

These die by construction, whatever they say:

- Restating the line, the function name, or the type below it
- A per-field description on a type where the field name already says it
- A file-header essay
- A design-doc or issue reference, for example `#116`, "matches the design", or "see inventory section 9". An ADR or an upstream issue is a `@see` tag.
- Narration of mock and fixture data
- Arrange, act, and assert steps, or a comment that restates the `it(...)` description
- Commented-out code
- Rationale for a decision nobody would question

## Before you push

Apply the rulebook as you write: the comment you never type is free.

- On OpenCode, call the `comment-sicko` subagent on your diff before you push, then audit its report as below.
- From a terminal, `operator workflow comment-cleanup` judges the comments your working tree adds, applies the verified deletions, and writes Reshape Flags to `flags.md` in its run folder.
  The patch is `patch.diff` in the same folder, and `--deliver return` leaves the tree alone.

## Audit a report once

Comment Sicko only reports: deletions with their file and exact text, keeps with the clause each one claims, and Reshape Flags.
The parent session audits the report once, applies what it accepts with its own edit tools or with `git apply` on `patch.diff`, and reports the rest open.
There is no rerun.

- Reject a deletion outside the scope you gave, and one that hits a keep-list clause you can prove in scope. Restore nothing else.
- Keep a Reshape Flag on a surprise in our own code actionable, and leave its comment deleted.
- Reject a flag whose reason misstates the code, or that treats intentional code we keep as guilty.
- Accept a keep only with proof that it is about something we cannot change. Delete a keep that is refuted or still in doubt.
- Before accepting a thin `IMPORTANT` or `do not remove` kill or keep, trace its symbol. A kill still in doubt stays killed.
- Check the scope for a suppression the report missed. One that guards correctness or safety gets a Reshape Flag.
- Decide each deletion that Apply listed as skipped by hand, against this rulebook.
