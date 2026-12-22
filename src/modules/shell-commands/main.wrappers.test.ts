import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Project} from '../project/main.ts'
import {ShellCommands} from './main.ts'

const layer = ShellCommands.layerNoDeps.pipe(
  Layer.provide(
    Layer.mock(Project, {
      testScripts: () =>
        Effect.succeedSome({
          test: 'bun test --isolate',
          testFile: Option.none(),
        }),
    })
  )
)

type Policy = 'prettier' | 'packageManager' | 'bunTest'

interface DeniedInput {
  readonly policy: Policy
  readonly command: string
}

async function denied(input: DeniedInput) {
  const {policy, command} = input
  const reason = await EffectTest.run({
    layer,
    effect: Effect.gen(function* () {
      const shell = yield* ShellCommands
      if (policy === 'bunTest')
        return yield* shell.bunTest({command, root: '/project'})
      return yield* shell[policy](command)
    }),
  })
  return Option.isSome(reason)
}

describe('a program behind a wrapper or a shell keyword', () => {
  test.each([
    'sudo npm i',
    'sudo -u root npm i',
    'command npm i',
    'exec npm i',
    'nohup npm i',
    'nice -n 5 npm i',
    'timeout 60 npm i',
    'timeout -s KILL 1.5m npm i',
    'env -u FOO npm i',
    'env -i FOO=1 npm i',
    '{ npm i; }',
    'if npm i; then echo done; fi',
    'if true; then npm i; fi',
    'if false; then true; else npm i; fi',
    'if false; then true; elif npm i; then true; fi',
    'for x in 1; do npm i; done',
    'while npm i; do true; done',
    'until npm i; do true; done',
    '! npm i',
    'echo `npm i`',
    'sudo sh -c "npm i"',
  ])('bun-only denies `%s`', async command => {
    expect(await denied({policy: 'packageManager', command})).toBe(true)
  })

  test.each([
    'command -v npm',
    'command -V npm',
    'sudo -u npm ls',
    'env -u npm ls',
    'echo sudo npm',
    'timeout 60 bun install',
    'bun add sudo',
  ])('bun-only allows `%s`', async command => {
    expect(await denied({policy: 'packageManager', command})).toBe(false)
  })

  test.each([
    '{ bun test; }',
    'timeout 60 bun test',
    'sudo bun test',
    'bunx bun test',
    'bun --cwd pkg test',
    'bun --cwd pkg --bail test',
    'if bun test; then echo ok; fi',
    'echo `bun test`',
  ])('bun-run-test denies `%s`', async command => {
    expect(await denied({policy: 'bunTest', command})).toBe(true)
  })

  test.each([
    'bun --cwd test run build',
    'bunx bun run test',
    'timeout 60 bun run test',
    'bun --cwd pkg run test',
  ])('bun-run-test allows `%s`', async command => {
    expect(await denied({policy: 'bunTest', command})).toBe(false)
  })

  test.each([
    'sudo prettier .',
    'timeout 60 npx prettier .',
    '{ prettier .; }',
  ])('block-prettier denies `%s`', async command => {
    expect(await denied({policy: 'prettier', command})).toBe(true)
  })

  test.each(['sudo oxfmt .', 'command -v prettier'])(
    'block-prettier allows `%s`',
    async command => {
      expect(await denied({policy: 'prettier', command})).toBe(false)
    }
  )
})
