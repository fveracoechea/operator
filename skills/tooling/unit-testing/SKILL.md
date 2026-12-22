---
name: unit-testing
description: 'Use when you write, change or review a unit test, decide whether a file needs one, or when a review reports a mutation testing survivor.'
---

# Unit testing

A unit test earns its place when it goes red on a real break in this repo's code.
When a project turns on mutation testing, the code-review Workflow checks that claim: it breaks the changed lines on purpose, and lists each break that the tests beside the unit let through as a survivor.

- Writing, changing or reviewing a test, or deciding whether a file needs one: [writing-tests.md](writing-tests.md).
- A mutation testing survivor in a review, or a test that passes and you cannot see how it fails: [mutation-testing.md](mutation-testing.md).

Other skills hold the rest:

- What a good test is, and the red-green loop that writes one: the `tdd` skill.
- A test of a deep module, and where its fakes go: the `deep-modules` skill, topic `module-tests.md`.
- The Bun test runner and its mocks: the `bun` skill.
