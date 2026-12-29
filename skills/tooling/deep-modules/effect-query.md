# Run Effect reads at the TanStack Query boundary

## Share one app-owned runtime and forward the abort signal

For a client Effect, build it in `queryFn` and pass it to the app's `runtime.runQuery(effect, {signal})`. For a single TanStack Start server call, [return the server function's promise](#run-the-effect-in-a-tanstack-start-server-function).
Back the runner with one app-owned `ManagedRuntime`, shared with the app's other Effect entry points and disposed when the app shuts down.
Forward Query's `AbortSignal` so cancellation interrupts the Effect. Use an existing Effect directly for a single operation and `Effect.gen` for multiple steps.

In this example, the Film API service exposes `resolveId(id)` for aliases and `readFilm(id)` for film details, both through `src/modules/film-api/main.ts` with its default Layer.

`src/runtime.ts`:

```ts
import {Effect, ManagedRuntime} from 'effect'

import {FilmApi} from './modules/film-api/main.ts'

const managed = ManagedRuntime.make(FilmApi.layer)

export const runtime = {
  runQuery<A, E>(
    effect: Effect.Effect<A, E, FilmApi>,
    options: {readonly signal: AbortSignal}
  ): Promise<A> {
    return managed.runPromise(effect, options)
  },
  dispose: managed.dispose,
}
```

## Resolve answers in data and reject reads that could not answer

Resolve a flat `Schema.TaggedUnion` in `query.data` when the read produced an answer for this screen. A film, a confirmed absence and a confirmed access denial are all answers here.
An outage is foreseeable but leaves the question unanswered. Let outages, transport failures and defects reject so Query can apply its retry and error-boundary policy.
Query applies its normal cache, freshness, invalidation and refetch rules to every resolved variant. Resolved variants do not trigger failure retries or error boundaries.

Choose freshness in the feature's [query options](sub-modules.md#keep-query-and-mutation-options-in-one-owning-group). Invalidate a cached `NotFound` after creation.
Scope permission-sensitive reads to the current session. Cancel and clear the previous session's queries on sign-out or account switch.
Invalidate affected reads when permissions change. Hide cached content if the screen must confirm access again before display.

Use Schema for query outcome contracts. For local events or other values that stay in memory and need no runtime decoding, use `Data.TaggedEnum` with `Data.taggedEnum` constructors.

`src/modules/films/schemas.ts`:

```ts
import {Schema} from 'effect'

import {Film} from '../film-api/main.ts'

export const FilmRead = Schema.TaggedUnion({
  Found: {film: Film},
  NotFound: {},
  AccessDenied: {},
})
export type FilmRead = typeof FilmRead.Type
```

## Normalize each request before recovering selected domain failures

Each Film API request can fail with `FilmNotFound`, `FilmAccessDenied`, `FilmApiUnavailable` or `FilmApiTransportFailure`.
Map recognized transport failures at each request. Recover only the domain tags that answer this screen's question.
Keep a typed error channel when the UI needs to distinguish rejected reads.

`src/modules/films/errors.ts`:

```ts
import {Schema} from 'effect'

export class FilmUnavailable extends Schema.TaggedError<FilmUnavailable>()(
  'FilmUnavailable',
  {}
) {}

export class FilmConnectionFailed extends Schema.TaggedError<FilmConnectionFailed>()(
  'FilmConnectionFailed',
  {}
) {}

const FilmReadFailure = Schema.Union([FilmUnavailable, FilmConnectionFailed])
export type FilmReadFailure = typeof FilmReadFailure.Type
export const isReadFailure = Schema.is(FilmReadFailure)
```

`sessionScope` is a nonsecret cache identifier for the active session. Use the same query options from the loader and the screen.

`src/modules/films/query-options.ts`:

```ts
import type {
  FilmAccessDenied,
  FilmApiReadError,
  FilmNotFound,
} from '../film-api/main.ts'
import type {FilmReadFailure} from './errors.ts'

import {queryOptions as defineQueryOptions} from '@tanstack/react-query'
import {Effect} from 'effect'

import {runtime} from '../../runtime.ts'
import {FilmApi} from '../film-api/main.ts'
import {FilmConnectionFailed, FilmUnavailable, isReadFailure} from './errors.ts'
import {FilmRead} from './schemas.ts'

function normalizeRead<A>(
  read: Effect.Effect<A, FilmApiReadError>
): Effect.Effect<A, FilmNotFound | FilmAccessDenied | FilmReadFailure> {
  return read.pipe(
    Effect.catchTags({
      FilmApiUnavailable: () => Effect.fail(new FilmUnavailable()),
      FilmApiTransportFailure: () => Effect.fail(new FilmConnectionFailed()),
    })
  )
}

export const queryOptions = {
  detail(id: string, sessionScope: string) {
    return defineQueryOptions<FilmRead, unknown>({
      queryKey: ['films', sessionScope, id],
      queryFn: ({signal}) =>
        runtime.runQuery(
          Effect.gen(function* () {
            const api = yield* FilmApi
            const filmId = yield* api.resolveId(id).pipe(normalizeRead)
            return yield* api.readFilm(filmId).pipe(normalizeRead)
          }).pipe(
            Effect.map(film => FilmRead.cases.Found.make({film})),
            Effect.catchTags({
              FilmNotFound: () =>
                Effect.succeed(FilmRead.cases.NotFound.make({})),
              FilmAccessDenied: () =>
                Effect.succeed(FilmRead.cases.AccessDenied.make({})),
            })
          ),
          {signal}
        ),
      throwOnError: (error, query) =>
        query.state.data === undefined && !isReadFailure(error),
    })
  },
}
```

`src/modules/films/main.ts`:

```ts
import {isReadFailure} from './errors.ts'
import {queryOptions} from './query-options.ts'

export type {FilmReadFailure} from './errors.ts'
export {FilmRead} from './schemas.ts'
export const Films = {isReadFailure, queryOptions}
```

## Render outcomes exhaustively and distinguish initial and refresh failures

Unrecovered tagged failures stay in Effect's error channel until `runPromise` rejects with them. Promises do not type their rejections, and defects can reach Query too. Treat `query.error` as `unknown` and narrow it before matching known tags.
Show loading while the first read is pending. Offer a retry for known initial failures and show a generic error boundary for unknown initial failures.
A failed background refresh can leave a usable cached answer. If it is safe to keep showing the answer, display a refresh notice alongside it and keep the refresh error out of the boundary.
A resolved `AccessDenied` on refetch replaces the previously cached film and renders the access message.

Mount `FilmErrorFallback` on the boundary around `FilmScreen`.

`src/routes/film-screen.tsx`:

```tsx
import type {FilmReadFailure} from '../modules/films/main.ts'

import {useQuery} from '@tanstack/react-query'
import {Match} from 'effect'

import {FilmRead, Films} from '../modules/films/main.ts'

function filmReadErrorMessage(error: FilmReadFailure): string {
  return Match.value(error).pipe(
    Match.tagsExhaustive({
      FilmUnavailable: () => 'This film is temporarily unavailable.',
      FilmConnectionFailed: () => 'Could not reach the film service.',
    })
  )
}

export function FilmScreen({
  id,
  sessionScope,
}: {
  id: string
  sessionScope: string
}) {
  // oxlint-disable-next-line operator/suspending-query -- cancel the read when the film view closes; TanStack Query's Suspense hooks cannot cancel.
  const query = useQuery(Films.queryOptions.detail(id, sessionScope))

  if (query.isPending) return <p>Loading film…</p>

  if (query.isLoadingError) {
    return (
      <section>
        <p role="alert">
          {Films.isReadFailure(query.error)
            ? filmReadErrorMessage(query.error)
            : 'Could not load the film.'}
        </p>
        <button type="button" onClick={() => void query.refetch()}>
          Retry
        </button>
      </section>
    )
  }

  return (
    <>
      {query.isRefetchError && <p role="status">Could not refresh the film.</p>}
      {FilmRead.match(query.data, {
        Found: ({film}) => <h1>{film.title}</h1>,
        NotFound: () => <p>Film not found.</p>,
        AccessDenied: () => <p>You do not have access to this film.</p>,
      })}
    </>
  )
}

export function FilmErrorFallback() {
  return <p role="alert">Could not show this film.</p>
}
```

This example uses `useQuery` because [TanStack Query cancellation](https://tanstack.com/query/latest/docs/framework/react/guides/query-cancellation#limitations) does not work with its Suspense hooks.

## Run the Effect in a TanStack Start server function

Return the server function's promise directly from `queryFn` when it makes one server call. Use the client `runtime.runQuery` when you compose the call with other client Effects. Keep cache keys, retries and refetch policy in the feature's query options.

Validate incoming data in `.validator` with `Schema.toStandardSchemaV1`. Keep authorization, the runtime and its dependencies on the server. `readFilm` can fail with `FilmNotFound`, which carries the ID, or `FilmUnavailable`, which carries the upstream cause. A missing film answers the query. An outage leaves it unanswered.

These examples use Effect 4.1.0 and TanStack Start 1.170.3.

`src/modules/films/schemas.ts`:

```ts
import {Schema} from 'effect'

export const Film = Schema.Struct({title: Schema.String})
export const FilmRead = Schema.TaggedUnion({
  Found: {film: Film},
  NotFound: {},
})
```

`src/modules/films/$functions.ts`:

```ts
import {createServerFn} from '@tanstack/react-start'
import {getRequest} from '@tanstack/react-start/server'
import {Cause, Effect, Schema} from 'effect'

import {readFilm, serverRuntime} from './film.server.ts'
import {FilmRead} from './schemas.ts'

const FilmInput = Schema.Struct({id: Schema.String})

export const $getFilm = createServerFn({method: 'GET'})
  .validator(Schema.toStandardSchemaV1(FilmInput))
  .handler(({data}) =>
    serverRuntime.runPromise(
      readFilm(data).pipe(
        Effect.map(film => FilmRead.cases.Found.make({film})),
        Effect.catchTag('FilmNotFound', () =>
          Effect.succeed(FilmRead.cases.NotFound.make({}))
        ),
        Effect.catchCauseIf(
          cause => !Cause.hasInterruptsOnly(cause),
          cause =>
            Effect.logError(cause).pipe(
              Effect.andThen(Effect.fail(new Error('Could not load the film.')))
            )
        )
      ),
      {signal: getRequest().signal}
    )
  )
```

`src/modules/films/query-options.ts`:

```ts
import {queryOptions as defineQueryOptions} from '@tanstack/react-query'

import {$getFilm} from './$functions.ts'

export const filmQuery = (id: string) =>
  defineQueryOptions({
    queryKey: ['film', id],
    queryFn: ({signal}) => $getFilm({data: {id}, signal}),
  })
```

After handling loading and failure, match `query.data` exhaustively:

```tsx
return FilmRead.match(query.data, {
  Found: ({film}) => <h1>{film.title}</h1>,
  NotFound: () => <p>Film not found.</p>,
})
```

Return valid outcomes as tagged data. Reject failed reads so Query sets `query.error` and applies its failure policy. The handler logs the cause on the server and rejects with a client-safe message. Start serializes rejections. Treat the server's error class, prototype and custom properties as server details.

If the UI needs a specific failure tag, have the server return a separate serializable payload defined with Schema, such as `{_tag: 'Unavailable'}`. In `queryFn`, throw a client-side error for that payload and return the valid outcomes unchanged. Use a generic message for unexpected failures.

Pass Query's signal to `$getFilm` and `getRequest().signal` to the server runtime. Server cancellation depends on the deployment propagating the disconnect to the request signal and the operation honoring interruption. Pass the Effect-provided signal to abortable I/O.

Use the [server-function module test seam](module-tests.md#test-the-module-through-its-interface) to test validation and the handler in isolation. To test serialization and cancellation, call the compiled client stub against a running Start server. Check that the browser aborts the fetch. Check separately that your deployment signals the disconnect and the operation stops.
