# Write a deep module on Effect

This topic maps the deep-module rules onto Effect 4.
Effect itself, its APIs and its own guidance, is in `node_modules/effect/AGENTS.md` and `node_modules/effect/ai-docs/`.
Every other topic in this skill still applies, and this one says only what changes when a module's operations return Effects.

## Make a module whose operations return Effects a service

`main.ts` exports a `Context.Service` class, written `Context.Service<X, XShape>()(key)` with no options, beside a named `XShape` interface with one line per operation.
The shape is the module's table of contents, and the class is its interface in place of the plain object.
A module of pure functions, Schemas or `Match` machines stays a plain object.

```
src/modules/git/
├── main.ts          the Context.Service class, GitShape, Layer statics, re-exports
├── make.ts          make: dependencies once, every method in one closure
├── errors.ts        Schema.TaggedError classes (private)
├── schemas.ts       Schemas and branded IDs that callers decode (private)
├── make-test.ts     makeTest, the shipped fake's constructor (private)
├── machine.ts       a decision machine, when the module has one (private)
└── main.test.ts     tests through main.ts only
```

```ts
// src/modules/git/main.ts
import type {GitFailed} from './errors.ts'
import type {MergeBaseInput} from './make.ts'
import type {Sha} from './schemas.ts'

import {Context, Effect, Layer} from 'effect'

import {make} from './make.ts'

export interface GitShape {
  readonly mergeBase: (input: MergeBaseInput) => Effect.Effect<Sha, GitFailed>
}

export class Git extends Context.Service<Git, GitShape>()(
  'shop/modules/git/Git'
) {
  static readonly layer = Layer.effect(this, make)
}

export {GitFailed} from './errors.ts'
export type {MergeBaseInput} from './make.ts'
export {Sha} from './schemas.ts'
```

- The key is `<package>/modules/<folder>/<Class>`, where `<package>` is the `package.json` name without its scope, and `operator/module-qualified-names` checks it in `main.ts` and `main.server.ts`.
- A full-stack module's `main.server.ts` exports `Server<Noun>`, such as `ServerChat` with the key `shop/modules/chat/ServerChat`.

## Reach a service with `yield*`, never through an accessor

A caller writes `const git = yield* Git` and then calls `git.mergeBase(...)`.
The class still has Effect's `use` accessor, and no code calls it, so every caller reads a service the same way.
A method requires nothing, so a change to the service's dependencies never reaches its callers' types. A request-scoped service, such as a `CurrentSession`, is the one exception.

## Yield every dependency once in `make`, and define every method in one closure

`make.ts` exports `make`, Effect's own name for the constructor.
It gets each dependency with `yield*` once, defines every method as an `Effect.fn` named `<Class>.<method>`, and returns an object that `satisfies` the shape.

```ts
// src/modules/git/make.ts
import type {GitShape} from './main.ts'

import {Effect} from 'effect'

import {Subprocess} from '../../lib/subprocess.ts'
import {GitFailed} from './errors.ts'
import {Sha} from './schemas.ts'

export interface MergeBaseInput {
  readonly cwd: string
  readonly base: string
}

interface RunInput {
  readonly cwd: string
  readonly args: ReadonlyArray<string>
}

export const make = Effect.gen(function* () {
  const git = Effect.fn('Git.run')(function* (input: RunInput) {
    const {cwd, args} = input
    const result = yield* Subprocess.run({cmd: ['git', ...args], cwd})
    if (result.exitCode !== 0)
      return yield* new GitFailed({args, stderr: result.stderr})
    return result.stdout.trim()
  })

  const mergeBase = Effect.fn('Git.mergeBase')(function* (
    input: MergeBaseInput
  ) {
    const {cwd, base} = input
    return Sha.make(yield* git({cwd, args: ['merge-base', 'HEAD', base]}))
  })

  return {mergeBase} satisfies GitShape
})
```

`make.ts` exists only while `make` defines methods itself.
A `make` that only delegates to sub-modules is written inline in `main.ts` or `main.server.ts`, as the argument of `Layer.effect`.
A migrated module that calls code not yet on Effect wraps it once here, with `Effect.tryPromise` and a `catch`.

## Name each Layer with Effect's names, as a one-line static in `main.ts`

Every Layer passes its constructor straight to `Layer.effect(this, <constructor>)`, the form of Effect's `LLMS.md`.
The class takes no `make` option, which Effect 4 still accepts and `operator/no-service-make` reports, and `this.toLayer` does not exist on a `Context.Service`.

| Static           | Written in `main.ts`                                                         | Exists when                                             |
| ---------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------- |
| `layer`          | `Layer.effect(this, make)`, or `this.layerNoDeps.pipe(Layer.provide([...]))` | always: the live Layer, with its own dependencies wired |
| `layerNoDeps`    | `Layer.effect(this, make)`                                                   | a test or an entry swaps a dependency                   |
| `layerTest`      | `Layer.effect(this, makeTest)`                                               | two test files fake the module                          |
| `layer<Variant>` | `Layer.effect(this, makeMemory)` for `layerMemory`                           | another real implementation exists, named by what it is |

```ts
// src/modules/review/main.ts
export class Review extends Context.Service<Review, ReviewShape>()(
  'shop/modules/review/Review'
) {
  static readonly layerNoDeps = Layer.effect(this, make)
  static readonly layer = this.layerNoDeps.pipe(
    Layer.provide([GitHub.layer, Git.layer])
  )
  static readonly layerTest = Layer.effect(this, makeTest)
}
```

A Layer is never named `Live` or `Default`, and never exported at module level, except from `layer.server.ts` and `layer.client.ts`, as [the section on runtime-specific Layers](#export-a-layer-that-differs-by-runtime-from-layerserverts-or-layerclientts) describes.

## Put each Layer's constructor in its own file that imports only the shape's type

`make.ts` exports `make`, `make-test.ts` exports `makeTest`, and `make-memory.ts` exports `makeMemory`.
Each one writes `import type {XShape} from './main.ts'` and nothing else from `main.ts`.
A file that imports the class at load, such as a `layer-test.ts` that calls `Layer.succeed(X, ...)`, forms an import cycle with `main.ts` and fails with `ReferenceError: Cannot access 'X' before initialization`.

```ts
// src/modules/github/make-test.ts
import type {GitHubShape} from './main.ts'

import {Effect, Ref} from 'effect'

export const makeTest = Effect.gen(function* () {
  const posted = yield* Ref.make<ReadonlyArray<PostedReview>>([])
  return {
    pullRequest: () => Effect.succeed(fixtures.pullRequest),
    postReview: review => Ref.update(posted, all => [...all, review]),
  } satisfies GitHubShape
})
```

A fake's state lives in a `Ref` made inside the constructor, so every build of the Layer starts fresh.

## Export a Layer that differs by runtime from `layer.server.ts` or `layer.client.ts`

In a full-stack app, a service whose implementation differs between server and client keeps its class and shape in `main.ts`.
`layer.server.ts` and `layer.client.ts` export its Layers, and only the matching export target imports each one, which a lint rule enforces.
`main.ts` never imports either file, so neither forms an import cycle with the class it imports.
`main.ts` never re-exports them either, because Start's import protection would then fail the build on both sides.
A client-only Layer also goes in `layer.client.ts`, and there is still no `main.client.ts`.
An app with one runtime, such as a CLI or a server, has neither file.

## Split a long `make` by concept into sub-modules, never one file per method

A sub-module exports a plain object of `Effect.fn` operations, and each operation gets its own dependencies with `yield*`.
The parent turns them into methods that require nothing with `EffectOperations.provide`, which infers their requirements and leaves them on the parent's Layer.

```ts
// chat/conversations/main.ts
export interface ThreadsInput {
  readonly limit: number
}

export const Conversations = {
  threads: Effect.fn('ServerChat.threads')(function* (input: ThreadsInput) {
    const upstream = yield* Upstream
    // ...
  }),
}

// chat/main.server.ts: make only delegates, so it is inline and there is no make.ts
export class ServerChat extends Context.Service<ServerChat, ServerChatShape>()(
  'shop/modules/chat/ServerChat'
) {
  static readonly layerNoDeps = Layer.effect(
    this,
    EffectOperations.provide({...Conversations, ...Attachments})
  )
  static readonly layer = this.layerNoDeps.pipe(Layer.provide([Upstream.layer]))
}
```

A parent that also has methods of its own keeps `make.ts` and spreads the provided operations into its result:

```ts
export const make = Effect.gen(function* () {
  const conversations = yield* EffectOperations.provide(Conversations)
  const rename = Effect.fn('ServerChat.rename')(function* (input: RenameInput) {
    // ...
  })
  return {...conversations, rename} satisfies ServerChatShape
})
```

- The parent's `main.ts` never re-exports a sub-module.
- A sub-module may have its own tests, which run its operations through `EffectTest.run` with fake Layers for the services they get.
- `EffectOperations` is the one file that calls `Effect.provideContext`. It lives in `src/lib/effect-operations.ts`, and its `provide` reads the context once with `Effect.context` and maps each operation to `operation(...input).pipe(Effect.provideContext(context))`.

## Make a sub-module a sub-service only for state, a resource, a second implementation or a fake

A sub-module becomes its own `Context.Service` class, which the parent's `make` gets with `yield*`, when it holds state or a resource, such as a `Ref`, a `Semaphore` or a scoped worktree, or when it needs a second implementation or a shipped fake.
A store with a file adapter and an in-memory adapter is one.
Every other sub-module exports plain operations, because a class for logic that holds no state is ceremony.

## Re-export errors and Schemas from `main.ts`, and keep their files private

`errors.ts` holds the module's `Schema.TaggedError` classes, and `schemas.ts` holds the Schemas callers decode or encode against.
`main.ts` re-exports the public ones by name, and no other module imports either file.
A form's validators take `Schema.toStandardSchemaV1` of the feature's Schema, so TanStack Form reads an Effect Schema with no adapter.

## Start every error tag with the module's class name

```ts
// src/modules/git/errors.ts
export class GitFailed extends Schema.TaggedError<GitFailed>()(
  'Git.GitFailed',
  {
    args: Schema.Array(Schema.String),
    stderr: Schema.String,
  }
) {}
```

A `catchTags` in a caller then says where each error came from.
A sub-module's tag may also start with its parent module's class name.
The rest of [errors-as-values.md](errors-as-values.md) maps onto the error channel:

- Each expected failure is one `Schema.TaggedError`, and each signature lists the errors it can return. `return yield* new GitFailed({...})` fails the Effect.
- A capability over an outside dependency with many causes exposes one error with a tagged `reason` union, the shape of Effect's own `AiError` and `SqlError`.
- A dependency failure becomes a tagged error only when a caller can act on it. Anything else becomes a defect with `Effect.orDie` where the dependency enters.
- A pure mapping of errors is `Effect.mapError` as a trailing `Effect.fn` argument. `catchTag` or `catchTags` converts when the mapping runs an effect or ends in a success.
- `Effect.try` and `Effect.tryPromise` always take a `catch`. `Effect.catch` is for a deliberate program edge only, because it hides every new failure case.
- A wrapped unknown cause is `cause: Schema.Defect()`.

## Run Effect reads at the TanStack Query boundary

When an app uses both Effect and TanStack Query, let each `queryFn` build its Effect and pass it to the app's `runtime.runQuery(effect, {signal})`.
Back the runner with one app-owned `ManagedRuntime`, shared with the app's other Effect entry points and disposed when the app shuts down.
Forward Query's `AbortSignal` so cancellation interrupts the Effect. Use an existing Effect directly for a single operation and `Effect.gen` for multiple steps.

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

Normalize transport failures and recover on the particular Effect that needs it.
In this read, a missing task is an expected success; forbidden and unavailable reads remain expected failures.
The app runtime only executes the Effect, so another read can make a different decision about the same transport failure.
TanStack Query owns caching, retries and refetches; configure those policies in the query options.

```ts
import type {Task, TaskApiReadError} from '../task-api/main.ts'

import {queryOptions, useQuery} from '@tanstack/react-query'
import {Data, Effect, Match, Schema} from 'effect'

import {runtime} from '../../runtime.ts'
import {TaskApi} from '../task-api/main.ts'

class ReadForbidden extends Schema.TaggedError<ReadForbidden>()(
  'Tasks.ReadForbidden',
  {}
) {}

class ReadUnavailable extends Schema.TaggedError<ReadUnavailable>()(
  'Tasks.ReadUnavailable',
  {}
) {}

type TaskRead = Data.TaggedEnum<{
  Found: {readonly task: Task}
  Missing: {}
}>
const TaskRead = Data.taggedEnum<TaskRead>()

function normalizeRead(
  read: Effect.Effect<Task, TaskApiReadError>
): Effect.Effect<TaskRead, ReadForbidden | ReadUnavailable> {
  return read.pipe(
    Effect.map(task => TaskRead.Found({task})),
    Effect.catchTags({
      'TaskApi.NotFound': () => Effect.succeed(TaskRead.Missing()),
      'TaskApi.Forbidden': () => Effect.fail(new ReadForbidden()),
      'TaskApi.Unavailable': () => Effect.fail(new ReadUnavailable()),
    })
  )
}

const isTaskReadFailure = Schema.is(
  Schema.Union([ReadForbidden, ReadUnavailable])
)

export const taskOptions = (id: string) =>
  queryOptions<TaskRead, unknown>({
    queryKey: ['tasks', id],
    queryFn: ({signal}) =>
      runtime.runQuery(
        Effect.gen(function* () {
          const api = yield* TaskApi
          return yield* api.read(id).pipe(normalizeRead)
        }),
        {signal}
      ),
    throwOnError: error => !isTaskReadFailure(error),
  })
```

The tagged failures stay in Effect's error channel until `runPromise` rejects with them.
Promises do not type their rejections. Treat `query.error` as `unknown` at this boundary because defects can reach it too.
Check that an error is one of the known failures before matching exhaustively; give the error boundary a generic fallback for anything else.
Read tagged successes from `query.data`, not `query.error`.
Use `Data.TaggedEnum` and `Data.taggedEnum` constructors for local outcomes and events; use Schema when values need runtime decoding.

Continuing the example in the task feature:

```tsx
function taskReadErrorMessage(error: ReadForbidden | ReadUnavailable): string {
  return Match.value(error).pipe(
    Match.tagsExhaustive({
      'Tasks.ReadForbidden': () => 'You do not have access to this task.',
      'Tasks.ReadUnavailable': () => 'This task is temporarily unavailable.',
    })
  )
}

function TaskDetails({id}: {id: string}) {
  // oxlint-disable-next-line operator/suspending-query -- cancel the read when the task view closes; TanStack Query's Suspense hooks cannot cancel.
  const query = useQuery(taskOptions(id))

  if (query.data !== undefined) {
    return Match.value(query.data).pipe(
      Match.tagsExhaustive({
        Found: ({task}) => <TaskCard task={task} />,
        Missing: () => <p>Task not found.</p>,
      })
    )
  }
  if (query.isError && isTaskReadFailure(query.error))
    return <p role="alert">{taskReadErrorMessage(query.error)}</p>

  return <TaskSkeleton />
}

function TaskErrorFallback({error}: {error: unknown}) {
  return (
    <p role="alert">
      {isTaskReadFailure(error)
        ? taskReadErrorMessage(error)
        : 'Could not show this task.'}
    </p>
  )
}
```

Mount the fallback on the error boundary around the task surface.
This example uses `useQuery` because [TanStack Query cancellation](https://tanstack.com/query/latest/docs/framework/react/guides/query-cancellation#limitations) does not work with its Suspense hooks.

## Preserve safe evidence before narrowing a failure

When an adapter maps or recovers from a dependency failure, expose only the failures the caller can act on.
Keep the original cause in a private error when an internal handler still needs it.
If mapping or recovery would discard the only useful evidence, record safe context at that boundary: the operation and, when available, a safe reason code or correlation ID.
Report once after retries are exhausted, rather than on every attempt or at every layer.
Choose fields explicitly; exclude credentials, secrets, raw payloads and untrusted error messages.

Operator's `AgentHost` attempts a bounded stop when the session fails. A failed stop produces a warning while the caller still receives the session's original failure.
Use the same distinction in an adapter: failed shutdown needs investigation; an optional cache miss is an ordinary `Option.none()` and stays quiet.
Check the caller's exit and the emitted diagnostics at the boundary.
This example uses Operator's Bun test runner and `EffectTest` from a file under `tooling/`.

```ts
import {expect, test} from 'bun:test'
import {Effect, Exit, Logger, Option, Schema} from 'effect'

import {EffectTest} from '../src/lib/effect-test.ts'

class StepIncomplete extends Schema.TaggedError<StepIncomplete>()(
  'AgentHost.StepIncomplete',
  {reason: Schema.Literal('timeout')}
) {}

test('failed shutdown preserves the timeout and reports only safe context', () => {
  const diagnostics: string[] = []
  const layer = Logger.layer([
    Logger.map(Logger.formatJson, line => {
      diagnostics.push(line)
    }),
  ])
  const primary = new StepIncomplete({reason: 'timeout'})
  const sentinel = 'sentinel-session-credential'
  const stopSession = Effect.fail(new Error(`stop rejected: ${sentinel}`))
  const runSession = Effect.fail(primary).pipe(
    Effect.onError(() =>
      stopSession.pipe(
        Effect.catch(() =>
          Effect.logWarning('Could not stop the agent session').pipe(
            Effect.annotateLogs('operation', 'stop-session')
          )
        )
      )
    )
  )
  const cache = new Map<string, string>()
  const lookupReport = Effect.sync(() =>
    Option.fromNullishOr(cache.get('report'))
  )

  return EffectTest.run({
    layer,
    effect: Effect.gen(function* () {
      expect(yield* Effect.exit(runSession)).toEqual(Exit.fail(primary))
      expect(diagnostics).toHaveLength(1)
      expect(diagnostics[0]).toContain('Could not stop the agent session')
      expect(diagnostics[0]).toContain('stop-session')
      expect(diagnostics.join('\n')).not.toContain(sentinel)

      expect(yield* lookupReport).toEqual(Option.none())
      expect(diagnostics).toHaveLength(1)
    }),
  })
})
```

## Brand an ID that crosses modules

The run ID, a record key or a finding ID that a second module reads is a branded Schema in `schemas.ts`:

```ts
export const Sha = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/)).pipe(
  Schema.brand('Git.Sha')
)
export type Sha = typeof Sha.Type
```

A brand adds no runtime check, so an ID with a format puts its check before the brand.
`Sha.make(value)` builds one.
A value object with several fields is a `Schema.Class`.

## Give every `Effect.fn` body one parameter, typed by a named interface

An `Effect.fn` body is a named function, so it follows [interface-design.md](interface-design.md): one parameter, destructured in the body, with an object type named `<Operation>Input` or `<Operation>Result` in the file that declares it.
The shape imports the type with `import type`, and `main.ts` re-exports the public ones with `export type`.

## Call `Effect.provide` only at export targets and program entries

- A service's `layer` wires its own dependencies with `Layer.provide`.
- An export target or a program entry merges the `layer` statics of the services it uses and provides them once.
- A test passes its Layer to `EffectTest.run`.
- `Effect.provideService` for a `Context.Reference` setting is allowed anywhere.
- Module code calls no `Effect.provide`, `Effect.provideContext`, `Effect.run*` or `ManagedRuntime`, and no `Layer.provide` or `Layer.provideMerge` outside a service class. `Effect.provideContext` lives only in `effect-operations.ts`. `operator/provide-at-entry` reports each of these.
- A repo that is partly on Effect reaches a service from plain code through one `ManagedRuntime` per entry.

```ts
// src/cli.ts
const AppLayer = Layer.mergeAll(Workflow.layer, Review.layer)

Command.run(cli, {version}).pipe(
  Effect.provide([AppLayer, BunServices.layer]),
  BunRuntime.runMain
)
```

## Read settings with `Config`, and expose defaults as `Context.Reference` statics

- A required setting or a secret is a `Config`, such as `Config.Redacted('GITHUB_TOKEN')`, read while the service's Layer builds, so a bad value fails with a `ConfigError` before any call.
- A setting with a default is a `Context.Reference` static on the class, such as `static readonly MaxPerRound = Context.Reference<number>('shop/modules/review/MaxPerRound', {defaultValue: () => 20})`. A caller or a test overrides it with `Effect.provideService`.
- A test configures a real service with `ConfigProvider.layer(ConfigProvider.fromUnknown({...}))`, never with `process.env`.

## Tie a connection or a listener to the Layer's scope

An expensive connection is acquired in `make` with `Effect.acquireRelease`, so the Layer opens it once and the runtime closes it at shutdown.
A listener's subscriber set and timers live in the same scope, in place of a returned `dispose`.
The durable-state and per-request rules in [server-state.md](server-state.md) stay as they are.

## Step a lifecycle with an exhaustive nested `Match` in a private `machine.ts`

A lifecycle with a closed set of states, where a transition depends on the state, is an explicit state machine.
A pure computation needs none.

**Choose the representation for each union independently.**
Use `Data.TaggedEnum` with `Data.taggedEnum()` constructors for in-memory values created in code.
Use `Schema.TaggedUnion({...})` for a union that needs serialization or runtime validation at a storage, wire or other external boundary.
Decode unknown input at that boundary, for example with `Schema.decodeUnknownEffect`.
A persisted snapshot can use Schema while events created in code use Data; two in-memory unions can both use Data.
Give each variant only the fields it carries.

**Put transition policy in one pure function.**
Match the state exhaustively with `Match.valueTags`, then match the event within that state.
Explicit state handlers make adding or removing a state a type error until the transition accounts for it.
Schema validates the input's shape; the transition decides whether a well-formed event applies now, such as whether a completion belongs to the current request.

- A UI `transition(state, event)` returns the next snapshot or the same snapshot for an ignored event.
- A server `decide({state, event, facts})` can return the next state and descriptions of its effects, or refuse with a typed `InvalidTransition`.
  An `Effect.fn` gathers the facts, calls `decide` and executes the effects.
  Keep I/O and cancellation in the runner.
- A loop that steps the machine is a plain `while` in `Effect.gen`, because Effect 4 removed `Effect.iterate` and `Effect.loop`.

The module that owns the lifecycle owns its machine.
For a service, tests reach it through that service.
Operator's ADR-0013, “The agent review lifecycle is an explicit state machine,” records the server case whose state comes from GitHub.
For React ownership, see the `react-composition` skill, topic `state-machine.md`.

## Name a service class and a plain object in one entry `XService` and `X`

`main.ts` may export at most one `Context.Service` class and one plain object.
The plain object holds `queryOptions`, `mutationOptions`, `formOptions`, `selectors` and `UI`, never the class, and none of them is a static on the class.
When both exist they are `XService` and `X`, such as `MovieService` and `Movie`, and a service class exported alone keeps the bare noun.

## Run every test through `EffectTest.run` with Layers

```ts
test('a blocker requests changes', () =>
  EffectTest.run({
    layer: Review.layerNoDeps.pipe(
      Layer.provide([
        Layer.mock(GitHub, {
          pullRequest: () => Effect.succeed(fixtures.blockerPullRequest),
        }),
        Git.layerTest,
      ])
    ),
    effect: Effect.gen(function* () {
      const review = yield* Review
      const draft = yield* review.conclude({round: 1})
      expect(draft.event).toBe('REQUEST_CHANGES')
    }),
  }))
```

- `EffectTest` lives in `src/lib/effect-test.ts`. `EffectTest.run({effect, layer})` builds the Layer fresh and provides `TestClock`, `TestConsole` and a scope. `EffectTest.runLive` keeps the real clock, for a child process with a timeout.
- An expected failure is asserted with `Effect.flip` or `Effect.exit` and `expect`.
- A test never calls `Effect.provide`, an `Effect.run*` function or `ManagedRuntime`, because a raw run drops `TestClock` and the scope.
- For retries, interruption and concurrent tests, see [effect-retries.md](effect-retries.md).

## Use `Layer.mock` only in tests and dedicated test fixtures

A fake that only one test needs is `Layer.mock(X, {...})` in that test, with only the methods it calls.
A method left out of `Layer.mock` dies with an `UnimplementedError` defect when called, so assert on it as a defect rather than a typed failure.
Build a complete adapter with `Layer.succeed` or `Layer.effect` when the Layer ships with the application, including a shipped `layerTest`.
Once a second test file fakes the module, build that adapter in `make-test.ts`, with any state in a `Ref`, and expose it as `layerTest`.
The module's own files run real, and no Effect code uses a module mock.
