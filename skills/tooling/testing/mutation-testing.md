# Mutation testing

`operator mutate` changes one small piece of a unit at a time, and runs the tests beside the unit on each change.
Each change is a mutant.
A mutant that passes the tests is a survivor. Check whether the change violates a requirement before adding an assertion.

When a project turns mutation testing on, the code-review Workflow checks changed source lines or the whole unit for a test-only edit. Read the Mutation Testing Row even when advisory findings allow approval.
To check that a new test kills a survivor, run `operator mutate` on the unit, or on its test file, which stands for its unit.
`operator mutate --help` lists the flags, and names the doc that lists the exit codes.

The default focused selection checks decisions such as equality at a limit. When a payment status, error tag or promised sort order is part of the contract, set `operator.mutate.selection` to `"broad"` in `package.json` for `operator mutate`, set `"mutation-selection": "broad"` in the base branch's `.github/agent-review.json` for code review, or introduce the specific break by hand. A clean focused run says nothing about changes it never tried.

## Check a survivor against the requirement

Each survivor is one line:

```text
src/lib/age.ts:2: survived: ConditionalExpression: `age >= 18` to `true`
```

The line names the file and line, the kind of change, the original code and its replacement.
Find an input for which the replacement gives a different result from the original, as the caller sees it.
Write a test with that input, in the test beside the unit, because only the tests beside the unit run.
Check nearby inputs governed by the same rule, then rerun `operator mutate src/lib/age.ts` and confirm the survivor is gone.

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
For `not tested`, run the printed command and check why every test skipped. Fix a failing baseline before assessing mutants. A timed-out or interrupted run gives partial evidence only; rerun the unfinished units.

If a test already looks like it should catch the replacement, check for a [vacuous assertion](writing-tests.md#drive-a-negative-assertion-to-the-decision-it-checks).

## Tell an equivalent mutant from a real gap

An equivalent mutant changes the code but not the behavior, so no test can kill it.
In `max`, the change from `a > b ? a : b` to `a >= b ? a : b` is one: when `a` equals `b`, both return the same value.

To tell one from a real gap, look for one input for which the original and the replacement give different results to the caller.
If the difference violates a requirement, assert the required behavior. If the contract allows either result, explain that distinction instead of pinning incidental details.

## Explain an equivalent mutant without weakening the tests or the threshold

Show why every valid input gives the same observable outcome and report the reasoning alongside the survivor. A missing beside test, an all-skipped suite and a failed run give no evidence of equivalence. If you cannot establish equivalence, leave the survivor open for review. Keep the finding visible and preserve the project's threshold and enforcement settings.
