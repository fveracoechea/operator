# Run Effect reads in a TanStack Start server function

Use this recipe when `queryFn` makes one Start server call. Keep authorization, the runtime and its dependencies on the server. Import the shared [`FilmRead` contract](effect-query.md#resolve-answers-in-data-and-reject-reads-that-could-not-answer) in both environments.

## Sanitize the runtime result at the server function boundary

Validate input with `Schema.toStandardSchemaV1`. Recover `FilmNotFound` and `FilmAccessDenied` inside the read because both answer the query. Inspect `runPromiseExit` at the server boundary so the rejection policy covers Layer acquisition as well as the read.

Pass the incoming request's signal to the runtime. Whether a disconnect interrupts the Effect depends on the deployment signaling it and the operation honoring interruption. Pass the Effect-provided signal to abortable I/O.

`src/modules/films/$functions.ts`:

```ts
import {createServerFn} from '@tanstack/react-start'
import {getRequest} from '@tanstack/react-start/server'
import {Cause, Effect, Exit, Schema} from 'effect'

import {readFilm, serverRuntime} from './film.server.ts'
import {FilmId, FilmRead} from './schemas.ts'

const FilmInput = Schema.Struct({id: FilmId})

export const $getFilm = createServerFn({method: 'GET'})
  .validator(Schema.toStandardSchemaV1(FilmInput))
  .handler(async ({data}) => {
    const result = await serverRuntime.runPromiseExit(
      Effect.suspend(() => readFilm(data)).pipe(
        Effect.map(film => FilmRead.cases.Found.make({film})),
        Effect.catchTags({
          FilmNotFound: () => Effect.succeed(FilmRead.cases.NotFound.make({})),
          FilmAccessDenied: () =>
            Effect.succeed(FilmRead.cases.AccessDenied.make({})),
        })
      ),
      {signal: getRequest().signal}
    )
    if (Exit.isSuccess(result)) return result.value
    if (Cause.hasInterruptsOnly(result.cause)) throw Cause.squash(result.cause)

    console.error('films.getFilm failed', {
      hasFailure: Cause.hasFails(result.cause),
      hasDefect: Cause.hasDies(result.cause),
    })
    throw new Error('Could not load the film.')
  })
```

Propagate pure interruption as the runtime would. If the result also contains a failure or defect, report only the operation and vetted fields. Return a generic rejection without the internal cause. Start serializes rejections, so the client cannot rely on the server's error class, prototype or custom properties.

Use the [server-function module test seam](module-tests.md#test-the-module-through-its-interface) to run the validator and handler in isolation. Call the compiled client stub against a running Start server to check the wire response and logs for a read failure and a Layer acquisition failure. For cancellation, check that the browser aborts the fetch. Check separately that the deployment signals the disconnect and stops the Effect.

## Use the server function in query options

Return the server call's promise directly and pass Query's signal. Use these options in the screen and any loader that runs on the Start server. The [loader's choice to prefetch or await data](effect-query.md#choose-who-handles-a-failed-loader-read) is separate from the component's `throwOnError` policy.

`src/modules/films/query-options.ts`:

```ts
import type {FilmId, FilmRead} from './schemas.ts'

import {queryOptions as defineQueryOptions} from '@tanstack/react-query'

import {$getFilm} from './$functions.ts'

export interface FilmDetailInput {
  id: FilmId
  sessionScope: string
}

export const queryOptions = {
  detail({id, sessionScope}: FilmDetailInput) {
    return defineQueryOptions<FilmRead, unknown>({
      queryKey: ['films', sessionScope, id],
      queryFn: ({signal}) => $getFilm({data: {id}, signal}),
      throwOnError: (_error, query) => query.state.data === undefined,
    })
  },
}
```

Reuse the feature's outcome match and refresh notice. The explicit `throwOnError` sends an initial rejection to the feature's error boundary and preserves a cached answer on refresh failure, even when the `QueryClient` default is `throwOnError: true`.

If the UI needs to distinguish a specific failed read, send a separate Schema-defined error payload such as `{_tag: 'FilmUnavailable'}`. In `queryFn`, recognize the payload with its schema and throw a client-side tagged error so the feature can offer a local retry. Keep `FilmRead` unchanged and keep the generic rejection for unexpected failures.

The example uses Effect 4.1.0, TanStack Start 1.170.3 and TanStack Query 5.109.0.
