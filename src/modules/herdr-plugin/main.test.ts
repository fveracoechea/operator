import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Effect} from 'effect'
import {TestConsole} from 'effect/testing'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {GitTest} from '../../lib/git-test.ts'
import {HerdrPlugin} from './main.ts'

const {layer} = HerdrPlugin

interface Printed {
  readonly stdout: readonly unknown[]
  readonly stderr: readonly unknown[]
}

/** Runs the event hook as Herdr does, with `env` as its environment. */
const event = Effect.fn('HerdrPluginTest.event')(function* (
  env: Readonly<Record<string, string>>
) {
  const plugin = yield* HerdrPlugin
  yield* plugin.event.pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown(env)
    )
  )
  return {
    stdout: yield* TestConsole.logLines,
    stderr: yield* TestConsole.errorLines,
  } satisfies Printed
})

/** The variables Herdr 0.9 sets for the hook of a new worktree at `path`. */
function created(path: string) {
  return {
    HERDR_PLUGIN_EVENT: 'worktree.created',
    HERDR_PLUGIN_EVENT_JSON: `{"event":"worktree_created","data":{"type":"worktree_created","worktree":{"path":"${path}","branch":"feature"}}}`,
  }
}

describe('HerdrPlugin.event', () => {
  test('a malformed event succeeds and says why it did nothing', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const printed = yield* event({
          HERDR_PLUGIN_EVENT: 'worktree.created',
          HERDR_PLUGIN_EVENT_JSON: '{"data":{"worktree":',
        })
        expect(printed).toEqual({
          stdout: [],
          stderr: [
            'operator herdr event: HERDR_PLUGIN_EVENT_JSON is not a worktree.created event, so nothing was prepared: Expected a valid JSON string',
          ],
        })
      }),
    }))

  test('a run outside a Herdr event hook succeeds and says so', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const printed = yield* event({})
        expect(printed).toEqual({
          stdout: [],
          stderr: [
            'operator herdr event: HERDR_PLUGIN_EVENT is not set, so Herdr did not run this as an event hook and nothing was prepared',
          ],
        })
      }),
    }))

  test('an event other than worktree.created is ignored', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const printed = yield* event({
          HERDR_PLUGIN_EVENT: 'pane.exited',
          HERDR_PLUGIN_EVENT_JSON: '{"data":{"pane_id":"w1:p1"}}',
        })
        expect(printed).toEqual({
          stdout: [],
          stderr: [
            'operator herdr event: ignoring pane.exited, since only worktree.created prepares a worktree',
          ],
        })
      }),
    }))

  test('a worktree that cannot be prepared succeeds and says why', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        const printed = yield* event(created(`${folder}/gone`))
        expect(printed).toEqual({
          stdout: [],
          stderr: [
            `operator herdr event: could not prepare ${folder}/gone: the folder does not exist`,
          ],
        })
      }),
    }))

  test('worktree.created copies the env files into the new worktree and says what it did', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const controller = yield* GitTest.repo([
          "printf '.env*\\n' > .gitignore",
          'git add -A',
          'git commit -q -m init',
          "printf 'LOCAL=1\\n' > .env.local",
        ])
        const folder = yield* Files.tempFolder
        yield* GitTest.shell({
          cwd: controller,
          script: `git worktree add -q -b feature '${folder}/feature'`,
        })
        const worktree = yield* Files.canonical({root: folder, path: 'feature'})
        const printed = yield* event(created(`${folder}/feature`))
        expect(printed).toEqual({
          stdout: [
            `operator herdr event: prepared ${worktree}: copied .env.local, kept none, no bun.lock to install`,
          ],
          stderr: [],
        })
      }),
    }))
})
