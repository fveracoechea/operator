import {Effect, Record} from 'effect'

type Operation = (
  ...input: readonly never[]
) => Effect.Effect<unknown, unknown, unknown>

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

/**
 * Turns a sub-module's `Effect.fn` operations into methods that require
 * nothing, by capturing the context once and providing it to every call.
 *
 * @see https://github.com/terzo-ai/jarvis/issues/328#issuecomment-7626984957
 */
export const EffectOperations = {
  provide: <Ops extends Record<string, Operation>>(
    operations: Ops
  ): Effect.Effect<Provided<Ops>, never, Requirements<Ops>> =>
    Effect.map(
      Effect.context<Requirements<Ops>>(),
      context =>
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- no generic mapped type ties each provided method back to its own operation
        Record.map(
          operations,
          operation =>
            (...input: readonly never[]) =>
              // oxlint-disable-next-line effecttsgo/any-unknown-in-error-context -- the widest operation type, which the assertion above narrows per method
              operation(...input).pipe(Effect.provideContext(context))
        ) as unknown as Provided<Ops>
    ),
}
