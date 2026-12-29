# Run Effect reads at the TanStack Query boundary

For a read that runs in the browser, [run the Effect in the client runtime](#run-client-effects-in-one-app-owned-runtime). If `queryFn` makes one TanStack Start server call, [return the server function's promise](#run-the-effect-in-a-tanstack-start-server-function). Use the client runtime when the browser composes that call with other Effects.
Both variants use the same outcome contract.

## Resolve answers in data and reject reads that could not answer

Resolve a flat `Schema.TaggedUnion` in `query.data` when the read produced an answer for this screen. A film, a confirmed absence and a confirmed access denial are all answers here.
An outage is foreseeable but leaves the question unanswered. Let outages, transport failures and defects reject so Query can apply its retry and error-boundary policy.
Query applies its normal cache, freshness, invalidation and refetch rules to every resolved variant. Resolved variants do not trigger failure retries or error boundaries.

Set `staleTime` in the feature's [query options](sub-modules.md#keep-query-and-mutation-options-in-one-owning-group). Give `NotFound` a short freshness window if films can appear outside the app. Invalidate a cached `NotFound` after creation.
Scope permission-sensitive reads to the current session. Cancel and clear the previous session's queries on sign-out or account switch.
Invalidate affected reads when permissions change. Hide cached content if the screen must confirm access again before display.

Define the read outcome once in a schema that either environment can import. Decode raw IDs at the route or RPC boundary and pass the branded `FilmId` between modules.
For local events and other values that need no runtime decoding, use `Data.TaggedEnum` with `Data.taggedEnum` constructors.

`src/modules/films/schemas.ts`:

```ts
import {Schema} from 'effect'

export const FilmId = Schema.String.pipe(Schema.brand('FilmId'))
export type FilmId = typeof FilmId.Type

export const Film = Schema.Struct({title: Schema.String})
export type Film = typeof Film.Type

export const FilmRead = Schema.TaggedUnion({
  Found: {film: Film},
  NotFound: {},
  AccessDenied: {},
})
export type FilmRead = typeof FilmRead.Type
```

## Run client Effects in one app-owned runtime

Pass the Effect to `runtime.runQuery(effect, {signal})`. Forward Query's `AbortSignal` so cancellation interrupts the Effect.
Share one `ManagedRuntime` with the app's other Effect entry points and dispose it on shutdown.
Pass an existing Effect for a single operation. Use `Effect.gen` to compose several steps.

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

## Normalize each request before recovering selected domain failures

The client `FilmApi` takes a `FilmId` in both operations. `resolveId` returns a canonical `FilmId` and `readFilm` returns its `Film`.
Map recognized transport failures at each request. Keep the API's vetted reason codes for diagnostics and show stable messages to the user.
Recover only the domain tags that answer this screen's question. Keep a typed error channel when the UI needs to distinguish failed reads.

`src/modules/films/errors.ts`:

```ts
import {Schema} from 'effect'

export class FilmUnavailable extends Schema.TaggedError<FilmUnavailable>()(
  'FilmUnavailable',
  {reason: Schema.Literals(['timeout', 'service-unavailable'])}
) {}

export class FilmConnectionFailed extends Schema.TaggedError<FilmConnectionFailed>()(
  'FilmConnectionFailed',
  {reason: Schema.Literals(['offline', 'connection-lost'])}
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
import type {FilmId} from './schemas.ts'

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
      FilmApiUnavailable: ({reason}) =>
        Effect.fail(new FilmUnavailable({reason})),
      FilmApiTransportFailure: ({reason}) =>
        Effect.fail(new FilmConnectionFailed({reason})),
    })
  )
}

export const queryOptions = {
  detail({id, sessionScope}: {id: FilmId; sessionScope: string}) {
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
export type {Film} from './schemas.ts'
export {FilmId, FilmRead} from './schemas.ts'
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
import type {FilmId, FilmReadFailure} from '../modules/films/main.ts'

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
  id: FilmId
  sessionScope: string
}) {
  // oxlint-disable-next-line operator/suspending-query -- cancel the read when the film view closes; TanStack Query's Suspense hooks cannot cancel.
  const query = useQuery(Films.queryOptions.detail({id, sessionScope}))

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

Return one server call's promise directly from `queryFn`. Keep authorization, the runtime and its dependencies on the server.
Validate input with `Schema.toStandardSchemaV1` and return the shared `FilmRead` directly. Use the same outcome match as in the client example. The server's `readFilm` can fail with `FilmNotFound`, `FilmAccessDenied` or `FilmUnavailable`.
Pass Query's signal to `$getFilm` and the incoming request's signal to the runtime. Server cancellation depends on the deployment signaling the disconnect and the operation honoring interruption. Pass the Effect-provided signal to abortable I/O.

The Start example uses Effect 4.1.0 and TanStack Start 1.170.3.

`src/modules/films/$functions.ts`:

```ts
import {createServerFn} from '@tanstack/react-start'
import {getRequest} from '@tanstack/react-start/server'
import {Cause, Effect, Schema} from 'effect'

import {readFilm, serverRuntime} from './film.server.ts'
import {FilmId, FilmRead} from './schemas.ts'

const FilmInput = Schema.Struct({id: FilmId})

export const $getFilm = createServerFn({method: 'GET'})
  .validator(Schema.toStandardSchemaV1(FilmInput))
  .handler(({data}) =>
    serverRuntime.runPromise(
      readFilm(data).pipe(
        Effect.map(film => FilmRead.cases.Found.make({film})),
        Effect.catchTags({
          FilmNotFound: () => Effect.succeed(FilmRead.cases.NotFound.make({})),
          FilmAccessDenied: () =>
            Effect.succeed(FilmRead.cases.AccessDenied.make({})),
        }),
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
import type {FilmId, FilmRead} from './schemas.ts'

import {queryOptions as defineQueryOptions} from '@tanstack/react-query'

import {$getFilm} from './$functions.ts'

export const queryOptions = {
  detail({id, sessionScope}: {id: FilmId; sessionScope: string}) {
    return defineQueryOptions<FilmRead, unknown>({
      queryKey: ['films', sessionScope, id],
      queryFn: ({signal}) => $getFilm({data: {id}, signal}),
    })
  },
}
```

Log causes on the server and reject with a client-safe message. Leave interruption alone. Start serializes rejections, so the client cannot rely on the server's error class, prototype or custom properties.
If the UI must distinguish specific failed reads, return a separate Schema-defined error payload for those failures, such as `{_tag: 'FilmUnavailable'}`. In that query's `queryFn`, recognize the payload with its schema and throw a client-side tagged error. Forward `FilmRead` unchanged and keep the generic rejection for unexpected failures.

Use the [server-function module test seam](module-tests.md#test-the-module-through-its-interface) to run the validator and handler in isolation. For serialization and cancellation, call the compiled client stub against a running Start server. Check that the browser aborts the fetch, then check separately that your deployment signals the disconnect and stops the operation.
