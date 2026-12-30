import type {Sha} from '../git/main.ts'
import type {Snapshot} from '../review-target/main.ts'
import type {MutationRun, Settings} from './schemas.ts'
import type {StepsInput} from './steps.ts'

import {Effect, Function} from 'effect'

import {Subprocess} from '../../lib/subprocess.ts'
import {Workflow} from '../workflow/main.ts'
import {MutationIncomplete} from './errors.ts'
import {mutationRun} from './mutation.ts'
import {Mutation, MutationShard, MutationTimings} from './schemas.ts'

/**
 * What the `mutation-timings` Step reads the cached timings for, so every
 * shard of a run deals from the same ones; a project that leaves mutation
 * testing off gets no run.
 */
export interface MutationRunStepInput {
  readonly snapshot: Snapshot
  readonly settings: Settings
  readonly since: Sha
}

/**
 * The run whose `mutation-shard` Steps run: this process's first, and the
 * others only replay; a shard that stopped early records what it had found, so
 * a later CI job still reports its survivors, and one that could not run
 * writes no record, so a rerun runs it again and a later CI job counts it as
 * not completed.
 */
export interface MutationShardsStepInput {
  readonly head: Sha
  readonly run: MutationRun
  readonly root: string
}

/** The shards the `mutation` Step merges, whose timings the next run deals by. */
export interface MutationStepInput {
  readonly run: MutationRun
  readonly shards: readonly MutationShard[]
}

interface InstallInput {
  readonly root: string
  readonly command: string
}

/** Installs into a head worktree, since a replayed gate leaves a new one bare. */
const install = Effect.fn('Review.mutationInstall')(function* (
  input: InstallInput
) {
  const {root, command} = input
  const {exitCode} = yield* Subprocess.run({
    cmd: ['bash', '-c', command],
    cwd: root,
  })
  if (exitCode !== 0)
    return yield* new MutationIncomplete({
      reason: `mutation-install exited ${exitCode}`,
    })
  return undefined
})

export function mutationSteps(input: StepsInput) {
  const {review} = input

  const mutationTimings = Effect.fn('Review.mutationTimingsStep')(function* (
    stepInput: MutationRunStepInput
  ) {
    const {snapshot, settings, since} = stepInput
    if (settings['mutation-testing'] !== true) return undefined
    const workflow = yield* Workflow
    const cwd = yield* Workflow.Directory
    const timings = yield* workflow.step(
      {
        name: 'mutation-timings',
        input: {head: snapshot.head},
        success: MutationTimings,
        version: 1,
      },
      review.mutationTimings({cwd})
    )
    return mutationRun({settings, since, base: snapshot.base, timings})
  })

  const mutationShards = Effect.fn('Review.mutationShardSteps')(function* (
    stepInput: MutationShardsStepInput
  ) {
    const {head, run, root} = stepInput
    const workflow = yield* Workflow
    const cwd = yield* Workflow.Directory
    const {index: own, count} = yield* Workflow.Shard
    function shardOf(index: number) {
      return workflow
        .step(
          {
            name: 'mutation-shard',
            input: {head, ...run, index, count},
            success: MutationShard,
            version: 1,
          },
          Effect.gen(function* () {
            if (root !== cwd) yield* install({root, command: run.install})
            return yield* review.mutateShard({
              cwd: root,
              ...run,
              shard: {index, count},
            })
          })
        )
        .pipe(
          index === own
            ? Function.identity
            : Effect.provideService(Workflow.Records, 'strict'),
          Effect.catchTag('Review.MutationIncomplete', ({reason}) =>
            Effect.succeed(MutationShard.cases.Incomplete.make({reason}))
          ),
          Workflow.unrecorded(() =>
            MutationShard.cases.Incomplete.make({reason: 'no-record'})
          ),
          Effect.map(shard => ({index, shard}))
        )
    }
    const indexes = Array.from({length: count}, (_, at) => at + 1)
    const ran = yield* Effect.forEach(
      [own, ...indexes.filter(index => index !== own)],
      shardOf,
      {concurrency: 1}
    )
    return ran.toSorted((a, b) => a.index - b.index).map(r => r.shard)
  })

  const mutation = Effect.fn('Review.mutationStep')(function* (
    stepInput: MutationStepInput
  ) {
    const {run, shards} = stepInput
    const workflow = yield* Workflow
    const cwd = yield* Workflow.Directory
    const merged = yield* workflow.step(
      {name: 'mutation', input: {shards}, success: Mutation, version: 1},
      review.mergeMutation({shards})
    )
    yield* review.saveMutationTimings({cwd, previous: run.timings, shards})
    return {
      ...merged,
      advisory: run.advisory === true,
      selection: run.selection,
    }
  })

  return {
    mutationTimingsStep: mutationTimings,
    mutationShardSteps: mutationShards,
    mutationStep: mutation,
  }
}
