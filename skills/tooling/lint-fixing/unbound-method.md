# `typescript/unbound-method`

Start at the reported reference, such as `useSectionScope(Selector.home.lanes)`: the receiver is lost when the caller passes the method as a value. Check the definition for a `this` dependency before choosing the fix. `this: void` only declares that the method does not need a receiver; it does not bind one.

## Write a member passed as a value as an arrow function property

If the member is yours and doesn't use the receiver, keep the call site and replace `lanes(input) { … }` with an arrow property:

```ts
export const home = {
  lanes: (input: HomeFilters) => {
    const {category} = input
    return {category}
  },
}
```

A member only called as `object.method()` already receives its receiver and needs no change.

## Wrap a method that needs its receiver at the call site

A report on a method of a built-in or library class is a real bug.
`items.map(cache.get)` on a `Map` throws a `TypeError` when it runs, and TypeScript does not catch it.
You cannot change the class, so wrap the call where it is passed.

```ts
items.map(key => cache.get(key))
```

Rerun type-aware lint and exercise the callback through the caller.
