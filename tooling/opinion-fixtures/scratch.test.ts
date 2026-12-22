import type {ReviewerId} from '../../src/modules/review/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {EffectTest} from '../../src/lib/effect-test.ts'
import {Files} from '../../src/lib/files.ts'
import {GitTest} from '../../src/lib/git-test.ts'
import {PackageRoot} from '../../src/lib/package-root.ts'
import {Scratch} from './scratch.ts'

const FLAGGED: readonly (readonly [ReviewerId, readonly string[]])[] = [
  [
    'review-correctness',
    ['src/modules/orders/$load-order-receipt.ts', 'src/routes/receipt.tsx'],
  ],
  ['review-frontend-quality', ['src/modules/catalog/product-list.tsx']],
  [
    'review-architecture',
    ['src/modules/invoices/index.ts', 'src/routes/invoice-reminder.tsx'],
  ],
  ['review-performance', ['src/modules/reports/daily-totals-query.ts']],
  [
    'review-accessibility',
    ['src/modules/orders/order-status.tsx', 'src/routes/orders.tsx'],
  ],
]

const read = Effect.fn('ScratchTest.read')(function* (path: string) {
  return yield* Files.readText(path).pipe(Effect.flatMap(Effect.fromOption))
})

describe('Scratch.repo', () => {
  test.each(FLAGGED)(
    "builds %s's base from sync-skills, the settings and its base diff, with a head for each diff",
    async (reviewer, flagged) =>
      EffectTest.runLive({
        effect: Effect.gen(function* () {
          const repo = yield* Scratch.repo({reviewer, kinds: ['flag', 'pass']})
          function git(script: string) {
            return GitTest.shell({cwd: repo.cwd, script})
          }
          const skill = yield* read(
            `${PackageRoot.path}/skills/tooling/engineering-opinions/SKILL.md`
          )
          expect(
            yield* git(
              `git show ${repo.base}:.agents/skills/engineering-opinions/SKILL.md`
            )
          ).toBe(skill.trim())
          expect(
            yield* git(`git show ${repo.base}:.github/agent-review.json`)
          ).toBe('{}')
          const top = yield* git(`git ls-tree --name-only ${repo.base}`)
          expect(top.split('\n')).toEqual(
            expect.arrayContaining(['.agents', '.github', 'src'])
          )
          expect(top.split('\n')).not.toContain('.claude')
          expect(
            yield* git(`git diff --name-only ${repo.base} ${repo.heads.flag}`)
          ).toBe(flagged.join('\n'))
          expect(
            yield* git(`git diff --name-only ${repo.base} ${repo.heads.pass}`)
          ).not.toBe('')
        }),
      })
  )

  test('builds only the heads it is asked for', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const repo = yield* Scratch.repo({
          reviewer: 'review-performance',
          kinds: ['pass'],
        })
        expect(Object.keys(repo.heads)).toEqual(['pass'])
      }),
    }))
})
