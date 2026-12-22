import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Effect, Option, Schema} from 'effect'
import {Command} from 'effect/cli'

import {EffectTest} from '../../lib/effect-test.ts'
import {DomainSpecificAgents} from '../domain-specific-agents/main.ts'
import {Workflow} from './main.ts'

interface Seen {
  readonly records: string
  readonly steps: readonly string[]
  readonly shard: string
  readonly modelSource: string
}

/**
 * A Command with only the runner flags, which notes the settings its handler
 * runs with.
 */
function probe(seen: Seen[]) {
  return Command.make(
    'probe',
    Workflow.runnerFlags(Schema.Struct({})),
    config =>
      Effect.gen(function* () {
        const shard = yield* Workflow.Shard
        const records = yield* Workflow.Records
        const steps = yield* Workflow.Steps
        seen.push({
          records,
          steps: Option.getOrElse(steps, () => []),
          shard: `${shard.index}/${shard.count}`,
          modelSource: yield* DomainSpecificAgents.ModelSource,
        })
      }).pipe(Workflow.withRunner(config))
  ).pipe(
    Command.validate(config =>
      Workflow.checkRunner({runner: config, workflowFlags: []})
    )
  )
}

interface RunInput {
  readonly argv: readonly string[]
  readonly environment: Readonly<Record<string, string>>
}

/**
 * The settings `probe <argv>` ran with in an environment of only the variables
 * given, or the message it failed with.
 */
async function runIn(input: RunInput) {
  const seen: Seen[] = []
  const failed = await EffectTest.run({
    layer: BunServices.layer,
    effect: Command.runWith(probe(seen), {version: 'test'})(input.argv).pipe(
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromUnknown(input.environment)
      ),
      Effect.as(''),
      Effect.catch(error =>
        Effect.succeed(
          'errors' in error
            ? error.errors.map(({message}) => message).join('\n')
            : error._tag
        )
      )
    ),
  })
  return {seen, failed}
}

/** The settings `probe <argv>` ran with, or the message it failed with. */
async function run(argv: readonly string[]) {
  return runIn({argv, environment: {}})
}

describe('Workflow runner flags', () => {
  test('hand --records, --steps and --shard to the run as its settings', async () => {
    const {seen} = await run([
      '--records',
      'strict',
      '--steps',
      'judge,apply',
      '--shard',
      '2/3',
    ])

    expect(seen).toEqual([
      {
        records: 'strict',
        steps: ['judge', 'apply'],
        shard: '2/3',
        modelSource: 'subscription',
      },
    ])
  })

  test('bill a local run to the subscription and a ci run to the API key', async () => {
    const local = await run([])
    const ci = await run(['--profile', 'ci'])

    expect(local.seen.map(({modelSource}) => modelSource)).toEqual([
      'subscription',
    ])
    expect(ci.seen.map(({modelSource}) => modelSource)).toEqual(['api-key'])
  })

  test('take --model-source over the Profile, and OPERATOR_MODEL_SOURCE when it is left out', async () => {
    const flagged = await run([
      '--profile',
      'ci',
      '--model-source',
      'subscription',
    ])
    const fromEnvironment = await runIn({
      argv: [],
      environment: {OPERATOR_MODEL_SOURCE: 'api-key'},
    })

    expect(flagged.seen.map(({modelSource}) => modelSource)).toEqual([
      'subscription',
    ])
    expect(fromEnvironment.seen.map(({modelSource}) => modelSource)).toEqual([
      'api-key',
    ])
  })

  test('run as shard 1 of 1 with no --shard', async () => {
    const {seen} = await run([])

    expect(seen.map(({shard}) => shard)).toEqual(['1/1'])
  })

  test('fail on --continue with --records fresh, which would run the finished Steps again', async () => {
    const {seen, failed} = await run(['--continue', 'r1', '--records', 'fresh'])

    expect(failed).toContain('--records fresh')
    expect(seen).toEqual([])
  })

  test.each(['resume', 'strict'])(
    'take --continue with --records %s',
    async records => {
      const {seen, failed} = await run([
        '--continue',
        'r1',
        '--records',
        records,
      ])

      expect({failed, records: seen.map(found => found.records)}).toEqual({
        failed: '',
        records: [records],
      })
    }
  )
})
