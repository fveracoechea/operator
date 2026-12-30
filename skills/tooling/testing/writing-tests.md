# Check an assertion

## Use coverage to find gaps and mutations to check detection

Code coverage measures which lines or branches ran. Use 85 to 90 percent as a reference for many projects, never a universal gate. Check critical rules and boundaries even at 100 percent. A test can execute a fee calculation and check only that it returns a number.

Mutation score measures the share of valid mutants detected in that run. The coverage range is not a mutation target. Inspect which changes the assertions missed and whether they affect required behavior.

## Test this repo's logic, not its dependencies

Skip tests that merely repeat a library default, schema declaration or re-export. Check the application behavior that depends on it, such as the response to a malformed request.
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

Name the behavior the finished test would catch and confirm the test starts green. If the project uses Mutation Testing, select a unit during edits (`operator mutate src/lib/age.ts`) or changed source lines for a pull request (`operator mutate --since main --changed-only`, substituting the base ref). To include units with test-only edits, omit `--changed-only` or select the unit or its beside test explicitly. Only beside tests run. See [mutation-testing.md](mutation-testing.md) for survivors.

When the mutator cannot express the break or the project skips Mutation Testing, temporarily introduce the defect. For example, in Operator pass `./src/modules/mutation-testing/workers.test.ts -t 'never starts more workers'` to the project's test script. Bypass the availability cap in `Workers.count` and rerun. The assertion should report eight requested workers instead of the two available. Restore just the deliberate break and rerun for green.

A `tdd` red observes missing behavior before implementation. The deliberate break checks that a finished test notices a specific regression. If the test stays green under the break, strengthen it or remove it.

## Drive a negative assertion to the decision it checks

A test that types an invalid email and asserts that `login` was never called will pass if it never submits the form. Submit the form, observe the validation message and check that `login` wasn't called. Bypassing validation should now make the test fail.

## Assert that results exist before checking each one

A loop asserting that each returned invoice is overdue passes on an empty result. Start with input known to yield two overdue invoices and assert the two expected IDs or the count before checking individual rows.

## Delete assertions already implied by an earlier assertion

After asserting `owner.name` equals `'Grace Hopper'`, checking that the same unchanged value isn't `'Unknown owner'` adds no evidence.
