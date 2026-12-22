# Resolving React Compiler bailouts

The React Compiler abandons a whole component when it meets a construct it cannot lower, so that component gets no memoization at all.
oxlint reports each bailout as `react/todo` or `react/unsupported-syntax`.
Each construct below has a form the compiler does lower, and that form is the repair.

## Rewrite the construct, and keep memoization out of it

`useMemo`, `useCallback` or `React.memo` around the component leaves the construct in place, so the compiler still abandons the component.
Rewrite the construct itself with the sections below, then lint again: the bailout is gone when the warning is.

## Spell a logical assignment as a plain assignment

`x ??= y`, `x ||= y` and `x &&= y` become `x = x ?? y`, `x = x || y` and `x = x && y`.

```ts
// Before: the compiler bails out on `??=`.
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
