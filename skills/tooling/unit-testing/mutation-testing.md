# Mutation testing

`operator mutate` changes one small piece of a unit at a time, and runs the tests beside the unit on each change.
Each change is a mutant.
A mutant that no test catches is a survivor: a break in the unit that the tests let through.

When a project turns mutation testing on, the code-review Workflow runs it on the lines a change adds, and lists each survivor in the review's Mutation Testing Row.
To check that a new test kills a survivor, run `operator mutate` on the unit, or on its test file, which stands for its unit.
`operator mutate --help` lists the flags, and names the doc that lists the exit codes.

## Kill each survivor with an input that tells the mutant apart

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

## Look for a test that passes and cannot fail

A survivor on a line that a test runs often comes from one of the shapes below.
Each one passes and cannot fail.

### Drive a negative assertion to where the call would happen

A negative assertion passes on a path that never gets far enough to fail it.
Drive the path to the point where the call would happen, and assert the outcome there.

Incorrect.
The test never submits the form, so `login` is never called, whatever the form checks.

```tsx
render(<LoginForm onLogin={login} />)
await user.type(screen.getByLabelText('Email'), 'not-an-email')
expect(login).not.toHaveBeenCalled()
```

Correct.
The test submits, so a broken check calls `login` and the test goes red.

```tsx
render(<LoginForm onLogin={login} />)
await user.type(screen.getByLabelText('Email'), 'not-an-email')
await user.click(screen.getByRole('button', {name: 'Sign in'}))
await screen.findByText('Enter a valid email')
expect(login).not.toHaveBeenCalled()
```

### Assert that the results showed up before you check each one

A check over each result passes when the results are empty.
A broken unit often returns an empty list, so the check passes with nothing to check.

Incorrect.

```ts
const rows = overdue(invoices, today)
for (const row of rows) expect(row.dueAt < today).toBe(true)
```

Correct.
The length check goes red when the unit returns nothing.

```ts
const rows = overdue(invoices, today)
expect(rows).toHaveLength(2)
for (const row of rows) expect(row.dueAt < today).toBe(true)
```

### Delete a negation of a value that an earlier assertion pinned

When an assertion pins a value, a negation of the same value right after it adds nothing.
Nothing between the two can change the value, so the negation passes whenever the first assertion does.

Incorrect.

```ts
expect(owner.name).toBe('Grace Hopper')
expect(owner.name).not.toBe('Unknown owner')
```

Delete the second line.

## Tell an equivalent mutant from a real gap

An equivalent mutant changes the code but not the behavior, so no test can kill it.
In `max`, the change from `a > b ? a : b` to `a >= b ? a : b` is one: when `a` equals `b`, both return the same value.

To tell one from a real gap, look for one input for which the original and the replacement give different results to the caller.
If you find one, the survivor is a gap: write the test.
If no such input exists, the mutant is equivalent.

## Remove an equivalent mutant from the code, or name it, and keep the tests and `break` as they are

First look for a simpler form of the code that has no such mutant, such as `Math.max(a, b)` in place of the conditional.
If there is none, keep the code, and name the mutant and why it is equivalent in your report or your PR.

The tests stay on behavior: a test that asserts how the code is written, to kill an equivalent mutant, breaks on the next refactor.
`break` in `operator.mutate` stays where it is, because one equivalent mutant is a reason to explain, not a reason to lower the bar for each unit.
