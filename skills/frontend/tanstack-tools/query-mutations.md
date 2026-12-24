# Let a mutation own its cache work

A mutation invalidates or writes the queries it makes stale, and it already holds everything it needs.
**Every mutation callback receives a `MutationFunctionContext`**, `{client, meta, mutationKey}`.
`client` is the QueryClient the mutation was built against, the one `useQueryClient()` returns.

## Read the `QueryClient` off the mutation context

The context is the **last** argument of a lifecycle callback, and the **second** argument of the two that take variables:

| Callback     | Signature                                           |
| ------------ | --------------------------------------------------- |
| `mutationFn` | `(variables, context)`                              |
| `onMutate`   | `(variables, context)`                              |
| `onSuccess`  | `(data, variables, onMutateResult, context)`        |
| `onError`    | `(error, variables, onMutateResult, context)`       |
| `onSettled`  | `(data, error, variables, onMutateResult, context)` |

Destructure `{client}` off it, and prefix each positional argument you skip with `_`:

```ts
// modules/insights/query-options.ts
import {mutationOptions as tanstackMutationOptions} from '@tanstack/react-query'

export const mutationOptions = {
  put() {
    return tanstackMutationOptions({
      mutationKey: ['insights', 'settings', 'put'],
      mutationFn: async (input: PutSettingsInput) =>
        $putSettings({data: input}),
      onSuccess: (_data, input, _onMutate, {client}) => {
        void client.invalidateQueries({
          queryKey: queryOptions.settings(input.agentKey).queryKey,
        })
      },
    })
  },
}
```

Every `mutationOptions` entry carries a `mutationKey`, so another feature's read can name the write.
The call site is then the factory alone, with no `useQueryClient()`.
A component inside the feature imports the group through its relative path:

```tsx
import {mutationOptions} from '../query-options'

const save = useMutation(mutationOptions.put())
```

A route loader or another feature reads the same group off the interface object, as in `Insights.mutationOptions.put()` and `Insights.queryOptions.settings(agentKey)`.

## Give a mutation-options factory only the operation's inputs

Its parameters are what the operation varies on, an id or a scope.
The cache is not one of them, because the callbacks already hold `client`, and a `queryClient` parameter would cost every consumer a `useQueryClient()` call for nothing.

## Keep `useQueryClient()` in a component for direct cache work

The hook is for `setQueryData`, `getQueryData` and an `invalidateQueries` outside a mutation.
Delete it when a mutation was its only consumer.

## Take `context.queryClient` in a route loader

`beforeLoad` and `loader` get the client from the router, and a helper they call may take a `QueryClient` parameter, because there is no mutation context there.
That is the one place a `QueryClient` travels as an argument.

## Order the cache work in `onSuccess`

A read in flight lands after your write and overwrites it with stale data.
Cancel, write, then invalidate:

```ts
onSuccess: ({turn}, variables, _onMutate, {client}) => {
  const {queryKey} = queryOptions.messages(variables.threadId)
  void client.cancelQueries({queryKey})
  client.setQueryData(queryKey, previous => appendTurn(previous, turn.messages))
  void client.invalidateQueries({queryKey: queryOptions.threads().queryKey})
}
```

Do not await the `invalidateQueries`: the mutation would stay pending through the refetch and hold the optimistic rows on screen past the write.

## Let the stale read name another feature's write in `meta.staleOn`

Inside a feature, the mutation's `onSuccess` invalidates its own reads, as above.
Across features, the read that goes stale declares the write, so imports point from reader to writer and no module cycle forms:

```ts
import {Artifacts} from '@/modules/artifacts/main'

// modules/advanced-search/query-options.ts
import {queryOptions as tanstackQueryOptions} from '@tanstack/react-query'

export const queryOptions = {
  recent() {
    return tanstackQueryOptions({
      queryKey: ['advanced-search', 'recent'],
      queryFn: $recent,
      meta: {staleOn: [Artifacts.mutationOptions.remove().mutationKey]},
    })
  },
}
```

One `MutationCache` `onSuccess`, where the app builds its `QueryClient`, invalidates every cached query whose `staleOn` matches the mutation that succeeded:

```ts
import {matchMutation, MutationCache, QueryClient} from '@tanstack/react-query'

const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    onSuccess: (_data, _variables, _onMutate, mutation, {client}) => {
      void client.invalidateQueries({
        predicate: query =>
          query.meta?.staleOn?.some(mutationKey =>
            matchMutation({mutationKey}, mutation)
          ) ?? false,
      })
    },
  }),
})
```

It does not await the invalidation either, so the mutation settles at the write and not after another feature's refetch.
`Register` types `meta.staleOn` as a list of mutation keys:

```ts
declare module '@tanstack/react-query' {
  interface Register {
    queryMeta: {staleOn?: ReadonlyArray<MutationKey>}
  }
}
```

The reader names the write through the writer's member, never a key prefix, so the writer stays the one owner of its key shape.
The `deep-modules` skill, topic `sub-modules.md`, owns which feature holds the rule and where a key scope lives.

## Set `retry: false` on a mutation that is not idempotent

A retried POST that already persisted its row persists a second one.
Set `retry: false` on any mutation whose replay duplicates data.
A streamed turn is a mutation for the same reason: a query re-sends it on every remount, focus and invalidation.

## Assert the invalidation, not that the mutation resolves

A test that only awaits the mutation misses a `context.client` wired to the wrong cache.
Read, write, read on one client; with `staleTime: Infinity` the third request can only come from the invalidation:

```ts
const client = new QueryClient({
  defaultOptions: {queries: {retry: false, staleTime: Infinity}},
})
const read = Insights.queryOptions.settings(agentKey)
const put = client
  .getMutationCache()
  .build(client, Insights.mutationOptions.put())

await client.query(read)
await client.query(read) // cached, no request
await put.execute({agentKey, body: settings})
await client.query(read) // invalidated, requests again
```

Confirm that the test can fail: delete the `onSuccess` invalidation, and it must go red.
`getMutationCache().build(client, options)` supplies `context.client`, so a helper built on a real client needs no change.

Test a `meta.staleOn` rule the same way, on a client built with the app's `MutationCache`: read the reader's query, run the writer's mutation, and read again.
Delete the `staleOn` entry, and the test must go red.
