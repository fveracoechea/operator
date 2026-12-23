import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {
  GPT,
  commandLine,
  outcomes,
  patch,
  reasons,
  served,
  texts,
  verdicts,
  write,
} from './fixtures/opencode-calls.ts'
import {EffectTest} from './lib/effect-test.ts'
import {Subprocess} from './lib/subprocess.ts'

describe('the structure check, after a successful edit', () => {
  test('a finding is added after the tool result, which stays intact', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const got = yield* outcomes({
          files: {'src/lib/a.ts': ''},
          calls: [write('src/lib/a.test.ts'), write('src/lib/tests/b.test.ts')],
        })
        const [clean = '', finding = ''] = texts(got)
        expect(verdicts(got)).toEqual(['ran', 'ran'])
        expect(clean).not.toContain('\n\n')
        expect(finding).toStartWith(
          `${clean.replace('src/lib/a.test.ts', 'src/lib/tests/b.test.ts')}\n\nsrc/lib/tests/b.test.ts: test-beside-unit: `
        )
      }),
    }))

  test('the finding is the one the Command gives for the same file', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const {directory, calls} = yield* served({})
        const ran = yield* calls([write('src/styles.css', '.card {\n}\n')])
        const line = yield* commandLine({check: 'structure', directory})
        expect(line).toStartWith('src/styles.css:1: ')
        expect(texts(ran.outcomes)[0]).toEndWith(`\n\n${line}\n`)
      }),
    }))

  test('a patch checks the files it added, and only those', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const got = yield* outcomes({
          model: GPT,
          files: {'src/lib/tests/untouched.test.ts': ''},
          calls: [
            patch(
              '*** Add File: knip.json',
              '+{}',
              '*** Add File: src/lib/tests/added.test.ts',
              '+export {}'
            ),
          ],
        })
        const [text = ''] = texts(got)
        expect(text).toContain('knip.json: tool-excludes-claude: ')
        expect(text).toContain(
          'src/lib/tests/added.test.ts: test-beside-unit: '
        )
        expect(text).not.toContain('untouched.test.ts')
      }),
    }))

  test('an edit whose arguments are not the shape operator supports fails, naming the tool', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const got = yield* outcomes({
          standIns: ['write'],
          calls: [
            {tool: 'write', input: {filePath: 'src/lib/tests/b.test.ts'}},
          ],
        })
        expect(verdicts(got)).toEqual(['failed'])
        expect(reasons(got)).toContain(
          'write arguments are not the shape operator supports: '
        )
      }),
    }))

  test('a disabled structure Policy adds no finding', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const got = yield* outcomes({
          options: {disable: ['structure']},
          calls: [write('src/lib/tests/b.test.ts')],
        })
        expect(verdicts(got)).toEqual(['ran'])
        expect(texts(got)[0]).not.toContain('test-beside-unit')
      }),
    }))

  test('a check that cannot run is logged, and the result stays intact', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const {calls, operatorLogs} = yield* served({
          files: {
            'package.json': '{"operator": {"structure": {"exempt": "x"}}}',
          },
        })
        const ran = yield* calls([write('src/lib/tests/b.test.ts')])
        expect(verdicts(ran.outcomes)).toEqual(['ran'])
        expect(texts(ran.outcomes)[0]).not.toContain('\n\n')
        expect(operatorLogs().map(entry => entry.level)).toEqual(['Warn'])
        expect(operatorLogs()[0]?.message).toStartWith(
          'operator: structure: could not check: '
        )
      }),
    }))

  test('an edit whose arguments are not the shape operator supports fails with both checks disabled too', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const got = yield* outcomes({
          standIns: ['write'],
          options: {disable: ['structure', 'code-style']},
          calls: [
            {tool: 'write', input: {filePath: 'src/lib/tests/b.test.ts'}},
          ],
        })
        expect(verdicts(got)).toEqual(['failed'])
        expect(reasons(got)).toContain(
          'write arguments are not the shape operator supports: '
        )
      }),
    }))

  test('a check that dies of a defect is logged, and the edit does not fail', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const {directory, calls, operatorLogs} = yield* served({
          files: {'package.json': '{}'},
          options: {disable: ['code-style']},
        })
        yield* Subprocess.run({
          cmd: ['chmod', '000', 'package.json'],
          cwd: directory,
        })
        const ran = yield* calls([write('src/lib/tests/b.test.ts')])
        expect(verdicts(ran.outcomes)).toEqual(['ran'])
        expect(texts(ran.outcomes)[0]).not.toContain('\n\n')
        expect(operatorLogs().map(entry => entry.level)).toEqual(['Warn'])
        expect(operatorLogs()[0]?.message).toStartWith(
          'operator: structure: could not check: '
        )
      }),
    }))
})

describe('the code-style check, after a successful edit', () => {
  test('the finding is the one the Command gives for the same file', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const {directory, calls} = yield* served({
          files: {'CODE_STYLE.md': '# Code style\n'},
        })
        const ran = yield* calls([
          write('docs/code-style/a.md', 'Load `/nope`.\n'),
        ])
        const line = yield* commandLine({check: 'code-style', directory})
        expect(line).toStartWith('docs/code-style/a.md:1: skill-exists: ')
        expect(texts(ran.outcomes)[0]).toEndWith(`\n\n${line}\n`)
      }),
    }))

  test('a finding in the router is added to the tool result, and a disabled code-style adds none', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const on = yield* outcomes({
          calls: [write('CODE_STYLE.md', 'Load `/nope`.\n')],
        })
        const off = yield* outcomes({
          options: {disable: ['code-style']},
          calls: [write('CODE_STYLE.md', 'Load `/nope`.\n')],
        })
        expect(texts(on)[0]).toContain('\n\nCODE_STYLE.md:1: skill-exists: ')
        expect(texts(off)[0]).not.toContain('skill-exists')
      }),
    }))
})
