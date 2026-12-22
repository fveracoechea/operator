# Client state and loading

Judge where each piece of state lives before you judge how it is read.
The `tanstack-tools` skill holds the query, router and search param mechanics that these opinions assume.

## Keep the query cache and the URL as the only copies of their state

The query cache is the state for server data, and the URL keeps what the URL owns, such as filters, tabs and the selected item.
A store or a context that holds a copy beside either one is a second source of truth, and the two copies go out of sync.
Evidence: the diff copies query data or a search param into `useState`, a store or a context, and reads the copy.
Not a finding: a form draft that the user edits before it is saved.
Strength: principle

## Derive values in a context, and hold no copy

A context derives values and exposes actions and link options from the sources it reads.
A persistent copy in the context, or an effect that syncs one source to the other, is the second source of truth again.
Evidence: the diff adds state to a context that mirrors the cache or the URL, or an effect that writes one source from the other.
Not a finding: a context that computes a value from the cache and the URL on each render.
Strength: opinion

## Keep transient interaction state local to the interaction

Transient interaction state, such as a drag preview or a hover target, stays in the component that owns the interaction.
Lifted into a store or the URL, it makes every reader render on each pointer move and outlives the interaction.
Evidence: the diff puts a drag, hover or open-menu state into a global store, a shared context or the URL.
Not a finding: an open dialog or panel that the user can link to, which the URL owns.
Strength: opinion

## Put identity in the query key, and fire each invalidation from one place

The query key holds every input that changes the result, so the cache keeps one entry for each identity.
An imperative invalidation is a side effect that must fire from one place and never be missed.
Evidence: the diff reads a query whose key leaves out an input of its query function, or calls the same invalidation from two or more places.
Not a finding: an invalidation in a mutation's own success handler, or a read's `meta.staleOn` that names another feature's write.
Strength: opinion

## Refetch a rare event on window focus, not by polling

Polling is the wrong trigger for an event that happens once a day.
Window focus, plus a slow interval while the tab is visible, catches the event with a fraction of the requests.
Evidence: the diff adds a `refetchInterval` of minutes or less for data that changes once a day or less.
Not a finding: live data that changes within seconds, such as a job's progress.
Strength: opinion

## Give `select` a named, tested selector from the feature's `selectors`

A data transform is a named, tested selector in the `selectors` group of the feature that owns the data, typed against wire shapes.
The group starts as `selectors.ts` and becomes `selectors/main.ts` on its second file, and callers outside the feature read it as `Feature.selectors.x`.
`operator/named-select` reports an inline `select`. It does not see a named selector with no test, one that lives in a component file, or one typed against a view model.
Evidence: the diff adds a selector with no beside test, defines it in a component file or outside its feature's `selectors`, or types its input as something other than the wire shape.
Not a finding: a selector in its feature's `selectors.ts` or `selectors/main.ts`, typed against the wire schema, with a beside test.
Strength: opinion

## Give each named function one parameter

Every function the code names takes at most one parameter, so a call that passes several values names each one, and a value added later breaks no caller.
The `deep-modules` skill, topic `interface-design.md`, holds the rule, what it exempts and the examples.
`operator/no-parameter-destructuring` reports a destructured parameter in a named signature. It does not count parameters, so the reviewer judges the count.
Evidence: the diff adds or changes a named function so that it takes two or more parameters.
Not a finding: a function that takes one bare value, a function written inline as a call argument, or a callback whose arity someone else fixes.
Strength: opinion

## Keep fetching out of components, and surface errors on the query

A component does not know how its data is fetched. It reads a query, and the query owns the request.
An error surfaces on the query error path, never as a throw or a branch during render.
Evidence: the diff calls `fetch` or an HTTP client inside a component, or throws or renders an error from data during render.
Not a finding: an error boundary that renders the query's error.
Strength: opinion

## Show a spinner only on the control the user touched

A spinner belongs to a control the user touched, such as a button that saves.
It never stands for a page or a section, because a spinner tells nothing about the layout that comes.
Evidence: the diff renders a spinner in place of a page, a section or a list while its data loads.
Not a finding: a spinner inside a button while its mutation runs.
Strength: opinion

## Load a surface behind a skeleton of its layout

A surface loads behind a skeleton that mirrors its populated layout, so nothing jumps when the data lands.
Evidence: the diff adds a loading state that is blank, or a skeleton whose shape differs from the loaded layout.
Not a finding: a surface that renders from data the route loader already holds.
Strength: opinion

## Show a change to visible data as a transition

When visible data changes, the old content stays, dimmed and marked stale, until the new content lands.
Emptying it into a second first load makes the page jump and loses the user's place.
Evidence: the diff shows the skeleton or an empty state again when a filter, page or sort changes on data that is already on screen.
Not a finding: the first load of a surface.
Strength: opinion

## Read with a suspending query (Enforced by: `operator/suspending-query`)

The lint message says how: a read that must not suspend keeps its hook with a disable that states the reason.

## Honour reduced motion, and let no timer imitate a state

Every moment on screen is a frame of real state or the user's action.
A timer that fakes progress or a delay shows a state that does not exist, and motion ignores users who asked for less.
Evidence: the diff adds a `setTimeout` or an animation delay that shows a loading or success state, or an animation with no reduced motion check.
Not a finding: a debounce on user input.
Strength: opinion
