---
name: testing
description: 'Use when choosing or running tests, reproducing a defect, characterizing legacy behavior, choosing test doubles, checking assertions or investigating mutation survivors.'
---

# Testing

Choose the smallest test that can expose a requirement violation. Widen the run as more callers depend on the change.

- Test level, technique, focused selection or wider suite: [choosing-tests.md](choosing-tests.md).
- Bug reproduction, nearby cases or a migration baseline: [regressions.md](regressions.md).
- Real collaborators, fakes, stubs, mocks or shared contracts: [collaborators.md](collaborators.md).
- Test value, coverage, a deliberate break or a vacuous assertion: [writing-tests.md](writing-tests.md).
- A survivor from `operator mutate` or a Mutation Testing Row: [mutation-testing.md](mutation-testing.md).
- Caller-facing seams and framework adapters: `deep-modules`, topic `module-tests.md`.
- Explicit test-first or red-green-refactor work: `tdd`.
