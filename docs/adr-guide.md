# Operator's ADR guide

Before writing or amending an ADR, invoke `domain-modeling` and read this guide.
Use the Skill for domain vocabulary, its three criteria for recording a decision, and general ADR guidance.
Use the house shape below in place of the upstream minimal template.
Keep superseded records in place, overriding the upstream advice to delete them.

## Choose the operation

- **New decision.**
  When the decision meets all three criteria, add the next numbered file, `NNNN-kebab-slug.md`, under `docs/adr/`.
  Start at `0001` and keep the sequence gap-free.
- **Scope amendment.**
  Append `Amended YYYY-MM-DD: <what changed about the decision>.` to Status and update the body to describe the decision as it stands.
  Keep the same number and path.
- **Supersession.**
  Add the replacement as the next numbered record.
  Change only the predecessor's Status to `Superseded by ADR-NNNN.`
  Keep the predecessor's path, number and body.
  Never delete or renumber it, so old references keep working.
- **Implementation-only change.**
  Leave the ADR alone when the decision still holds.
  Put changes to a filename, tool flag or implementation mechanism where developers already look for them.

For example, `ADR-0007` chooses to cache decoded work on each request worker to avoid a network round trip.
Add `0007-cache-decoded-work-on-each-worker.md` after `0006`.
If the same policy later expands to background workers, append `Amended 2026-12-23: the policy includes background workers.` to Status and extend the Decision to cover them.
If a shared cache replaces that policy, write `0008` and change only `0007`'s Status to `Superseded by ADR-0008.`
Renaming the worker cache module at any point does not change either record.

## Write the record

```md
# ADR-NNNN: <the decision as a short sentence>

## Status

Accepted - YYYY-MM-DD. Decided in #NNN. Amended YYYY-MM-DD: <one clause>.

## Context

## Decision

## Consequences

## Alternatives considered

Related: ADR-NNNN (<how it relates>).
```

- **Title.**
  State the decision and match the number in the filename.
- **Status.**
  Keep dates, issue or PR numbers, and amendment clauses here.
  Include `Decided in` when there is an originating issue or PR.
- **Context.**
  Describe the problem and the forces in two to six past-tense sentences.
  Describe the behavior that drove the choice.
- **Decision.**
  State what holds in the present tense and why.
  Name technologies when they are the choice itself.
  Prefer the glossary's terms.
  Route paths, flags, exports and versions to implementation docs.
- **Consequences (optional).**
  Include this section when there are surprising downstream effects to record.
- **Alternatives considered (optional).**
  Include this section when a future maintainer is likely to propose a rejected option again.
- **Related.**
  Cite existing records by number and say how they relate.
  Make a reference reciprocal when it matters to both decisions.

## Apply the rename test

Would this statement still be true if implementation files moved, names changed, or code was rewritten while keeping the decision?
Keep the rationale and trade-off in the ADR.
Leave discoverable mechanics in code and config.
Put coding conventions in the project's code style, local gotchas beside the code, and operational facts in the README.
Cite the ADR where its rationale helps explain a convention or gotcha.

### A drifted ADR and its decision form

The original React Compiler record described the build and lint configuration:

```md
1. Enable React Compiler in the Vite build.
   `@vitejs/plugin-react` v6 exposes it via the `reactCompilerPreset` helper, run through `@rolldown/plugin-babel`.
2. Remove the `react-perf` plugin and its
   `jsx-no-{jsx,new-array,new-function,new-object}-as-prop` rules.

## Amendment - 2026-08-19

- The `react/react-compiler` rule split into per-diagnostic rules.
- `@tanstack/react-table`, which once forced a bailout, is no longer installed.
```

The decision form keeps the choice and the reason:

```md
## Decision

Enable React Compiler for the whole app in infer mode so components and hooks are optimized without opting in.
The compiler skips code that breaks the Rules of React, so lint catches those cases.
Inline props do not require manual memoization solely for performance.
```

The preset and rule names belong in the build and lint config.
Renaming the rules and dropping the incompatible dependency did not change the decision, so neither warrants an amendment.

Before saving, check that the title number matches the filename, each reference resolves, and the Context and Decision tell a future reader why the project chose this.
Format the changed files.
