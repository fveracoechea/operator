import {afterEach, expect, test} from 'bun:test'
import {ConfigProvider, Effect} from 'effect'
import {TestClock} from 'effect/testing'
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {EffectTest} from '../../src/lib/effect-test.ts'
import {GitHub} from '../../src/modules/github/main.ts'
import {Skills} from '../../src/modules/skills/main.ts'
import {SETTINGS} from './fixture.ts'
import {reviewLedger} from './main.ts'

let folder: string | undefined

afterEach(() => {
  if (folder !== undefined) rmSync(folder, {recursive: true, force: true})
  folder = undefined
})

/**
 * A `gh` that logs the token and arguments of each call and answers with an
 * empty search, first on the PATH the real runner hands each call.
 */
function loggingGh() {
  folder = mkdtempSync(join(tmpdir(), 'review-ledger-gh-'))
  const log = join(folder, 'calls.log')
  const gh = join(folder, 'gh')
  writeFileSync(
    gh,
    [
      '#!/bin/bash',
      `printf '%s|%s %s|%s %s\\n' "$GH_TOKEN" "$1" "$2" "\${@: -2:1}" "\${@: -1}" >> '${log}'`,
      `echo '{"data":{"search":{"issueCount":0,"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":[]}}}'`,
    ].join('\n')
  )
  chmodSync(gh, 0o755)
  return {path: `${folder}:${Bun.env.PATH ?? ''}`, log}
}

test('the real gh runner reads with the read token, and asks GraphQL for the pull requests of the window', async () => {
  const fake = loggingGh()
  await EffectTest.run({
    layer: Skills.layer,
    effect: Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse('2026-11-02T06:35:00Z'))
      const gh = yield* GitHub.Gh
      yield* reviewLedger({publish: false}).pipe(
        Effect.provideService(GitHub.Gh, input =>
          gh({...input, env: {...input.env, PATH: fake.path}})
        ),
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromUnknown(SETTINGS)
        )
      )
    }),
  })
  const [call = ''] = readFileSync(fake.log, 'utf8').trimEnd().split('\n')
  expect(call.split('|')).toEqual([
    'read-token',
    'api graphql',
    '-F q=repo:terzo-ai/cerebro is:pr updated:>=2026-10-05',
  ])
})
