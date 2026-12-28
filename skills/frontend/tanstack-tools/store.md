# Share a machine snapshot with TanStack Store

Use TanStack Store when React consumers share a machine and need to subscribe to different slices of its snapshot. Create one store per owning interaction. In a React provider, a lazy `useState` initializer can create it once per mount; keep the initializer free of I/O. See `react-composition`, topic `state-machine.md`, for local `useReducer` and for exposing named actions to compound parts.

The store holds the machine snapshot. Keep Query data and mutation status in Query. See the state-machine section of `deep-modules`, topic `effect.md`, for choosing tagged unions and writing the pure transition.

## Keep the snapshot and transition together

After the first successful HDMI discovery, a refresh leaves the last inputs visible but stale. Only a successful completion of the active request makes inputs fresh again. Both unions in this example are internal.

```ts
import {Data, Match} from 'effect'

type Inputs = readonly string[]
type DiscoveryState = Data.TaggedEnum<{
  Ready: {inputs: Inputs}
  Refreshing: {inputs: Inputs; requestId: number}
  Failed: {inputs: Inputs; reason: string}
}>
const DiscoveryState = Data.taggedEnum<DiscoveryState>()

type DiscoveryEvent = Data.TaggedEnum<{
  RefreshStarted: {requestId: number}
  RefreshSucceeded: {requestId: number; inputs: Inputs}
  RefreshFailed: {requestId: number; reason: string}
}>
const DiscoveryEvent = Data.taggedEnum<DiscoveryEvent>()

function transition(
  state: DiscoveryState,
  event: DiscoveryEvent
): DiscoveryState {
  function startRefresh({
    requestId,
  }: Extract<DiscoveryEvent, {_tag: 'RefreshStarted'}>) {
    return DiscoveryState.Refreshing({inputs: state.inputs, requestId})
  }

  return Match.valueTags(state, {
    Ready: () =>
      Match.valueTags(event, {
        RefreshStarted: startRefresh,
        RefreshSucceeded: () => state,
        RefreshFailed: () => state,
      }),
    Refreshing: current =>
      Match.valueTags(event, {
        RefreshStarted: startRefresh,
        RefreshSucceeded: result =>
          result.requestId === current.requestId
            ? DiscoveryState.Ready({inputs: result.inputs})
            : current,
        RefreshFailed: result =>
          result.requestId === current.requestId
            ? DiscoveryState.Failed({
                inputs: current.inputs,
                reason: result.reason,
              })
            : current,
      }),
    Failed: () =>
      Match.valueTags(event, {
        RefreshStarted: startRefresh,
        RefreshSucceeded: () => state,
        RefreshFailed: () => state,
      }),
  })
}
```

## Subscribe to the value each part renders

This adapter uses `@tanstack/react-store` 0.11.4. Check the installed version for `createStore` and `useSelector` when applying it elsewhere.

```ts
import type {Readable} from '@tanstack/react-store'

import {createStore, useSelector} from '@tanstack/react-store'

function createDiscovery(inputs: Inputs) {
  const store = createStore<DiscoveryState>(DiscoveryState.Ready({inputs}))

  function send(event: DiscoveryEvent) {
    store.setState(state => transition(state, event))
  }

  return {store, send}
}

function useInputsAreFresh(store: Readable<DiscoveryState>) {
  return useSelector(store, state => state._tag === 'Ready')
}
```

The runner allocates a distinct request ID per refresh, runs discovery and aborts superseded work or work left running at teardown. It drops callbacks after abort. Use `useSelector` to render the cached input list and the freshness flag where each is needed. A named selection action reads `store.get()` again at click time and only uses an input present in the current `Ready` snapshot.
