import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {TestWrite} from '../modules/github/main.ts'
import type {TestUnits} from '../modules/mutation-testing/main.ts'
import type {Scripts, Seed} from './code-review-round.ts'

import {Effect, Layer, Logger} from 'effect'
import {Command} from 'effect/cli'
import {TestConsole} from 'effect/testing'

import {Adr} from '../modules/adr/main.ts'
import {AgentHost} from '../modules/agent-host/main.ts'
import {Oxlint} from '../modules/oxlint/main.ts'
import {Review} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {LISTED, roundLayer, roundOf} from './code-review-round.ts'

interface OperatorInput {
  readonly cwd: string
  readonly argv: readonly string[]
}

interface Recorded {
  readonly calls: RunInput<ReportSchema>[]
  readonly writes: TestWrite[]
  readonly scripts?: Scripts
  readonly seed: Seed
  readonly mutation?: TestUnits
}

/**
 * The code-review services on pull request 7 by a listed author, whose head
 * the seed sets once the clone exists.
 */
export function layerFor(recorded: Recorded) {
  return Layer.mergeAll(
    Layer.mock(Adr, {}),
    roundLayer({...recorded, author: LISTED}),
    Layer.mock(AgentHost, {}),
    Layer.mock(Oxlint, {}),
    TestConsole.layer
  )
}

export const INPUT = `{"target": {"_tag": "PullRequest", "number": 7}, "round": {"run": 7001, "bot": "${roundOf(7001).bot}", "approval": true, "team": "terzo-ai/frontend"}}`

export const REVIEWERS = Review.roster.map(({id}) => id).join(',')

export const PLAN_STEPS = 'snapshot,gate,pull-state,plan,mutation-timings'

interface JobOptions {
  readonly mutation?: boolean
  readonly shard?: string
  readonly attempt?: number
  readonly admit?: string
}

/**
 * `operator workflow <argv>` run in a folder, and one CI job of the code-review
 * Round with the `ci` Profile and a selection, on the command the test file
 * builds, since only a test file imports a Workflow.
 */
export function ciJobs<const Name extends string, Input, E, R, ContextInput>(
  command: Command.Command<Name, Input, ContextInput, E, R>
) {
  const operator = Effect.fn('CiJobsCommandTest.operator')(function* (
    input: OperatorInput
  ) {
    const {cwd, argv} = input
    yield* Command.runWith(command, {version: 'test'})(argv).pipe(
      Effect.provideService(Workflow.Directory, cwd),
      Effect.provideService(Logger.LogToStderr, true)
    )
  })
  function job(
    cwd: string,
    name: string,
    steps: string,
    handOff: boolean,
    options: JobOptions = {}
  ) {
    const mutated =
      options.mutation === true
        ? INPUT.replace(/\}$/u, ', "ci": {"mutation-testing": true}}')
        : INPUT
    const input =
      options.attempt === undefined
        ? mutated
        : mutated.replace('true,', `true, "attempt": ${options.attempt},`)
    return operator({
      cwd,
      argv: [
        'code-review',
        '--profile',
        'ci',
        '--input',
        input,
        '--run-id',
        name,
        '--steps',
        steps,
        ...(options.shard === undefined ? [] : ['--shard', options.shard]),
        ...(options.admit === undefined ? [] : ['--admit', options.admit]),
        ...(handOff ? ['--hand-off'] : []),
      ],
    })
  }
  return {operator, job}
}
