import {Effect} from 'effect'

import {Redact} from './redact.ts'

/**
 * One process to run, which inherits operator's environment plus `env`, less
 * each variable `env` gives as undefined.
 */
export interface RunInput {
  readonly cmd: readonly string[]
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly stdin?: string
}

export interface RunResult {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

interface PipedChild {
  readonly stdout: ReadableStream<Uint8Array>
  readonly stderr: ReadableStream<Uint8Array>
  readonly exited: Promise<number>
}

function environment(input: RunInput) {
  return {...Bun.env, ...input.env}
}

/**
 * Runs a process to its end and returns its exit code as a value, so the
 * caller decides which codes fail; an interrupted run stops the process and
 * returns only once it has ended, so what it cleans up on its way out is done,
 * and kills a process that has not ended 10 seconds after the stop.
 */
const withChild = Effect.fnUntraced(function* <A, E, R>(
  input: RunInput,
  consume: (child: PipedChild) => Effect.Effect<A, E, R>
) {
  const {cmd, cwd, stdin} = input
  const child = yield* Effect.acquireRelease(
    Effect.sync(() =>
      Bun.spawn([...cmd], {
        ...(cwd === undefined ? {} : {cwd}),
        env: environment(input),
        stdin: stdin === undefined ? 'ignore' : new TextEncoder().encode(stdin),
        stdout: 'pipe',
        stderr: 'pipe',
      })
    ),
    spawned =>
      Effect.promise(() => {
        spawned.kill()
        return spawned.exited
      }).pipe(
        Effect.timeout('10 seconds'),
        Effect.catch(() =>
          Effect.promise(() => {
            spawned.kill('SIGKILL')
            return spawned.exited
          })
        )
      )
  )
  return yield* consume(child)
}, Effect.scoped)

export const Subprocess = {
  withChild,
  secrets: (input: RunInput) => Redact.secrets(environment(input)),
  run: Effect.fnUntraced(function* (input: RunInput) {
    const [stdout, stderr, exitCode] = yield* withChild(input, child =>
      Effect.promise(() =>
        Promise.all([
          new Response(child.stdout).text(),
          new Response(child.stderr).text(),
          child.exited,
        ])
      )
    )
    return {exitCode, stdout, stderr} satisfies RunResult
  }),
}
