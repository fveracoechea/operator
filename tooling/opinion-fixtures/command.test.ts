import type {RunInput} from '../../src/modules/agent-host/main.ts'
import type {ReportSchema} from '../../src/modules/domain-specific-agents/main.ts'

import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Logger, Option, Schema} from 'effect'
import {Command} from 'effect/cli'
import {TestConsole} from 'effect/testing'

import {EffectTest} from '../../src/lib/effect-test.ts'
import {Files} from '../../src/lib/files.ts'
import {GitTest} from '../../src/lib/git-test.ts'
import {AgentHost} from '../../src/modules/agent-host/main.ts'
import {CommentSicko} from '../../src/modules/comment-sicko/main.ts'
import {DomainSpecificAgents} from '../../src/modules/domain-specific-agents/main.ts'
import {Git} from '../../src/modules/git/main.ts'
import {GitHub} from '../../src/modules/github/main.ts'
import {MutationTesting} from '../../src/modules/mutation-testing/main.ts'
import {ReviewTarget} from '../../src/modules/review-target/main.ts'
import {Review} from '../../src/modules/review/main.ts'
import {Skills} from '../../src/modules/skills/main.ts'
import {Workflow} from '../../src/modules/workflow/main.ts'
import {opinionFixtures} from './command.ts'
import {OpinionFixtures} from './opinion-fixtures.ts'

/** A host with no model whose every Reviewer reports no finding. */
function quietHost(sessions: RunInput<ReportSchema>[]) {
  return Layer.mock(AgentHost, {
    run: run =>
      Effect.gen(function* () {
        sessions.push(run)
        return yield* Schema.decodeUnknownEffect(run.report)({
          findings: [],
        }).pipe(Effect.orDie)
      }),
  })
}

const layer = Layer.mergeAll(
  Workflow.layer,
  Skills.layer,
  DomainSpecificAgents.layer({agents: Review.agents}),
  BunServices.layer
).pipe(Layer.provideMerge(Git.layer))

interface FixturesInput {
  readonly cwd: string
  readonly argv: readonly string[]
  readonly sessions: RunInput<ReportSchema>[]
}

/** `bun run tooling/opinion-fixtures/main.ts <argv>` with a quiet host. */
const fixtures = Effect.fn('OpinionFixturesCommandTest.fixtures')(function* (
  input: FixturesInput
) {
  const {cwd, argv, sessions} = input
  yield* Command.runWith(opinionFixtures, {version: 'test'})(argv).pipe(
    Effect.provideService(Workflow.Directory, cwd),
    Effect.provideService(
      OpinionFixtures.ReviewLayer,
      Review.layerNoDeps.pipe(
        Layer.provide(CommentSicko.layerNoDeps),
        Layer.provide([
          quietHost(sessions),
          ReviewTarget.layer,
          Git.layer,
          Layer.mock(GitHub, {}),
          MutationTesting.layerTest({}),
        ])
      )
    ),
    Effect.provideService(Logger.LogToStderr, true)
  )
})

/** The error the command fails with, as text. */
const failure = Effect.fn('OpinionFixturesCommandTest.failure')(function* (
  input: FixturesInput
) {
  const error = yield* fixtures(input).pipe(Effect.flip)
  return 'errors' in error
    ? error.errors.map(({message}) => message).join('\n')
    : error.message
})

const directory = GitTest.repo([
  "printf 'operator\\n' > README.md",
  'git add -A',
  'git commit -q -m init',
])

describe('opinion-fixtures', () => {
  test('--samples runs each sample of the listed fixtures, prints the rate of each, and passes at the bar', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* directory
        const sessions: RunInput<ReportSchema>[] = []
        yield* fixtures({
          cwd,
          sessions,
          argv: [
            '--fixtures',
            'performance:pass,correctness:pass',
            '--samples',
            '5',
            '--run-id',
            'local',
          ],
        })
        const lines = yield* TestConsole.logLines
        expect(sessions).toHaveLength(10)
        expect(lines).toEqual([
          [
            '## Opinion fixtures',
            '',
            'Every fixture passed, each hitting at least 80% of its 5 samples.',
            '',
            '| Fixture | Opinion | Hits | Result |',
            '| --- | --- | --- | --- |',
            "| correctness:pass | Render dates on the viewer's clock and zone | 5 of 5 | passed |",
            '| performance:pass | Refetch a rare event on window focus, not by polling | 5 of 5 | passed |',
            '',
          ].join('\n'),
          `Run folder: ${cwd}/.operator/runs/local`,
        ])
      }),
    }))

  test('runs every fixture with two attempts when no flag is given, and fails on each miss', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* directory
        const sessions: RunInput<ReportSchema>[] = []
        const message = yield* failure({
          cwd,
          sessions,
          argv: ['--run-id', 'ci'],
        })
        const input = yield* Files.readText(
          `${cwd}/.operator/runs/ci/input.json`
        )
        expect(message).toBe('5 of 10 fixtures failed.')
        expect(sessions).toHaveLength(15)
        expect(JSON.parse(Option.getOrThrow(input))).toEqual({
          fixtures: [
            'correctness:flag',
            'correctness:pass',
            'frontend-quality:flag',
            'frontend-quality:pass',
            'architecture:flag',
            'architecture:pass',
            'performance:flag',
            'performance:pass',
            'accessibility:flag',
            'accessibility:pass',
          ],
          mode: {_tag: 'Attempts', count: 2},
        })
      }),
    }))

  test('fails on --samples with no --fixtures list', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* directory
        const message = yield* failure({
          cwd,
          sessions: [],
          argv: ['--samples', '5'],
        })
        expect(message).toBe(
          '--samples measures the fixtures you name, so it needs a --fixtures list.'
        )
      }),
    }))

  test.each([[''], [','], [' , ']])(
    'fails on --samples with a --fixtures list of %j, which names no fixture',
    async list =>
      EffectTest.run({
        layer,
        effect: Effect.gen(function* () {
          const cwd = yield* directory
          const sessions: RunInput<ReportSchema>[] = []
          const message = yield* failure({
            cwd,
            sessions,
            argv: ['--fixtures', list, '--samples', '5'],
          })
          expect(message).toBe(
            '--samples measures the fixtures you name, so it needs a --fixtures list.'
          )
          expect(sessions).toHaveLength(0)
        }),
      })
  )

  test('fails on a --fixtures list that names no fixture, and runs none', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* directory
        const sessions: RunInput<ReportSchema>[] = []
        const message = yield* failure({
          cwd,
          sessions,
          argv: ['--fixtures', ','],
        })
        expect(message).toBe(
          '--fixtures names no fixture. The fixtures are correctness:flag, correctness:pass, frontend-quality:flag, frontend-quality:pass, architecture:flag, architecture:pass, performance:flag, performance:pass, accessibility:flag, accessibility:pass.'
        )
        expect(sessions).toHaveLength(0)
      }),
    }))

  test('fails on a name that is no fixture, and lists the fixtures', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* directory
        const message = yield* failure({
          cwd,
          sessions: [],
          argv: ['--fixtures', 'testing:flag'],
        })
        expect(message).toBe(
          'testing:flag names no fixture. The fixtures are correctness:flag, correctness:pass, frontend-quality:flag, frontend-quality:pass, architecture:flag, architecture:pass, performance:flag, performance:pass, accessibility:flag, accessibility:pass.'
        )
      }),
    }))
})
