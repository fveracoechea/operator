import type {Selection} from './schemas.ts'
import type {Duration} from 'effect'

import {Effect, Option, Schema} from 'effect'

import {Files} from '../../lib/files.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {Sandbox} from './sandbox.ts'
import {ChildRunJson, StrykerOutcome} from './schemas.ts'

/** One Stryker run: what to mutate, the command that tests it, its workers. */
export interface StrykerRunInput {
  readonly selection: Selection
  readonly root: string
  readonly mutate: readonly string[]
  readonly command: string
  readonly workers: number
  readonly timeout?: Duration.Duration | undefined
}

const CHILD = `${import.meta.dir}/stryker-child.ts`

/**
 * Bun auto-install off, so Stryker's probes for test tools by package name
 * never install them into a project with no node_modules.
 */
const NO_INSTALL = '--no-install'

/**
 * Runs Stryker in a child Bun process rooted at the project, which skips the
 * files it cannot copy and reads its run from a file, since a long list of
 * them does not fit in an argument; an interrupted or timed-out run kills the
 * child.
 */
export const Stryker = {
  run: Effect.fn('MutationTesting.stryker')(function* (input: StrykerRunInput) {
    const {root, mutate, command, workers, timeout} = input
    const ignorePatterns = yield* Sandbox.ignores(root)
    const folder = yield* Files.tempFolder
    const out = `${folder}/outcome.json`
    const run = yield* Schema.encodeEffect(ChildRunJson)({
      selection: input.selection,
      mutate,
      command,
      workers,
      ignorePatterns,
      out,
    }).pipe(Effect.orDie)
    const file = `${folder}/run.json`
    yield* Files.writeText({path: file, text: run})
    const spawned = Subprocess.run({
      cmd: [process.execPath, NO_INSTALL, CHILD, file],
      cwd: root,
    })
    const exited = yield* timeout === undefined
      ? Effect.asSome(spawned)
      : Effect.timeoutOption(spawned, timeout)
    if (Option.isNone(exited)) return {_tag: 'TimedOut'} as const
    const outcome = yield* Files.readJson({
      path: out,
      schema: StrykerOutcome,
    }).pipe(Effect.orDie)
    if (Option.isSome(outcome)) return outcome.value
    const {stderr, exitCode} = exited.value
    return StrykerOutcome.cases.Failed.make({
      testsFail: false,
      message:
        stderr.trim() === '' ? `Stryker exited ${exitCode}` : stderr.trim(),
    })
  }, Effect.scoped),
}
