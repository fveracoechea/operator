# Transform query data with a named selector

`select` projects the cached data into the value a component reads.
Give it a named selector: an inline function is a new function on each render, and a projection with no name is one nobody can reuse or test.

## Write the selector in the feature's `selectors`

- Write a `function` declaration named for what it returns, such as `overdue`, in the `selectors` of the feature that owns the data.
- Take the domain value as its parameter, and type it against the wire shape the query function returns. Let inference give the return type.
- Return a new value, and leave the argument as it is: the cache owns it.
- Put its test beside it, fed a wire-shaped fixture.

```ts
// modules/invoices/selectors.ts
export function overdue(list: InvoiceList) {
  return list.items.filter(invoice => invoice.status === 'overdue')
}
```

The feature exposes it as `Invoices.selectors.overdue`.
The group's file, its folder and its namespace import are in the `deep-modules` skill, topic `sub-modules.md`.

## Pass it by reference from the query options

```ts
// modules/invoices/query-options.ts
import {queryOptions as tanstackQueryOptions} from '@tanstack/react-query'

import * as selectors from './selectors'

export const queryOptions = {
  overdue() {
    return tanstackQueryOptions({
      queryKey: ['invoices'],
      queryFn: $invoices,
      select: selectors.overdue,
    })
  },
}
```

The reference is stable, so Query runs the selector again only when the data changes.
The component reads `useSuspenseQuery(Invoices.queryOptions.overdue())`, and the selector stays inside the feature.

## Pass a render value through the call or a higher-order selector

A value that render holds, such as a search param, reaches the selector through a higher-order selector: one that takes the value and returns a function over the data.

```ts
// modules/invoices/selectors.ts
export function withStatus(status: InvoiceStatus) {
  return function hasStatus(list: InvoiceList) {
    return list.items.filter(invoice => invoice.status === status)
  }
}
```

Call it in render, `const shown = Invoices.selectors.withStatus(status)(data)`, or pass it to the query, `select: Invoices.selectors.withStatus(status)`.
Pick whichever reads better at the call site. The React Compiler memoises both.
A direct selector passes by reference, `select: Invoices.selectors.overdue`, never through a call with no argument that returns it.
