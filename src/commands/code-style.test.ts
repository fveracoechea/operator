import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Runtime} from 'effect'
import {TestConsole} from 'effect/testing'

import {project, run, stdout} from '../fixtures/check-command.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {CodeStyle} from '../modules/code-style/main.ts'
import {codeStyle} from './code-style.ts'

const layer = Layer.mergeAll(CodeStyle.layer, BunServices.layer)

const SKILL = '---\nname: x\n---\n'

function operator(argv: readonly string[]) {
  return run({command: codeStyle, argv})
}

describe('operator code-style', () => {
  test('a clean project prints one line, and succeeds', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          'CODE_STYLE.md': 'Load `/deep-modules`.\n',
          '.claude/skills/deep-modules/SKILL.md': SKILL,
        })
        yield* operator(['--project', root])
        const text = yield* stdout()
        expect(text).toBe('code-style: no findings.\n')
      }),
    }))

  test('each finding is one line naming the file and the rule, and the run exits 2', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          'CODE_STYLE.md': 'Load `/nope`.\n',
          '.claude/skills/deep-modules/SKILL.md': SKILL,
        })
        const error = yield* operator(['--project', root]).pipe(Effect.flip)
        const text = yield* stdout()
        const lines = text.split('\n')
        expect(Runtime.getErrorExitCode(error)).toBe(2)
        expect(lines[0]).toStartWith('CODE_STYLE.md: skill-linked: ')
        expect(lines[1]).toStartWith('CODE_STYLE.md:1: skill-exists: ')
        expect(text).toEndWith('\n\ncode-style: 2 findings.\n')
        expect(/^[\u0020-\u007E\n]*$/u.test(text)).toBe(true)
      }),
    }))

  test('the flags override the package.json settings, and --ignore splits on commas', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          'package.json':
            '{"operator": {"codeStyle": {"router": "none.md", "topics": "none"}}}',
          'docs/STYLE.md': '# Style\n',
          'docs/style/a.md': 'Load `/nope`.\n',
          '.claude/skills/deep-modules/SKILL.md': SKILL,
          '.claude/skills/pr/SKILL.md': SKILL,
        })
        yield* operator([
          '--project',
          root,
          '--router',
          'docs/STYLE.md',
          '--topics',
          'docs/style',
          '--ignore',
          'deep-modules, pr',
        ]).pipe(Effect.flip)
        const text = yield* stdout()
        expect(text).toStartWith('docs/style/a.md:1: skill-exists: ')
        expect(text).toEndWith('\n\ncode-style: 1 finding.\n')
      }),
    }))

  test('bad settings in package.json exit 3, name the field and print no report', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          'package.json': '{"operator": {"codeStyle": {"ignore": "x"}}}',
        })
        const error = yield* operator(['--project', root]).pipe(Effect.flip)
        const errors = yield* TestConsole.errorLines
        expect(Runtime.getErrorExitCode(error)).toBe(3)
        const lines = yield* TestConsole.logLines
        expect(lines).toEqual([])
        expect(errors.join('\n')).toContain(
          'The operator.codeStyle settings are not valid: Expected array'
        )
      }),
    }))
})
