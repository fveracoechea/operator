import {Cause, Context, Effect, Exit, Layer, Scope} from 'effect'
import {TestClock, TestConsole} from 'effect/testing'

/** A test whose Effect needs nothing but a Scope. */
export interface RunEffectInput<A, E> {
  readonly effect: Effect.Effect<A, E, Scope.Scope>
  readonly layer?: undefined
}

/** A test whose Layer provides what its Effect needs. */
export interface RunLayerInput<A, E, R, LE> {
  readonly effect: Effect.Effect<A, E, R | Scope.Scope>
  readonly layer: Layer.Layer<R, LE>
}

export type RunInput<A, E, R, LE> =
  | RunEffectInput<A, E>
  | RunLayerInput<A, E, R, LE>

const testServices = Layer.mergeAll(TestClock.layer(), TestConsole.layer)

/**
 * Throws the one failure as it was raised, so a failed `expect` keeps bun's
 * diff, and `Cause.pretty` when there are several.
 */
function reject(cause: Cause.Cause<unknown>): never {
  const failures = cause.reasons.filter(
    reason => !Cause.isInterruptReason(reason)
  )
  if (failures.length > 1) throw new Error(Cause.pretty(cause))
  throw Cause.squash(cause)
}

/**
 * Builds the Layer into a Scope it shares with the Effect, then runs the Effect
 * with exactly that context, so the Layer's services meet the Effect's
 * requirements with no cast.
 */
async function runWithin<A, E, R, LE>(input: RunLayerInput<A, E, R, LE>) {
  const {effect, layer} = input
  const scope = Scope.makeUnsafe()
  const built = await layer.pipe(
    Layer.buildWithScope(scope),
    Effect.runPromiseExit
  )
  if (Exit.isFailure(built)) {
    await Effect.runPromise(Scope.close(scope, built))
    reject(built.cause)
  }
  const exit = await Effect.runPromiseExitWith(
    Context.add(built.value, Scope.Scope, scope)
  )(effect)
  await Effect.runPromise(Scope.close(scope, exit))
  if (Exit.isFailure(exit)) reject(exit.cause)
  return exit.value
}

/**
 * Runs an Effect inside bun's `test`, with a fresh Layer and a Scope, so tests
 * never call `Effect.provide` or `Effect.run*` themselves.
 */
export const EffectTest = {
  run: async <A, E, R = never, LE = never>(input: RunInput<A, E, R, LE>) =>
    input.layer === undefined
      ? runWithin({effect: input.effect, layer: testServices})
      : runWithin({
          effect: input.effect,
          layer: Layer.provideMerge(input.layer, testServices),
        }),
  runLive: async <A, E, R = never, LE = never>(input: RunInput<A, E, R, LE>) =>
    input.layer === undefined
      ? runWithin({effect: input.effect, layer: Layer.empty})
      : runWithin(input),
}
