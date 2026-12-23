# `typescript/unbound-method`

The rule reports every method that code passes as a value, even one that never reads `this`.
It checks the syntax, not the body.
Its help text offers `this: void` first.
That silences the rule, but it adds a parameter that is not an argument, and it keeps `this` in code that is not a class.

## Write a member passed as a value as an arrow function property

An arrow member has no `this`, so it passes as a value with no binding, and its signature shows only its real parameters.
Fix the member once, not each call site with a wrapper or a `.bind`.

For example, `home` selectors pass `lanes` as a value, in `useSectionScope(Selector.home.lanes)`.

Before.

```ts
export const home = {
  lanes(this: void, input: HomeFilters) {
    const {category} = input
    return {category}
  },
}
```

After.

```ts
export const home = {
  lanes: (input: HomeFilters) => {
    const {category} = input
    return {category}
  },
}
```

## Keep the method syntax on a member that code only calls

A member that code calls, and never passes as a value, gets no report.
Drop its `this: void`, and keep it as a method.

`laneInsights` is only called, in `Selector.home.laneInsights({...scope, lane})` and inside `everyLaneInsights`.

Before.

```ts
export const home = {
  /** Category only: the lane figures take no type filter, so neither does this. */
  laneInsights(
    this: void,
    input: {category: HomeFilters['category']; lane: MonetaryLane}
  ) {
    const {category, lane} = input
    return {category, lane: [lane]}
  },
}
```

After.

```ts
export const home = {
  /** Category only: the lane figures take no type filter, so neither does this. */
  laneInsights(input: {category: HomeFilters['category']; lane: MonetaryLane}) {
    const {category, lane} = input
    return {category, lane: [lane]}
  },
}
```

## Wrap a built-in method at the call site

A report on a method of a built-in or library class is a real bug.
`items.map(cache.get)` on a `Map` throws a `TypeError` when it runs, and TypeScript does not catch it.
You cannot change the class, so wrap the call where it is passed.

```ts
items.map(key => cache.get(key))
```

## Keep the rule on, and keep `this` inside a class

The rule is the only check for an unbound built-in method.
Code outside a class has no `this` to bind, so an arrow property or a wrapper at the call site fixes each report there.
