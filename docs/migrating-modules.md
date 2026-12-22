# Migrating modules

A reference for people and coding agents who move Cerebro, or another repo shaped like operator, onto the `deep-modules` layout and then onto Effect, one module at a time.
The `deep-modules` skill holds the rules. This page holds the order of work and the glue that lives only while a repo is half migrated.

- [Part 1: the layout](#part-1-the-layout) applies to any repo, with or without Effect.
- [Part 2: Effect](#part-2-effect) is opt-in per repo, and starts once Part 1 holds for the modules it touches.

## Part 1: the layout

### Name each module from the glossary

1. Write or update `GLOSSARY.md` with the `domain-modeling` skill, so every feature has a term.
2. Give each feature one folder, `src/modules/<term>/`, named by its term in kebab case. A feature is a core or supporting subdomain, such as `invoices` or `chat`.
3. Give each capability one folder too, such as `auth`, `redis` or `upstream`, and list it under `settings.operator` in the oxlint config. A capability is a generic subdomain, and it has no glossary term.
4. Run `operator structure`. It reports a module that is neither a term nor a listed capability as `module-name`, and a cycle between modules as `module-cycle`.

The `deep-modules` skill, topics `finding-features.md` and `domain-driven-design.md`, says which code belongs to which module.

### Give each module its entry files

- `main.ts` exports one interface object, and `main.server.ts` exports the server half, named `Server<Noun>`, when another module's server code calls it.
- `schemas.ts` and `errors.ts` are private, and `main.ts` re-exports by name what callers parse or match.
- Every other file is private, and callers import only the entry files.
- `src/lib/` holds only ownerless files that each export one plain object.

A module is on the layout when its callers import only its entry files and `operator structure` reports nothing for its folder.
Move one module per pull request, and leave every other module where it is.

## Part 2: Effect

### Pin Effect once

Pin `effect` to one exact version.
A dependency that pins another version, such as `@opencode/sdk`, goes onto yours through a package.json `overrides` entry.
Two versions make the package manager install a second copy, and a service class from one copy is a different key in the other.

### Turn the strict preset on per module

The `@effect/tsgo` `strict` preset goes in the oxlint config's `overrides`, with one `files` glob per migrated module:

```ts
// oxlint.config.ts: the strict preset grows one migrated module per pull request
overrides: [
  {
    files: ['src/modules/redis/**', 'src/modules/upstream/**'],
    rules: effectStrict,
  },
]
```

`unicorn/throw-new-error` reports every `Schema.TaggedError` class, a false positive, so the same override turns it off.

### Migrate leaves first, one module per pull request

Start with the modules that import no other module, and move up the import graph.
Each pull request moves one module, its tests and its callers' imports.
A module is migrated when its pull request adds its folder to the strict preset's `overrides`, so the lint config, not a tracker, shows the progress.

Cerebro's order:

1. `Redis` and `Upstream`, which import no module.
2. `Auth`, `NirvanaAPI` and `NebulaAPI`, which use them.
3. `Chat`, `Supplier` and the modules that use those.

### Rewrite the module as a service

The `deep-modules` skill, topic `effect.md`, has every file of a service module. In short:

- `main.ts` exports the `Context.Service` class with a named `XShape` and its Layer statics: `layer`, and `layerNoDeps`, `layerTest` or `layer<Variant>` when needed.
- `make.ts` exports `make`, which yields each dependency once and defines every method in one closure that `satisfies` the shape.
- The module's `schemas.ts` moves from zod to Effect Schema in the same pull request. A form switches with its feature, through `Schema.toStandardSchemaV1`.
- Its tests run through an `EffectTest.run` helper with Layers. Operator's is `src/lib/effect-test.ts`, and a repo copies it, since nothing ships it to Consumer Projects.

### Reach a migrated service from code that is not migrated

Each export target or program entry builds one `ManagedRuntime` from the `layer` statics of the migrated services it uses:

```ts
// a Cerebro server entry: one runtime, merged from the migrated layers
export const runtime = ManagedRuntime.make(
  Layer.mergeAll(Redis.layer, Upstream.layer, Auth.layer)
)
```

Code that is not migrated calls `runtime.runPromise` only in entry and adapter files, such as a server function file:

```ts
// an unmigrated server function calls a migrated service through the runtime
export const $session = createServerFn().handler(() =>
  runtime.runPromise(
    Effect.gen(function* () {
      const auth = yield* Auth
      return yield* auth.session()
    })
  )
)
```

The runtime builds each Layer once and shares it across calls.
A new migrated service joins the `Layer.mergeAll` list in the pull request that migrates it.

### Call code that is not migrated from a migrated module

A migrated module wraps each call into unmigrated code once, in its `make.ts`, with `Effect.tryPromise` and a `catch` that returns the module's own tagged error:

```ts
// a migrated module calls unmigrated code once, in make.ts
interface LegacyThreadsInput {
  readonly userId: UserId
}

const legacy = Effect.fn('Chat.legacyThreads')(function* (
  input: LegacyThreadsInput
) {
  return yield* Effect.tryPromise({
    try: () => legacyThreads(input.userId),
    catch: cause => new ChatFailed({cause}),
  })
})
```

The wrapper goes when the code it calls migrates.

### Copy `EffectOperations` into `src/lib`

A service that grows into sub-modules turns their operations into methods that require nothing with `EffectOperations.provide`, as `effect.md` describes.
Nothing ships it to Consumer Projects, so a repo copies this file into its own `src/lib/effect-operations.ts`.
It is the one file that calls `Effect.provideContext`, and `operator/provide-at-entry` reports the call in any other file.

```ts
// src/lib/effect-operations.ts
import {Effect, Record} from 'effect'

type Operation = (...input: ReadonlyArray<any>) => Effect.Effect<any, any, any>

type Provided<Ops extends Record<string, Operation>> = {
  readonly [K in keyof Ops]: (
    ...input: Parameters<Ops[K]>
  ) => Effect.Effect<
    Effect.Success<ReturnType<Ops[K]>>,
    Effect.Error<ReturnType<Ops[K]>>
  >
}

type Requirements<Ops extends Record<string, Operation>> = Effect.Services<
  ReturnType<Ops[keyof Ops]>
>

export const EffectOperations = {
  provide: <Ops extends Record<string, Operation>>(
    operations: Ops
  ): Effect.Effect<Provided<Ops>, never, Requirements<Ops>> =>
    Effect.map(
      Effect.context<Requirements<Ops>>(),
      context =>
        Record.map(
          operations,
          operation =>
            (...input: ReadonlyArray<unknown>) =>
              operation(...input).pipe(Effect.provideContext(context))
        ) as unknown as Provided<Ops>
    ),
}
```

The `as unknown as` is the one type assertion that no generic mapped type avoids. A repo that bans assertions disables its rule on that line, with that reason.
