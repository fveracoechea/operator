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

## Make every test able to fail

Before you keep a test, break the code that it covers on purpose.
Flip a condition, return early, or delete the line that the test is about.
Run that test file alone, and watch the test go red.
Then undo the break.

Rewrite or delete a test that stays green under the break.
Some test shapes pass and cannot fail. [mutation-testing.md](mutation-testing.md#look-for-a-test-that-passes-and-cannot-fail) lists them, so look for them while you write a test.
When you review a test, do the same break.
A test written first went red before the code existed, but that red does not show that it catches a break in the finished code.

When a review reports a mutation testing survivor, read [mutation-testing.md](mutation-testing.md).
