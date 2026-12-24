import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {PackageRoot} from '../../lib/package-root.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {FormatResult, Formatting} from './main.ts'

/** A project with operator's oxfmt and its shared config installed. */
const installed = Effect.gen(function* () {
  const root = yield* Files.tempFolder
  yield* Subprocess.run({
    cmd: ['ln', '-s', `${PackageRoot.path}/node_modules`, 'node_modules'],
    cwd: root,
  })
  yield* Files.copy({
    from: `${PackageRoot.path}/src/oxfmt.ts`,
    to: `${root}/src/oxfmt.ts`,
  })
  yield* Files.writeText({
    path: `${root}/oxfmt.config.ts`,
    text: "export {oxfmtConfig as default} from './src/oxfmt.ts'\n",
  })
  yield* Files.writeText({
    path: `${root}/package.json`,
    text: '{"type": "module"}\n',
  })
  return root
})

interface Formatted {
  readonly root: string
  readonly results: readonly FormatResult[]
  readonly text: Option.Option<string>
}

interface FormatCase {
  readonly path: string
  readonly text: string
  readonly bunfig?: string
}

async function formatted(input: FormatCase): Promise<Formatted> {
  const {path, text, bunfig} = input
  return EffectTest.run({
    layer: Formatting.layer,
    effect: Effect.gen(function* () {
      const root = yield* installed
      if (bunfig !== undefined)
        yield* Files.writeText({path: `${root}/bunfig.toml`, text: bunfig})
      yield* Files.writeText({path: `${root}/${path}`, text})
      const formatting = yield* Formatting
      const results = yield* formatting.format({root, paths: [path]})
      const after = yield* Files.readText(`${root}/${path}`)
      return {root, results, text: after}
    }),
  })
}

test('Formatting.format uses Bun when bunfig opts in, even with Oxfmt installed', async () => {
  const {results, text} = await formatted({
    path: 'a.ts',
    text: 'export const x={y:1}\n',
    bunfig: '[fmt]\nbracketSpacing = true\nsemi = true\n',
  })
  expect({results, text}).toEqual({
    results: [],
    text: Option.some('export const x = { y: 1 };\n'),
  })
})

describe('Formatting.format, with oxfmt installed', () => {
  test("rewrites the edited file in the project's style", async () => {
    const {results, text} = await formatted({
      path: 'a.ts',
      text: 'const  a = { b: 1 };\nexport { a };\n',
    })
    expect({results, text}).toEqual({
      results: [],
      text: Option.some('const a = {b: 1}\nexport {a}\n'),
    })
  })

  test("fails a file oxfmt cannot parse, with oxfmt's diagnostic", async () => {
    const {root, results} = await formatted({
      path: 'broken.ts',
      text: 'const = \n',
    })
    expect(results).toHaveLength(1)
    const [result] = results
    expect(result?._tag).toBe('Failed')
    expect(result?.message).toStartWith(
      `oxfmt could not format ${root}/broken.ts:\n`
    )
    expect(result?.message).toContain('Unexpected token')
  })

  test('leaves a file the project config ignores alone', async () => {
    const {results, text} = await formatted({
      path: '.claude/settings.json',
      text: '{ "a":1 }\n',
    })
    expect({results, text}).toEqual({
      results: [],
      text: Option.some('{ "a":1 }\n'),
    })
  })
})

/** A project whose oxfmt only logs how it was run, one line per run. */
const logging = Effect.gen(function* () {
  const root = yield* Files.tempFolder
  yield* Files.writeText({
    path: `${root}/node_modules/.bin/oxfmt`,
    text: "#!/usr/bin/env node\nrequire('node:fs').appendFileSync('runs.log', [typeof Bun, process.cwd(), ...process.argv.slice(2)].join(' ') + '\\n')\n",
  })
  return root
})

describe('Formatting.format, how it runs oxfmt', () => {
  test('runs the project oxfmt under Bun from the project root, once per file', async () =>
    EffectTest.run({
      layer: Formatting.layer,
      effect: Effect.gen(function* () {
        const root = yield* logging
        const real = yield* Subprocess.run({cmd: ['pwd', '-P'], cwd: root})
        const formatting = yield* Formatting
        const results = yield* formatting.format({
          root,
          paths: ['a.ts', `${root}/a.ts`, './a.ts'],
        })
        const runs = yield* Files.readText(`${root}/runs.log`)
        expect({results, runs}).toEqual({
          results: [],
          runs: Option.some(
            `object ${real.stdout.trim()} --no-error-on-unmatched-pattern ${root}/a.ts\n`
          ),
        })
      }),
    }))

  test('skips once when the project has no oxfmt', async () =>
    EffectTest.run({
      layer: Formatting.layer,
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        const formatting = yield* Formatting
        const results = yield* formatting.format({
          root,
          paths: ['a.ts', 'b.ts'],
        })
        expect(results).toEqual([
          FormatResult.cases.Skipped.make({
            message: `no node_modules/.bin/oxfmt under ${root}, skipping`,
          }),
        ])
      }),
    }))

  test('does nothing for an edit with no paths', async () =>
    EffectTest.run({
      layer: Formatting.layer,
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        const formatting = yield* Formatting
        const results = yield* formatting.format({root, paths: []})
        expect(results).toEqual([])
      }),
    }))

  test('fails a file whose oxfmt cannot start, and still runs the others', async () =>
    EffectTest.run({
      layer: Formatting.layer,
      effect: Effect.gen(function* () {
        const root = yield* logging
        const formatting = yield* Formatting
        const tooLong = 'a'.repeat(3_000_000)
        const results = yield* formatting.format({
          root,
          paths: [tooLong, 'b.ts'],
        })
        const runs = yield* Files.readText(`${root}/runs.log`)
        expect(results).toHaveLength(1)
        expect(results[0]?._tag).toBe('Failed')
        expect(results[0]?.message).toStartWith(
          `oxfmt could not format ${root}/aaa`
        )
        expect(results[0]?.message.slice(-200)).toContain('E2BIG')
        expect(Option.getOrElse(runs, () => '')).toEndWith(`${root}/b.ts\n`)
      }),
    }))
})
