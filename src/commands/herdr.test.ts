import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Effect, Layer} from 'effect'
import {TestConsole} from 'effect/testing'

import {run} from '../fixtures/check-command.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {HerdrPlugin} from '../modules/herdr-plugin/main.ts'
import {herdr} from './herdr.ts'

const layer = Layer.mergeAll(HerdrPlugin.layer, BunServices.layer)

describe('operator herdr event', () => {
  test('a malformed event exits 0, and the reason it did nothing is on stderr', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const exit = yield* run({command: herdr, argv: ['event']}).pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromUnknown({
              HERDR_PLUGIN_EVENT: 'worktree.created',
              HERDR_PLUGIN_EVENT_JSON: '{"data":{"worktree":',
            })
          ),
          Effect.exit
        )
        const stdout = yield* TestConsole.logLines
        const stderr = yield* TestConsole.errorLines
        expect({exit: exit._tag, stdout, stderr}).toEqual({
          exit: 'Success',
          stdout: [],
          stderr: [
            'operator herdr event: HERDR_PLUGIN_EVENT_JSON is not a worktree.created event, so nothing was prepared: Expected a valid JSON string',
          ],
        })
      }),
    }))
})
