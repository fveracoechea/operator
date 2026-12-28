# `typescript/no-unsafe-type-assertion`

These three make the lint pass without fixing anything, so do not use them:

- `x!`. A different rule, `typescript/no-non-null-assertion`, fires on it.
- A type argument that says what a call returns, like `querySelector<HTMLInputElement>()`.
- A type predicate that does not check what it claims. The rule skips the signature, so a `value is T` that returns `true` is never caught.

## Data from outside the program

Parse it with a Zod schema.
If the old code fell back to `'{}'`, give each field a `.default(...)` so the fallback still parses.
Validate search params and form values where the route or form accepts them. Follow the project's schema examples.

## A `string` checked against keys or a list

`key in record` does not narrow a `string` key. A predicate does.

```ts
export const isKeyOf = <Key extends string>(
  record: Partial<Record<Key, unknown>>,
  key: PropertyKey
): key is Key => Object.hasOwn(record, key)
```

`Partial` lets it take an interface with optional fields.
For a list, put `(VALUES as readonly string[]).includes(value)` inside a `value is Value` predicate. That `as` widens, so it passes.
Both need a closed type. `VALUES` must be `as const`, and on a `Record<string, T>` the predicate narrows nothing.

## An object literal cast to its type

Change `as Config` to `satisfies Config` on the literal itself.
It fails on a variable declared earlier, because that variable already widened.
`satisfies` reports the missing field, and you add it.
A literal that is meant to be partial, like a test fixture, needs a factory with defaults that takes `Partial<Config>`. `as unknown as Config` still fires.

## CSS custom properties

```ts
import 'react'

declare module 'react' {
  interface CSSProperties {
    [customProperty: `--${string}`]: string | number | undefined
  }
}
```

The `import` makes the file a module.
Without it, `declare module` creates a new module instead of adding to React's, and gives no error.
A `type` alias fails the same silent way.

## `event.target` in a React handler

`event.currentTarget` is typed as the element the handler is on, so `new FormData(event.currentTarget)` and `event.currentTarget.value` need no cast.
`ChangeEvent` types `target` the same way, so the cast there was never needed.
React sets `currentTarget` to `null` once the handler returns. Read it before the first `await`.
When one handler on a list needs the clicked descendant, narrow with `event.target instanceof HTMLButtonElement`.

## Bun test mocks

`mock<typeof fetch>()` types the mock when you create it.
`spyOn(globalThis, 'fetch')` returns that typed mock when you replace a method, so the call site needs no cast.
Bun has no `mocked()` helper. Hold the value that `mock()` or `spyOn()` returned, instead of casting the replaced function back to its type.

## Keys and entries of a closed record

Only the caller knows a record is closed, so one helper per claim states it in its signature and keeps the cast behind a comment that says why it holds.

```ts
export const keysOf = <Key extends string, Value>(
  record: Partial<Record<Key, Value>>
): Key[] =>
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- closed record: the caller's type lists every key
  Object.keys(record) as Key[]

export const entriesOf = <Key extends string, Value>(
  record: Partial<Record<Key, Value>>
): [Key, Value][] =>
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- closed record: the caller's type lists every key
  Object.entries(record) as [Key, Value][]

export const fromEntries = <Key extends string, Value>(
  entries: Iterable<readonly [Key, Value]>
): Record<Key, Value> =>
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- every entry is a typed pair, so every key is a Key
  Object.fromEntries(entries) as Record<Key, Value>
```

`fromEntries(entriesOf(record).map(([key, value]) => [key, f(value)]))` keeps `Key` only when the `map` is written inside the call.
Stored in a variable first, it widens to `(Key | Value)[][]`.
Write it inline, or return `[key, f(value)] as const`.

`value as T` inside a generic, where only the caller knows `T`, is already such a helper. A registry lookup is the common case.
Keep the cast behind `-- caller-typed lookup: only the caller knows what it registered under key`.
