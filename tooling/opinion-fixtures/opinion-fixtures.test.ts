import type {Mode} from './judge.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {EffectTest} from '../../src/lib/effect-test.ts'
import {Files} from '../../src/lib/files.ts'
import {DomainSpecificAgents} from '../../src/modules/domain-specific-agents/main.ts'
import {OpinionFixturesTest} from './opinion-fixtures-test.ts'

const {layer, directory, runFixtures, fresh, makeHold, TWO_ATTEMPTS} =
  OpinionFixturesTest

describe('OpinionFixtures, two attempts', () => {
  test('a miss gets a second attempt, a hit stops at one, and the report lands in the run folder', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* directory
        const hostInput = fresh({
          'architecture-reviewer': ['incomplete', 'cite'],
          'performance-reviewer': ['cite'],
        })
        const run = yield* runFixtures({
          cwd,
          host: hostInput,
          fixtures: ['architecture:flag', 'performance:flag'],
          mode: TWO_ATTEMPTS,
        })
        expect(run.result.passed).toBe(true)
        expect(
          run.result.fixtures.map(({id, samples}) => [
            id,
            samples.map(({outcome}) => outcome),
          ])
        ).toEqual([
          ['architecture:flag', ['incomplete', 'hit']],
          ['performance:flag', ['hit']],
        ])
        expect(hostInput.sessions.map(({agent}) => agent).toSorted()).toEqual([
          'architecture-reviewer',
          'architecture-reviewer',
          'performance-reviewer',
        ])
        const markdown = yield* Files.readText(`${run.folder}/report.md`)
        expect(Option.isSome(markdown)).toBe(true)
        expect(
          Option.isSome(yield* Files.readText(`${run.folder}/result.json`))
        ).toBe(true)
      }),
    }))

  test('a flag diff that every attempt misses fails the run', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* directory
        const run = yield* runFixtures({
          cwd,
          host: fresh({'performance-reviewer': ['quiet', 'quiet']}),
          fixtures: ['performance:flag'],
          mode: TWO_ATTEMPTS,
        })
        expect(run.result.passed).toBe(false)
        expect(run.result.fixtures[0]?.problems).toEqual([
          'performance:flag missed "Refetch a rare event on window focus, not by polling" on 2 attempts.',
        ])
      }),
    }))

  test('a rerun replays every attempt that finished, and runs only the rest', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* directory
        const fixtures = ['architecture:flag', 'performance:flag']
        const failed = yield* runFixtures({
          cwd,
          host: fresh(
            {
              'architecture-reviewer': ['cite'],
              'performance-reviewer': ['fail'],
            },
            makeHold({release: 'after-host'})
          ),
          fixtures,
          mode: TWO_ATTEMPTS,
        }).pipe(Effect.flip)
        expect(failed._tag).toBe('AgentHost.HostFailed')
        const rerun = fresh({'performance-reviewer': ['cite']})
        const run = yield* runFixtures({
          cwd,
          host: rerun,
          fixtures,
          mode: TWO_ATTEMPTS,
        })
        expect(run.result.passed).toBe(true)
        expect(rerun.sessions.map(({agent}) => agent)).toEqual([
          'performance-reviewer',
        ])
      }),
    }))
})

describe('OpinionFixtures, the Profile', () => {
  test('keys every Reviewer Step by the ci Profile, whatever Profile the caller sets', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* directory
        yield* runFixtures({
          cwd,
          host: fresh({'performance-reviewer': ['cite']}),
          fixtures: ['performance:flag'],
          mode: TWO_ATTEMPTS,
        }).pipe(Effect.provideService(DomainSpecificAgents.Profile, 'local'))
        const records = yield* Files.glob({
          cwd: `${cwd}/.operator/step-records`,
          pattern: '*.json',
        })
        const texts = yield* Effect.forEach(records, record =>
          Files.readText(`${cwd}/.operator/step-records/${record}`)
        )
        expect(
          texts.map(text => JSON.parse(Option.getOrThrow(text)))
        ).toMatchObject([{parts: {input: {agent: {profile: 'ci'}}}}])
      }),
    }))
})

describe('OpinionFixtures, one host per Reviewer', () => {
  test("a Reviewer's flag and pass sessions share one host, which loads the skills of their one base worktree", async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* directory
        const hostInput = fresh({})
        yield* runFixtures({
          cwd,
          host: hostInput,
          fixtures: [
            'architecture:flag',
            'architecture:pass',
            'performance:flag',
            'performance:pass',
          ],
          mode: TWO_ATTEMPTS,
        })
        expect(hostInput.hosts.count).toBe(2)
        for (const agent of ['architecture-reviewer', 'performance-reviewer']) {
          const sessions = hostInput.sessions.filter(s => s.agent === agent)
          const [base] = sessions[0]?.reads ?? []
          expect(new Set(sessions.map(({reads}) => reads.join()))).toEqual(
            new Set([base])
          )
          expect(new Set(sessions.map(({skills}) => skills.join()))).toEqual(
            new Set([`${base}/.agents/skills`])
          )
          expect(sessions.length).toBeGreaterThanOrEqual(2)
        }
      }),
    }))
})

describe('OpinionFixtures, samples', () => {
  test('runs every sample, each with its own Step Record, and reports the rate', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* directory
        const mode: Mode = {_tag: 'Samples', count: 5}
        const first = fresh({
          'performance-reviewer': ['cite', 'cite', 'cite', 'quiet', 'cite'],
        })
        const run = yield* runFixtures({
          cwd,
          host: first,
          fixtures: ['performance:flag'],
          mode,
        })
        expect(first.sessions).toHaveLength(5)
        expect(run.result.fixtures[0]).toMatchObject({
          hits: 4,
          runs: 5,
          passed: true,
        })
        const replay = fresh({})
        const again = yield* runFixtures({
          cwd,
          host: replay,
          fixtures: ['performance:flag'],
          mode,
        })
        expect(replay.sessions).toEqual([])
        expect(again.result.fixtures[0]).toMatchObject({hits: 4, runs: 5})
      }),
    }))
})
