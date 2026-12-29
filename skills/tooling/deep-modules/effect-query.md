# Run Effect reads at the TanStack Query boundary

## Share one app-owned runtime and forward the abort signal

For a client Effect, build it in `queryFn` and pass it to the app's `runtime.runQuery(effect, {signal})`. For a single TanStack Start server call, [return the server function's promise](#run-the-effect-in-a-tanstack-start-server-function).
Back the runner with one app-owned `ManagedRuntime`, shared with the app's other Effect entry points and disposed when the app shuts down.
Forward Query's `AbortSignal` so cancellation interrupts the Effect. Use an existing Effect directly for a single operation and `Effect.gen` for multiple steps.

In this example, the Task API service exposes `read(taskId: TaskId)` and its default Layer through `src/modules/task-api/main.ts`. Define `TaskId` in the API's `schemas.ts` and re-export it through that entry with `Task` and `TaskApiReadError`. Decode raw IDs at the app boundary, then pass a `TaskId` between modules.

`src/modules/task-api/schemas.ts`:

```ts
import {Schema} from 'effect'

export const TaskId = Schema.String.pipe(Schema.brand('TaskId'))
export type TaskId = typeof TaskId.Type
```

`src/runtime.ts`:

```ts
import {Effect, ManagedRuntime} from 'effect'

import {TaskApi} from './modules/task-api/main.ts'

const managed = ManagedRuntime.make(TaskApi.layer)

export const runtime = {
  runQuery<A, E>(
    effect: Effect.Effect<A, E, TaskApi>,
    options: {readonly signal: AbortSignal}
  ): Promise<A> {
    return managed.runPromise(effect, options)
  },
  dispose: managed.dispose,
}
```

## Normalize failures in the feature that owns the query

Normalize transport failures and recover on the particular Effect that needs it.
Here a missing task is an expected success; forbidden and unavailable reads remain expected failures.
The unavailable failure keeps the API's already-vetted reason code for diagnostics; the UI displays a stable message without exposing raw dependency error text.
The app runtime executes the Effect, so another read can make a different decision about the same transport failure.
TanStack Query owns caching, retries and refetches; configure those policies in the feature's [query options](sub-modules.md#keep-query-and-mutation-options-in-one-owning-group).

`src/modules/tasks/errors.ts`:

```ts
import {Schema} from 'effect'

export class ReadForbidden extends Schema.TaggedError<ReadForbidden>()(
  'Tasks.ReadForbidden',
  {}
) {}

export class ReadUnavailable extends Schema.TaggedError<ReadUnavailable>()(
  'Tasks.ReadUnavailable',
  {reason: Schema.Literals(['timeout', 'service-unavailable'])}
) {}

const TaskReadFailure = Schema.Union([ReadForbidden, ReadUnavailable])
export type TaskReadFailure = typeof TaskReadFailure.Type
export const isReadFailure = Schema.is(TaskReadFailure)
```

`src/modules/tasks/query-options.ts`:

```ts
import type {Task, TaskApiReadError, TaskId} from '../task-api/main.ts'
import type {TaskReadFailure} from './errors.ts'

import {queryOptions as defineQueryOptions} from '@tanstack/react-query'
import {Data, Effect} from 'effect'

import {runtime} from '../../runtime.ts'
import {TaskApi} from '../task-api/main.ts'
import {isReadFailure, ReadForbidden, ReadUnavailable} from './errors.ts'

type TaskRead = Data.TaggedEnum<{
  Found: {readonly task: Task}
  Missing: {}
}>
const TaskRead = Data.taggedEnum<TaskRead>()

function normalizeRead(
  read: Effect.Effect<Task, TaskApiReadError>
): Effect.Effect<TaskRead, TaskReadFailure> {
  return read.pipe(
    Effect.map(task => TaskRead.Found({task})),
    Effect.catchTags({
      'TaskApi.NotFound': () => Effect.succeed(TaskRead.Missing()),
      'TaskApi.Forbidden': () => Effect.fail(new ReadForbidden()),
      'TaskApi.Unavailable': ({reason}) =>
        Effect.fail(new ReadUnavailable({reason})),
    })
  )
}

export const queryOptions = {
  detail(taskId: TaskId) {
    return defineQueryOptions<TaskRead, unknown>({
      queryKey: ['tasks', taskId],
      queryFn: ({signal}) =>
        runtime.runQuery(
          Effect.gen(function* () {
            const api = yield* TaskApi
            return yield* api.read(taskId).pipe(normalizeRead)
          }),
          {signal}
        ),
      throwOnError: error => !isReadFailure(error),
    })
  },
}
```

`src/modules/tasks/main.ts`:

```ts
import {isReadFailure} from './errors.ts'
import {queryOptions} from './query-options.ts'

export type {TaskReadFailure} from './errors.ts'
export const Tasks = {isReadFailure, queryOptions}
```

## Handle known failures before reading cached data

The tagged failures stay in Effect's error channel until `runPromise` rejects with them.
Promises do not type their rejections. Treat `query.error` as `unknown` because defects can reach it too.
Check for a known failure before matching exhaustively, and give the error boundary a generic fallback for anything else.
A failed refetch can leave cached data present. Show the known failure first so a forbidden refetch replaces the previously visible task with the access message.
Read tagged successes from `query.data`. Use `Data.TaggedEnum` and `Data.taggedEnum` for local outcomes and Schema when values need runtime decoding.

In the task route, pass the decoded `taskId` to this component and mount `TaskErrorFallback` on the boundary around it:

```tsx
import type {TaskId} from '../modules/task-api/main.ts'
import type {TaskReadFailure} from '../modules/tasks/main.ts'

import {useQuery} from '@tanstack/react-query'
import {Match} from 'effect'

import {Tasks} from '../modules/tasks/main.ts'

function taskReadErrorMessage(error: TaskReadFailure): string {
  return Match.value(error).pipe(
    Match.tagsExhaustive({
      'Tasks.ReadForbidden': () => 'You do not have access to this task.',
      'Tasks.ReadUnavailable': () => 'This task is temporarily unavailable.',
    })
  )
}

function TaskDetails({taskId}: {taskId: TaskId}) {
  // oxlint-disable-next-line operator/suspending-query -- cancel the read when the task view closes; TanStack Query's Suspense hooks cannot cancel.
  const query = useQuery(Tasks.queryOptions.detail(taskId))

  if (Tasks.isReadFailure(query.error))
    return <p role="alert">{taskReadErrorMessage(query.error)}</p>

  if (query.data !== undefined) {
    return Match.value(query.data).pipe(
      Match.tagsExhaustive({
        Found: ({task}) => <TaskCard task={task} />,
        Missing: () => <p>Task not found.</p>,
      })
    )
  }

  return <TaskSkeleton />
}

function TaskErrorFallback({error}: {error: unknown}) {
  return (
    <p role="alert">
      {Tasks.isReadFailure(error)
        ? taskReadErrorMessage(error)
        : 'Could not show this task.'}
    </p>
  )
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
