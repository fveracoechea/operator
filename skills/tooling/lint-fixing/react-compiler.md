# Resolving React Compiler bailouts

For a React Compiler bailout such as `react/todo` or `react/unsupported-syntax`, start at the unsupported construct named by the diagnostic. The compiler skips the affected component or hook.

## Rewrite the construct, and keep memoization out of it

Manual memoization leaves the same unsupported construct in place. Match the highlighted syntax to the cases below, preserve its behavior and rerun the same lint rule to confirm the bailout is gone.

## Spell a logical assignment as a plain assignment

When the diagnostic highlights a logical assignment to a local, `x ??= y`, `x ||= y` and `x &&= y` can become `x = x ?? y`, `x = x || y` and `x = x && y`.

```ts
let limit = options.limit
limit ??= DEFAULT_LIMIT

// After: `limit = limit ?? DEFAULT_LIMIT`, folded into the declaration.
const limit = options.limit ?? DEFAULT_LIMIT
```

Assign to a local, never to a prop.
`options.limit = options.limit ?? DEFAULT_LIMIT` changes a value the parent owns, and oxlint reports `react/immutability`.
An `if (x === undefined) x = y` guard trades the bailout for a `prefer-nullish-coalescing` warning, so use the assignment.

## Compute a captured mutation up front, and read it by index

A `++` or `--` on a variable that a callback in the render captures, such as a counter inside a `.map`, is a mutation the compiler cannot follow.
Compute the values before the render, then read each one by index.

```tsx
// Before: `shown++` changes a captured variable inside the callback.
let shown = 0
return (
  <ul>
    {groups.map(group => {
      if (group.visible) shown++
      return <Group key={group.id} position={shown} {...group} />
    })}
  </ul>
)

// After: the loop is not a lambda, so the compiler follows it.
const positions: number[] = []
let shown = 0
for (const group of groups) {
  if (group.visible) shown++
  positions.push(shown)
}
return (
  <ul>
    {groups.map((group, index) => (
      <Group key={group.id} position={positions[index]} {...group} />
    ))}
  </ul>
)
```

A `+=` in the callback is not this bailout: oxlint reports it as `react/immutability`, and the same loop repairs it.

## Move a `finally` block after the `try/catch`

The compiler does not lower `try/finally`.
Put the cleanup in a block after the `try/catch`, once you have checked that no branch inside it returns early or throws, because either one now skips the cleanup.

```ts
// Before.
try {
  await save(draft)
} catch (error) {
  report(error)
} finally {
  setSaving(false)
}

// After: no branch above returns early or throws, so the cleanup runs.
try {
  await save(draft)
} catch (error) {
  report(error)
}
setSaving(false)
```
