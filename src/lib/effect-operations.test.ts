import {describe, expect, expectTypeOf, test} from 'bun:test'
import {Context, Effect, Layer, Schema} from 'effect'

import {EffectOperations} from './effect-operations.ts'
import {EffectTest} from './effect-test.ts'

interface UpstreamShape {
  readonly origin: string
}

class Upstream extends Context.Service<Upstream, UpstreamShape>()(
  'operator/lib/effect-operations.test/Upstream'
) {}

interface AuthShape {
  readonly user: string
}

class Auth extends Context.Service<Auth, AuthShape>()(
  'operator/lib/effect-operations.test/Auth'
) {}

class ThreadsFailed extends Schema.TaggedError<ThreadsFailed>()(
  'Chat.ThreadsFailed',
  {limit: Schema.Finite}
) {}

interface ThreadsInput {
  readonly limit: number
}

interface UploadInput {
  readonly name: string
}

const Conversations = {
  threads: Effect.fn('Chat.threads')(function* (input: ThreadsInput) {
    const {limit} = input
    const upstream = yield* Upstream
    if (limit < 1) return yield* new ThreadsFailed({limit})
    return Array.from(
      {length: limit},
      (_, index) => `${upstream.origin}/${index}`
    )
  }),
}

const Attachments = {
  upload: Effect.fn('Chat.upload')(function* (input: UploadInput) {
    const {name} = input
    const auth = yield* Auth
    return `${auth.user}:${name}`
  }),
}

interface ChatShape {
  readonly threads: (
    input: ThreadsInput
  ) => Effect.Effect<string[], ThreadsFailed>
  readonly upload: (input: UploadInput) => Effect.Effect<string>
}

class Chat extends Context.Service<Chat, ChatShape>()(
  'operator/lib/effect-operations.test/Chat'
) {
  static readonly layerNoDeps = Layer.effect(
    this,
    EffectOperations.provide({...Conversations, ...Attachments})
  )
}

function upstreamAt(origin: string) {
  return Layer.succeed(Upstream, {origin})
}

function authAs(user: string) {
  return Layer.succeed(Auth, {user})
}

describe('EffectOperations.provide', () => {
  test('a Layer built from it requires what the operations require', async () => {
    expectTypeOf(Chat.layerNoDeps).toEqualTypeOf<
      Layer.Layer<Chat, never, Upstream | Auth>
    >()
    const methods = await EffectTest.run({
      layer: Chat.layerNoDeps.pipe(
        Layer.provide([upstreamAt('https://built'), authAs('ada')])
      ),
      effect: Effect.gen(function* () {
        const chat = yield* Chat
        return Object.keys(chat).toSorted()
      }),
    })
    expect(methods).toEqual(['threads', 'upload'])
  })

  test('each provided method requires nothing and keeps its failure', async () => {
    const provided = EffectOperations.provide(Conversations)
    expectTypeOf<Effect.Services<typeof provided>>().toEqualTypeOf<Upstream>()
    expectTypeOf<
      ReturnType<Effect.Success<typeof provided>['threads']>
    >().toEqualTypeOf<Effect.Effect<string[], ThreadsFailed>>()
    const methods = await EffectTest.run({
      layer: upstreamAt('https://built'),
      effect: provided,
    })
    const threads = await EffectTest.run({effect: methods.threads({limit: 1})})
    const failure = await EffectTest.run({
      effect: Effect.flip(methods.threads({limit: 0})),
    })
    expect(threads).toEqual(['https://built/0'])
    expect(failure).toEqual(new ThreadsFailed({limit: 0}))
  })

  test('a method runs with the services captured when the Layer was built', async () =>
    EffectTest.run({
      layer: Layer.mergeAll(
        Chat.layerNoDeps.pipe(
          Layer.provide([upstreamAt('https://built'), authAs('ada')])
        ),
        upstreamAt('https://caller')
      ),
      effect: Effect.gen(function* () {
        const chat = yield* Chat
        const threads = yield* chat.threads({limit: 2})
        const upload = yield* chat.upload({name: 'notes.md'})
        expect(threads).toEqual(['https://built/0', 'https://built/1'])
        expect(upload).toBe('ada:notes.md')
      }),
    }))

  test('a method fails with its operation failure', async () =>
    EffectTest.run({
      layer: Chat.layerNoDeps.pipe(
        Layer.provide([upstreamAt('https://built'), authAs('ada')])
      ),
      effect: Effect.gen(function* () {
        const chat = yield* Chat
        const failure = yield* Effect.flip(chat.threads({limit: 0}))
        expect(failure).toEqual(new ThreadsFailed({limit: 0}))
      }),
    }))
})
