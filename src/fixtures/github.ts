import type {GhInput, GhResult} from '../modules/github/main.ts'

import {Effect, Schema} from 'effect'

import {Sha} from '../modules/git/main.ts'

/** A canned `gh` answer, whose `body` is printed as JSON on stdout. */
export interface Answer extends Partial<GhResult> {
  readonly body?: unknown
}

export interface FakeGh {
  readonly calls: GhInput[]
  readonly gh: (input: GhInput) => Effect.Effect<GhResult>
}

const json = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

/**
 * A `gh` that answers each call with what `answer` returns for it, and records
 * the call, so no test reaches GitHub.
 */
export function fakeGh(
  answer: (input: GhInput, index: number) => Effect.Effect<Answer>
): FakeGh {
  const calls: GhInput[] = []
  return {
    calls,
    gh: input =>
      Effect.gen(function* () {
        const index = calls.length
        calls.push(input)
        const {body, ...rest} = yield* answer(input, index)
        const stdout =
          body === undefined ? '' : yield* json(body).pipe(Effect.orDie)
        return {exitCode: 0, stdout, stderr: '', ...rest}
      }),
  }
}

/** A `gh` that gives the canned answers in order, and an empty one after. */
export function cannedGh(answers: readonly Answer[]): FakeGh {
  return fakeGh((_, index) => Effect.succeed(answers[index] ?? {}))
}

export const HEAD = Sha.make('c0ffee5'.padEnd(40, '0'))
