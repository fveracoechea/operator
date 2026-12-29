# Run Effect reads at the TanStack Query boundary

Run browser Effects in the client runtime. If `queryFn` only calls a TanStack Start server function, follow [Run Effect reads in a TanStack Start server function](effect-query-start.md). Use the client runtime when the browser composes that call with other Effects.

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

`sessionScope` is a nonsecret cache identifier for the active session.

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

export interface FilmDetailInput {
  id: FilmId
  sessionScope: string
}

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
  detail({id, sessionScope}: FilmDetailInput) {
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

## Render outcomes exhaustively and distinguish initial and refresh failures

Unrecovered tagged failures stay in Effect's error channel until `runPromise` rejects with them. Promises do not type their rejections, and defects can reach Query too. Treat `query.error` as `unknown` and narrow it before matching known tags.
Show loading while the first read is pending. Offer a retry for known initial failures and show a generic error boundary for unknown initial failures.
A failed background refresh can leave a usable cached answer. If it is safe to keep showing the answer, display a refresh notice alongside it and keep the refresh error out of the boundary.
A resolved `AccessDenied` on refetch replaces the previously cached film and renders the access message.

Keep the query, outcome match, retry and error boundary in `Films.UI.Detail`.

`src/modules/films/ui/detail.tsx`:

```tsx
import type {FilmReadFailure} from '../errors.ts'
import type {FilmDetailInput} from '../query-options.ts'

import {useQuery} from '@tanstack/react-query'
import {CatchBoundary} from '@tanstack/react-router'
import {Match} from 'effect'

import {isReadFailure} from '../errors.ts'
import {queryOptions} from '../query-options.ts'
import {FilmRead} from '../schemas.ts'

function filmReadErrorMessage(error: FilmReadFailure): string {
  return Match.value(error).pipe(
    Match.tagsExhaustive({
      FilmUnavailable: () => 'This film is temporarily unavailable.',
      FilmConnectionFailed: () => 'Could not reach the film service.',
    })
  )
}

function FilmScreen(input: FilmDetailInput) {
  // oxlint-disable-next-line operator/suspending-query -- Closing this view must cancel the read: https://tanstack.com/query/latest/docs/framework/react/guides/query-cancellation#limitations
  const query = useQuery(queryOptions.detail(input))

  if (query.isPending) return <p>Loading film…</p>

  if (query.isLoadingError) {
    return (
      <section>
        <p role="alert">
          {isReadFailure(query.error)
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

function FilmErrorFallback() {
  return <p role="alert">Could not show this film.</p>
}

export function Detail(input: FilmDetailInput) {
  return (
    <CatchBoundary
      getResetKey={() => JSON.stringify([input.sessionScope, input.id])}
      errorComponent={FilmErrorFallback}
    >
      <FilmScreen {...input} />
    </CatchBoundary>
  )
}
```

`src/modules/films/ui/main.ts`:

```ts
export {Detail} from './detail.tsx'
```

`src/modules/films/main.ts`:

```ts
import {queryOptions} from './query-options.ts'
import * as UI from './ui/main.ts'

export type {Film} from './schemas.ts'
export {FilmId} from './schemas.ts'
export const Films = {queryOptions, UI}
```

## Choose who handles a failed loader read

Use the same feature query options in the loader and screen. In a browser-only loader, call `prefetchQuery` if the screen owns loading and retry. `prefetchQuery` warms the cache without propagating errors. If the route must wait for data, await `ensureQueryData` and handle its rejection in the route's error boundary. The component cannot handle a loader failure that prevents it from mounting.

This browser-only route decodes params and places the film UI in its layout. Its router context supplies `queryClient` and `sessionScope`.

`src/routes/films.$id.tsx`:

```tsx
import {createFileRoute} from '@tanstack/react-router'
import {Schema} from 'effect'

import {FilmId, Films} from '../modules/films/main.ts'

export const Route = createFileRoute('/films/$id')({
  params: {
    parse: ({id}) => ({id: Schema.decodeUnknownSync(FilmId)(id)}),
    stringify: ({id}) => ({id}),
  },
  loader: ({context: {queryClient, sessionScope}, params: {id}}) => {
    void queryClient.prefetchQuery(
      Films.queryOptions.detail({id, sessionScope})
    )
  },
  component: FilmPage,
})

function FilmPage() {
  const {id} = Route.useParams()
  const {sessionScope} = Route.useRouteContext()
  return (
    <main>
      <Films.UI.Detail id={id} sessionScope={sessionScope} />
    </main>
  )
}
```

For a loader that runs on the Start server, [use the Start query options](effect-query-start.md#use-the-server-function-in-query-options).
