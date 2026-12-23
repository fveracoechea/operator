import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Runtime} from 'effect'
import {TestConsole} from 'effect/testing'

import {project, run, stdout} from '../fixtures/check-command.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Structure} from '../modules/structure/main.ts'
import {structure} from './structure.ts'

const layer = Layer.mergeAll(Structure.layer, BunServices.layer)

function operator(argv: readonly string[]) {
  return run({command: structure, argv})
}

describe('operator structure', () => {
  test('a clean project prints one line, and succeeds', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          'src/lib/a.ts': '',
          'src/lib/a.test.ts': '',
        })
        yield* operator(['--project', root])
        const text = yield* stdout()
        expect(text).toBe('structure: no findings.\n')
      }),
    }))

  test('each finding is one line naming the file and the rule, and the run exits 2', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          'src/lib/tests/a.test.ts': '',
          'src/styles.css': '.card {\n}\n',
        })
        const error = yield* operator(['--project', root]).pipe(Effect.flip)
        const text = yield* stdout()
        const lines = text.split('\n')
        expect(Runtime.getErrorExitCode(error)).toBe(2)
        expect(lines[0]).toStartWith(
          'src/lib/tests/a.test.ts: test-beside-unit: '
        )
        expect(lines[1]).toStartWith(
          'src/styles.css:1: stylesheet-class-reason: '
        )
        expect(text).toEndWith('\n\nstructure: 2 findings.\n')
        expect(/^[\u0020-\u007E\n]*$/u.test(text)).toBe(true)
      }),
    }))

  test('the flags override the package.json settings, and --exempt splits on commas', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          'package.json':
            '{"operator": {"structure": {"stylesheet": "none.css"}}}',
          'app/app.css': '.card {\n}\n',
          'src/routes/-hub/route.test.tsx': '',
          'other/x/y.test.ts': '',
        })
        yield* operator([
          '--project',
          root,
          '--stylesheet',
          'app/app.css',
          '--exempt',
          'src/routes/**, other/**',
        ]).pipe(Effect.flip)
        const text = yield* stdout()
        expect(text).toStartWith('app/app.css:1: stylesheet-class-reason: ')
        expect(text).not.toContain('route.test.tsx')
        expect(text).not.toContain('y.test.ts')
      }),
    }))

  test('bad settings in package.json exit 3, name the field and print no report', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          'package.json': '{"operator": {"structure": {"exempt": "x"}}}',
        })
        const error = yield* operator(['--project', root]).pipe(Effect.flip)
        const errors = yield* TestConsole.errorLines
        expect(Runtime.getErrorExitCode(error)).toBe(3)
        const lines = yield* TestConsole.logLines
        expect(lines).toEqual([])
        expect(errors.join('\n')).toContain(
          'The operator.structure settings are not valid: Expected array'
        )
      }),
    }))

  test('a --project that is not a folder exits 3, names it on stderr and prints no report', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({})
        const error = yield* operator(['--project', `${root}/missing`]).pipe(
          Effect.flip
        )
        const errors = yield* TestConsole.errorLines
        expect(Runtime.getErrorExitCode(error)).toBe(3)
        const lines = yield* TestConsole.logLines
        expect(lines).toEqual([])
        expect(errors.join('\n')).toContain(
          `The project root is not a folder: ${root}/missing`
        )
      }),
    }))
})
