# Mutation testing

`operator mutate` changes one small piece of a unit at a time, and runs the tests beside the unit on each change.
Each change is a mutant.
A mutant that passes the tests is a survivor. Check whether the change violates a requirement before adding an assertion.

When a project turns mutation testing on, the code-review Workflow runs it on the lines a change adds, and lists each survivor in the review's Mutation Testing Row.
To check that a new test kills a survivor, run `operator mutate` on the unit, or on its test file, which stands for its unit.
`operator mutate --help` lists the flags, and names the doc that lists the exit codes.

The default focused selection checks decisions such as equality at a limit. When a payment status, error tag or promised sort order is part of the contract, use `operator.mutate.selection: "broad"` in the project's configuration or introduce the specific break by hand. A clean focused run says nothing about changes it never tried.

## Kill behavior-changing survivors with a distinguishing input

Each survivor is one line:

```text
src/lib/age.ts:2: survived: ConditionalExpression: `age >= 18` to `true`
```

The line names the file and line, the kind of change, the original code and its replacement.
Find an input for which the replacement gives a different result from the original, as the caller sees it.
Write a test with that input, in the test beside the unit, because only the tests beside the unit run.
Then run the Command again on the same file, and watch the survivor go.

Incorrect.
The test calls `isAdult` only with an adult age, so `true` in place of `age >= 18` passes.

```ts
test('isAdult', () => {
  expect(isAdult(30)).toBe(true)
})
```

Correct.
Each side of the boundary has an assertion, so `true`, `false`, `age > 18` and `age < 18` each fail a test.

```ts
test('isAdult', () => {
  expect(isAdult(18)).toBe(true)
  expect(isAdult(17)).toBe(false)
})
```

## Write a test beside an untested unit first

A unit with no test beside it shows as `untested`, and none of its mutants can be killed.
Write `<unit>.test.ts` beside it, then run the Command again.
A file with no logic of its own needs no test: add it to `ignore` in `operator.mutate`.

If a test already looks like it should catch the replacement, check for a [vacuous assertion](writing-tests.md#drive-a-negative-assertion-to-the-decision-it-checks).

## Tell an equivalent mutant from a real gap

An equivalent mutant changes the code but not the behavior, so no test can kill it.
In `max`, the change from `a > b ? a : b` to `a >= b ? a : b` is one: when `a` equals `b`, both return the same value.

To tell one from a real gap, look for one input for which the original and the replacement give different results to the caller.
If the difference violates a requirement, write the test. For incidental wording or styling, explain why the difference is allowed. If no input can distinguish the results, explain why the mutant is equivalent.

## Explain an equivalent mutant without weakening the tests or the threshold

Report the reasoning alongside the survivor for review. A missing beside test, an all-skipped suite and a failed run give no evidence of equivalence. Resolve those separately before interpreting the score. Leave suppression decisions to the project owner.

Keep tests focused on behavior and leave the project's `operator.mutate.break` threshold in place.
