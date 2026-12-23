# Writing a unit test

## Test this repo's logic, not its dependencies

Write no test for a file with no logic of its own.
Library configuration, a schema declaration and a re-export are such files, because a test of them tests the library.
Test where this repo's own behavior can break: composition, classification, branching and enforced invariants.

A table read back entry by entry tests the data, not the logic.

Incorrect.
The test copies the table, so it changes each time the table does, and it can never catch a bug in the code that reads it.

```ts
test('labels each status', () => {
  expect(STATUS_LABELS.open).toBe('Open')
  expect(STATUS_LABELS.closed).toBe('Closed')
})
```

Correct.
The test covers the branch that this repo wrote.

```ts
test('labels an unknown status as Unknown', () => {
  expect(statusLabel('archived')).toBe('Unknown')
})
```

## Prove the finished test catches a deliberate break

Name the behavior the finished test would catch and confirm the test starts green. Use `operator mutate` when it produces that break; see [mutation-testing.md](mutation-testing.md). Otherwise temporarily change the production code to introduce the specific break (for example, bypass a validation branch). Run the focused test and check that the intended assertion fails, then restore the production code and rerun for green.

A `tdd` red observes missing behavior before implementation. The deliberate break checks that a finished test notices a specific regression. If the test stays green under the break, strengthen it or remove it.

## Drive a negative assertion to the decision it checks

A test that types an invalid email and asserts that `login` was never called will pass if it never submits the form. Submit the form, observe the validation message and check that `login` wasn't called. Bypassing validation should now make the test fail.

## Assert that results exist before checking each one

A loop asserting that each returned invoice is overdue passes on an empty result. Start with input known to yield two overdue invoices and assert the two expected IDs or the count before checking individual rows.

## Delete assertions already implied by an earlier assertion

After asserting `owner.name` equals `'Grace Hopper'`, checking that the same unchanged value isn't `'Unknown owner'` adds no evidence.
