import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Logger, Runtime} from 'effect'
import {Command} from 'effect/cli'
import {TestConsole} from 'effect/testing'

import {serve} from '../fixtures/oxlint-releases.ts'
import {
  layerAnswering,
  PAGES,
  REPORTS,
  reviewedProject,
} from '../fixtures/rule-changes.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Oxlint} from '../modules/oxlint/main.ts'
import {RuleChanges} from '../workflows/rule-changes.ts'
import {lintRuleChanges} from './lint-rule-changes.ts'

interface OperatorInput {
  readonly url: string
  readonly argv: readonly string[]
}

/** `operator lint-rule-changes <argv>` against the releases at `url`. */
const operator = Effect.fn('LintRuleChangesTest.operator')(function* (
  input: OperatorInput
) {
  const command = Command.runWith(lintRuleChanges(RuleChanges), {
    version: 'test',
  })([...input.argv, '--model-source', 'api-key'])
  yield* command.pipe(
    Effect.provideService(Oxlint.ReleasesUrl, input.url),
    Effect.provideService(Logger.LogToStderr, true)
  )
  return {
    stdout: (yield* TestConsole.logLines).join('\n'),
    stderr: (yield* TestConsole.errorLines).join('\n'),
  }
})

function layerWith(asked: string[]) {
  return Layer.mergeAll(
    layerAnswering(tag => REPORTS[tag], asked),
    BunServices.layer
  )
}

describe('operator lint-rule-changes', () => {
  test('prints the Markdown report of the project alone on stdout', async () =>
    EffectTest.run({
      layer: layerWith([]),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0')
        const served = yield* serve({pages: PAGES})
        const run = yield* operator({
          url: served.url,
          argv: ['--project', cwd],
        })
        expect(run.stdout).toBe(
          [
            '#### Added',
            '',
            '- `eslint/no-foo` (1.96.0): Reports foo.',
            '',
            '#### Updated',
            '',
            'None.',
            '',
            '#### Fixed',
            '',
            '- `react/no-bar` (1.96.0, 1.97.0): No longer crashes. Fewer false positives.',
            '',
            '#### Deprecated',
            '',
            'None.',
            '',
            'Dropped 1 entry whose commit is not in the release notes.',
            '',
            'From oxlint 1.96.0, 1.97.0: the releases after the reviewed 1.95.0 and up to the installed 1.97.0.',
          ].join('\n')
        )
        expect(run.stderr).toMatch(/^Run folder: .*\/\.operator\/runs\/\S+$/mu)
      }),
    }))

  test('prints one line naming both versions when the installed oxlint is the reviewed one', async () =>
    EffectTest.run({
      layer: layerWith([]),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.97.0')
        const served = yield* serve({pages: PAGES})
        const run = yield* operator({
          url: served.url,
          argv: ['--project', cwd],
        })
        expect(run.stdout).toBe(
          'No oxlint release lies after the reviewed 1.97.0 and up to the installed 1.97.0.'
        )
      }),
    }))

  test('takes the runner flags, so a strict run replays every release', async () => {
    const asked: string[] = []
    await EffectTest.run({
      layer: layerWith(asked),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0')
        const served = yield* serve({pages: PAGES})
        const argv = ['--project', cwd, '--profile', 'ci']
        const first = yield* operator({url: served.url, argv})
        const replayed = yield* operator({
          url: served.url,
          argv: [...argv, '--records', 'strict'],
        })
        expect(asked).toHaveLength(2)
        expect(replayed.stdout).toBe(`${first.stdout}\n${first.stdout}`)
      }),
    })
  })

  test('a session with no report exits 1 and names the release', async () =>
    EffectTest.run({
      layer: Layer.mergeAll(
        layerAnswering(tag =>
          tag === 'oxlint_v1.96.0' ? undefined : REPORTS[tag]
        ),
        BunServices.layer
      ),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0')
        const served = yield* serve({pages: PAGES})
        const error = yield* operator({
          url: served.url,
          argv: ['--project', cwd],
        }).pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'Oxlint.ReleaseUnread',
          version: '1.96.0',
        })
        expect(Runtime.getErrorExitCode(error)).toBe(1)
      }),
    }))

  test('--hand-off ends cleanly once the selected Steps ran, and names the Step a later job runs', async () =>
    EffectTest.run({
      layer: layerWith([]),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0')
        const served = yield* serve({pages: PAGES})
        const run = yield* operator({
          url: served.url,
          argv: ['--project', cwd, '--steps', 'fetch', '--hand-off'],
        })
        expect(run.stdout).toMatch(
          /^Ran the selected Steps of rule-changes\. judge\S* has no Step Record yet, so a later job runs it\.\nRun folder: .*\/\.operator\/runs\/\S+$/u
        )
      }),
    }))

  test('--input with --continue is a usage error', async () =>
    EffectTest.run({
      layer: layerWith([]),
      effect: Effect.gen(function* () {
        const error = yield* operator({
          url: 'http://127.0.0.1:9',
          argv: ['--input', '{}', '--continue', 'run-1'],
        }).pipe(Effect.flip)
        expect(error._tag).toBe('ShowHelp')
      }),
    }))

  test('--hand-off with --continue is a usage error', async () =>
    EffectTest.run({
      layer: layerWith([]),
      effect: Effect.gen(function* () {
        const error = yield* operator({
          url: 'http://127.0.0.1:9',
          argv: ['--steps', 'fetch', '--hand-off', '--continue', 'run-1'],
        }).pipe(Effect.flip)
        expect(error._tag).toBe('ShowHelp')
      }),
    }))
})
