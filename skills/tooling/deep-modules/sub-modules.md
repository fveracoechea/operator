# Split a module into sub-modules

A sub-module is a folder inside a feature or capability that owns a cohesive part of its behavior.
It provides an internal seam without making outside callers learn the module's parts.
A sub-module can be a deep module in its own right; nesting describes its current ownership, not lesser depth.

## Give every sub-module an entry file and its test

Use `main.ts` and `main.test.ts`.
A server-only entry uses `main.server.ts` with `main.server.test.ts`.
Other implementation files remain private and can have focused beside-tests.

```text
modules/movies/
  main.ts
  main.test.ts
  schemas.ts
  selectors.ts
  selectors.test.ts
  form-options.ts
  form-options.test.ts
  media/
    main.ts
    main.test.ts
  query-options/
    main.ts
    main.test.ts
    keys.ts
  ui/
    main.ts
    main.test.ts
```

The parent and sibling sub-modules import only these entry files.
Imports point downward; a sub-module never imports the parent's interface object.
It may parse the parent's schemas, fail with the parent's errors from `errors.ts`, or use a sibling through that sibling's entry file.
A child's entry belongs to its parent, so a caller outside the parent never imports it.
`operator/module-entry-imports` reports every other import, whether a static or dynamic import, a re-export, an `import()` type or a `require`.

## Start each options or selectors group as a file, and make it a folder on its second file

A feature's `selectors`, `queryOptions`, `mutationOptions` and `formOptions` groups start as `selectors.ts`, `query-options.ts` and `form-options.ts`.
A group becomes `selectors/main.ts`, `query-options/main.ts` or `form-options/main.ts` when it gains a second file, and every import changes to `./selectors/main` with the move.
Lint accepts exactly those two paths for each group, so a group in any other folder is reported.

## Export one object from every entry, except `selectors` and `ui`

A cohesive behavior such as `Media` exports one object.
`selectors` and `ui` export named functions and components, and the parent imports them whole with `import * as selectors` and `import * as UI`.
A project that enables `import/no-namespace` turns it off for those two paths with an override.
Neither choice permits imports from private implementation files.

## Let the parent expose selected capabilities and hide the rest

```ts
// movies/main.ts
import {formOptions} from './form-options'
import {Media} from './media/main'
import {mutationOptions, queryOptions} from './query-options/main'
import * as selectors from './selectors'
import * as UI from './ui/main'

export const MOVIE_TIMEOUT = 500

export const Movie = {
  async play(id: string) {
    const video = await Media.find(id)
    return Media.play(video)
  },
  selectors,
  queryOptions,
  mutationOptions,
  formOptions,
  UI,
}
```

Callers use `Movie.play(id)` without knowing `Media` exists.
The parent owns that orchestration rather than exposing `find` and `play` as steps for every caller.
Selected capabilities remain reachable as `Movie.selectors.isReleased`, `Movie.queryOptions.findOne({id})`, `Movie.mutationOptions.publish({id})`, `Movie.formOptions.create()` and `Movie.UI.Carousel`.
The property, the folder and the lint setting carry one name.
Outside callers never import `movies/media/main` or `movies/selectors` directly.

## Write a selector as a direct function, or over a parameter that is not the data

A selector is a named, tested function that transforms or scopes domain data.
Selectors are synchronous, perform no IO and leave their inputs unchanged.
A direct selector is a `function` declaration that takes the domain value as its parameter, so it fits `select`, `map` and `filter` alike.
A higher-order selector takes at least one parameter that is not the data and returns a function over the data.

```ts
// movies/selectors.ts
import type {MovieSummary, Person} from './schemas'

export function isReleased(movie: MovieSummary) {
  return movie.status === 'released'
}

export function budgetIsBiggerThan(minimum: number) {
  return function hasBudget(movie: MovieSummary) {
    return movie.budget > minimum
  }
}

export function toCast(predicate: (person: Person) => boolean) {
  return function selectCast(movie: MovieSummary) {
    return movie.cast.filter(predicate)
  }
}
```

Callers can use `movies.filter(Movie.selectors.isReleased)` or `movies.filter(Movie.selectors.budgetIsBiggerThan(5_000_000))`.
`movies.flatMap(Movie.selectors.toCast(person => person.age > 21))` returns the matching cast members.
A selector with no parameter that returns a function hides nothing, and `operator/synchronous-selectors` reports it.
It also reports an exported function in `selectors.ts` or a `selectors/` folder that is `async`, or that declares a `Promise` return type, or that returns such a function.
A selector belongs to the feature whose data it reads, and one over two features' data lives in the feature that already depends on the other.
Keep these rules independent of UI and storage.
For Query's `select` integration, use the `tanstack-tools` skill, topic `query-select.md`.

## Keep query and mutation options in one owning group

`query-options.ts` exports both `queryOptions` and `mutationOptions`.
Expose them separately on the parent's object while keeping their implementation in the same group.
That group owns the query keys, the cache policy, and which of the feature's reads each mutation invalidates.
Every `mutationOptions` entry carries a `mutationKey`.
Callers use `useQuery(Movie.queryOptions.findOne({id}))` and `useMutation(Movie.mutationOptions.publish({id}))`, and never assemble invalidation keys.
`operator/query-options-owner` reports a module entry whose interface object takes `queryOptions` or `mutationOptions` from anywhere but its own `query-options.ts` or `query-options/main.ts`, an inline object too.

For builder and callback details, use the `tanstack-tools` skill, topic `query-mutations.md`.

## Let the read that goes stale name another feature's write in `meta.staleOn`

Inside a feature, a mutation's own `onSuccess` invalidates its reads.
Across features, the read declares the writes that make it stale, so imports point from reader to writer and no module cycle forms:

```ts
// advanced-search/query-options.ts
import {Artifacts} from '@/modules/artifacts/main'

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

One `MutationCache` `onSuccess`, set up where the query client is built, invalidates every cached query whose `staleOn` matches the mutation that succeeded.
The reader names the write through the writer's member, never a key prefix, so the writer stays the one owner of its key shape.
A key scope that no feature owns, such as a tenant or a session, may live in `src/lib`, and a key that one feature's reads start with never does.

## Keep form options to defaults and validators, and pair the submit in the form

A feature owns its forms' options as a `formOptions` group.
Each entry is a function with at most one object parameter, such as `create()` or `edit({contact})`, and returns TanStack Form's `formOptions()` with `defaultValues`, `validators` and, when needed, the `onSubmitMeta` default.
The validators reference the feature's boundary Schema in its `schemas.ts`, the one its server function parses with, so the form and the server never drift.
`onSubmit` stays out: the form component in the feature's `ui/` pairs the options with the feature's mutation, so the write has one owner.

```tsx
const create = useMutation(Contact.mutationOptions.create())
const form = Form.useAppForm({
  ...Contact.formOptions.create(),
  onSubmit: ({value}) => create.mutateAsync(value),
})
```

`operator/form-options-owner` reports a `formOptions()` call, or an inline `defaultValues` in `useForm` or `useAppForm`, outside the group.
It skips a test file, and a `useForm` that another package exports, such as `react-hook-form`.
The app's `useAppForm` and `withForm` come from a `form` capability module, and their field components stay private to it.

## Promote a sub-module when another feature needs its behavior

`Media` can belong privately to `Movie` while movies are its only feature consumer.
If `TvShows` later needs that same media behavior, extract it into `src/modules/media/`.
It becomes a shared capability with its own `Media` object, public entry file and tests.
Both `Movie` and `TvShows` then import that entry rather than reaching into each other's private folders.

Keep the playback policy and implementation together in `Media` during the move.
The existing internal seam makes that extraction possible without duplicating its logic across features.
Until the second feature needs it, keep its current ownership rather than building a speculative shared module.

## Add a sub-module when a group of files hides something

Without `media/`, playback callers learn the asset lookup, format selection and playback protocol.
With it, those decisions stay behind `Media`, and changes to playback remain local.
That is the deletion test in [interface-design.md](interface-design.md), one level down.

A feature's selectors or query options centralize rules about that feature's data.
A cross-feature folder that merely sorts unrelated functions by technical role hides no such knowledge.

## Test the chosen internal interface

`main.test.ts`, or the group's beside test, calls the sub-module's object or named exports, whichever production uses.
Selector tests assert concrete transformations, predicates and unchanged inputs.
A test of `Movie` runs `Media`, selectors and the other internal sub-modules real.
[module-tests.md](module-tests.md) owns collaborator fakes and focused private-function tests.
