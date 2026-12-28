# Client state and loading

# State

## Keep the query cache and the URL as the only copies of their state

The query cache is the state, and the URL keeps what the URL owns. A store or context holding a copy beside either is a second source of truth, and the two copies go out of sync.
Evidence: the diff copies query data or a search param into `useState`, a store or a context, and reads the copy.
Not a finding: a form draft that the user edits before it is saved.
Strength: principle

## Derive values in a context, and hold no copy

A context derives values and exposes actions and link options. A persistent copy, or an effect that synchronises one source to the other, is that second source again.
Evidence: the diff adds state to a context that mirrors the cache or the URL, or an effect that writes one source from the other.
Not a finding: a context that computes a value from the cache and the URL on each render.
Strength: opinion

## Keep transient interaction state local to the interaction

Transient interaction state, such as a drag preview, stays local to the interaction that owns it.
For the shared machine pattern, see `react-composition`, topic `state-machine.md`.
Evidence: the diff puts a drag, hover or open-menu state into a global store, a shared context or the URL.
Not a finding: an open dialog or panel that the user can link to, which the URL owns; or a provider or store scoped to the compound interaction that owns the state.
Strength: opinion

## Put identity in the query key, and fire each invalidation from one place

Identity lives in the query key. An imperative invalidation is a side effect that must fire from one place and never be missed.
Evidence: the diff reads a query whose key leaves out an input of its query function, or calls the same invalidation from two or more places.
Not a finding: an invalidation rule on a read that names the writer's mutation key, which the one cache handler applies.
Strength: opinion

## Let the read that goes stale own its invalidation rule

The read that goes stale owns its invalidation rule and names the writer's mutation key, and one cache handler applies every rule. Imports point from reader to writer, so the writer never learns who reads it.
Evidence: the diff invalidates a read from the writer's mutation, makes a writer import its readers, or adds a second handler that applies invalidation rules.
Not a finding: a rule on the stale read that names the writer's mutation key.
Strength: opinion

## Keep query options, selectors and form options in the feature that owns them

A feature owns its query options, mutation options, selectors and form options. Every read, selector and cache rule belongs to a feature, never to a capability or a page. A central aggregator makes every feature import one hub, and the hub grows cycles.
Evidence: the diff puts query options, mutation options, a selector or form options in a capability, a page or a central file that collects them for many features.
Not a finding: a caller outside the feature that reads them through the feature's interface.
Strength: opinion

## Refetch a rare event on window focus, not by polling

Polling is the wrong trigger for a once-a-day event. Window focus plus a slow visible-tab interval catches it.
Evidence: the diff adds a `refetchInterval` of minutes or less for data that changes once a day or less.
Not a finding: live data that changes within seconds, such as a job's progress.
Strength: opinion

## Give `select` a named, tested selector from the feature's `selectors`

For named selectors and their placement, use [sub-modules.md](../deep-modules/sub-modules.md). For Query's `select`, use [query-select.md](../tanstack-tools/query-select.md).
Evidence: the diff adds a selector whose name or place does not follow `sub-modules.md`, or a `select` that does not follow `query-select.md`.
Not a finding: a selector in its feature's `selectors.ts` or `selectors/main.ts`, typed against the wire schema, with a beside test.
Strength: opinion

## Keep fetching out of components, and surface errors on the query

Components do not know how data is fetched. Errors surface on the query error path, never during render.
Evidence: the diff calls `fetch` or an HTTP client inside a component, or throws or renders an error from data during render.
Not a finding: an error boundary that renders the query's error.
Strength: opinion

# Loading

## Show a spinner only on the control the user touched

A spinner belongs to a control the operator touched. It never stands for a page or a section.
Evidence: the diff renders a spinner in place of a page, a section or a list while its data loads.
Not a finding: a spinner inside a button while its mutation runs.
Strength: opinion

## Load a surface behind a skeleton of its layout

A surface loads behind a skeleton that mirrors its populated layout, so nothing jumps when data lands.
Evidence: the diff adds a loading state that is blank, or a skeleton whose shape differs from the loaded layout.
Not a finding: a surface that renders from data the route loader already holds.
Strength: opinion

## Show a change to visible data as a transition

A change to visible data is a transition. The old content stays dimmed and marked stale, never emptied into a second first load.
Evidence: the diff shows the skeleton or an empty state again when a filter, page or sort changes on data that is already on screen.
Not a finding: the first load of a surface.
Strength: opinion

## Read with a suspending query (Enforced by: `operator/suspending-query`)

The suspending read is the default. A non-suspending read states its reason at the call site.

## Honour reduced motion, and let no timer imitate a state

Honour reduced motion. No timer imitates a state. Every moment on screen is a frame or the operator's action.
Evidence: the diff adds a `setTimeout` or an animation delay that shows a loading or success state, or an animation with no reduced motion check.
Not a finding: a debounce on user input.
Strength: opinion
