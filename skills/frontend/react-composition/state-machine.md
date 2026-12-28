# Parts that share state with phases

When the parts of a compound share state with phases, such as closed and open, or running and failed, that state is a state machine.
This topic adds what a machine changes in a compound, so read [compound-components.md](compound-components.md) first.

For tagged states and events, boundary validation and pure transitions, read the state-machine section of `deep-modules`, topic `effect.md`.
Follow the project's `CODE_STYLE.md` for runner conventions.

Use `useReducer` for state local to a component or provider.
When React consumers need to subscribe to slices of a shared snapshot, use the project's store library.
If the provider owns the store, initialize it lazily and without I/O so it keeps one instance for the lifetime of the mount.

## Run a state machine in the provider

The provider owns the machine. In this local reducer example, a find field in the page bar and a viewer share search state through context:

- `state` is the machine's state union, plus the values that the provider reads from Query.
- `actions` are named operations that send events.
- `meta` holds refs, and never machine state.

With a store, put the read-only store handle under the context's `state` field.
A private hook subscribes to the slice of the snapshot that a part renders.
The parts still call named actions.

The search module's `machine.ts` defines the transition and the `Data.taggedEnum()` constructors used by the provider.

```tsx
import {SearchEvent, SearchState, searchTransition} from './machine'

function DocumentSearchProvider({
  file,
  children,
}: {
  file: DocumentFile
  children: ReactNode
}) {
  const [search, send] = useReducer(searchTransition, null, () =>
    SearchState.Closed()
  )
  const {data: textLayer} = useSuspenseQuery(textLayerOptions(file.id))
  const fieldRef = useRef<HTMLInputElement>(null)

  return (
    <DocumentSearchContext
      value={{
        state: {...search, searchable: textLayer.hasText},
        actions: {
          open: () => send(SearchEvent.Opened()),
          close: () => send(SearchEvent.Closed()),
          changeQuery: query => send(SearchEvent.QueryChanged({query})),
          step: direction => send(SearchEvent.Stepped({direction})),
          reportCount: count => send(SearchEvent.Counted({count})),
        },
        meta: {fieldRef},
      }}
    >
      {children}
    </DocumentSearchContext>
  )
}
```

## Give no part `send`

The parts call the named operations in `actions`.
A second provider can then fill the same context from another source, and no part changes.

```tsx
// A story fills the context with a fixed state, and SearchField renders it as it is.
<DocumentSearchContext
  value={{state: openWithMatches, actions: noActions, meta}}
>
  <SearchField />
</DocumentSearchContext>
```

## Let the transition refuse an event, not the part

The transition decides what each event does in each state.
A part calls an action with no check that the current state accepts it.
A part reads the tag only to choose what it renders, or which action it calls.

## Give each value one home

Keep machine-owned values in the snapshot.
Query data and a mutation's pending and error state stay in Query.
The provider passes them in `state` beside the machine state, as `searchable` above, and the machine holds no copy.
[compound-components.md](compound-components.md) shows a mutation's pending state in `state`.

## Narrow on `_tag`, then read only that state's fields

Only the `Open` branch reads `query`, `current` and `count`, because `Closed` has no such fields.

```tsx
function SearchField() {
  const {state, actions, meta} = useDocumentSearch()
  switch (state._tag) {
    case 'Closed':
      return null
    case 'Open':
      return (
        <>
          <Input
            ref={meta.fieldRef}
            disabled={!state.searchable}
            value={state.query}
            onChange={event => actions.changeQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter')
                actions.step(event.shiftKey ? 'previous' : 'next')
            }}
          />
          <Text size="xs" numeric>
            {state.count > 0
              ? `${state.current + 1} of ${state.count}`
              : 'No results'}
          </Text>
        </>
      )
  }
}

/** The viewer's search: none while the field is closed. */
function useViewerSearch() {
  const {state, actions} = useDocumentSearch()
  switch (state._tag) {
    case 'Closed':
      return undefined
    case 'Open':
      return {
        query: state.query,
        current: state.current,
        onCount: actions.reportCount,
      }
  }
}
```

## Let the parent only place the provider

```tsx
const DocumentSearch = {
  Provider: DocumentSearchProvider,
  Field: SearchField,
  useViewer: useViewerSearch,
}

function DocumentPage({file}: {file: DocumentFile}) {
  return (
    <DocumentSearch.Provider file={file}>
      <PageBar>
        <DocumentSearch.Field />
      </PageBar>
      <DocumentViewer file={file} />
    </DocumentSearch.Provider>
  )
}

function DocumentViewer({file}: {file: DocumentFile}) {
  return <Viewer file={file} search={DocumentSearch.useViewer()} />
}
```

A parent that runs the reducer re-renders the page on each state change.
Move the reducer into the provider and keep `send` behind its actions.

```tsx
// Incorrect. The page runs the machine and passes send down.
const [search, send] = useReducer(searchTransition, null, () =>
  SearchState.Closed()
)
return (
  <DocumentSearchProvider state={search} send={send}>
    {/* ... */}
  </DocumentSearchProvider>
)
```

## Run no second machine in a part for the same state

A part that runs the machine for state that another part reads is also a misplaced machine.
The other parts cannot see that state, and a second copy of it drifts from the first.
Move the machine into the provider.

```tsx
// Incorrect. The field runs the machine, so useViewerSearch cannot read the query.
function SearchField() {
  const [state, send] = useReducer(searchTransition, null, () =>
    SearchState.Closed()
  )
  // ...
}
```
