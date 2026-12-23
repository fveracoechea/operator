---
name: unit-testing
description: 'Use to decide whether a unit test earns its place, prove that it catches a deliberate break, fix a vacuous assertion, or kill a mutation testing survivor.'
---

# Unit testing

A unit test earns its place when it catches a real break in the project's behavior.

- Test value, a deliberate break in finished code or a vacuous assertion: [writing-tests.md](writing-tests.md).
- A survivor from `operator mutate` or a Mutation Testing Row: [mutation-testing.md](mutation-testing.md).
- Caller-facing seams and real or fake collaborators: `deep-modules`, topic `module-tests.md`.
- Explicit test-first or red-green-refactor work: `tdd`.
