import {Effect, Schema} from 'effect'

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

export interface PipedChild {
  readonly stdout: ReadableStream<Uint8Array>
  readonly stderr: ReadableStream<Uint8Array>
  readonly exited: Promise<number>
  readonly exitCode: number | null
}

interface WithChildInput<A, E, R> extends RunInput {
  readonly processGroup?: boolean
  readonly consume: (child: PipedChild) => Effect.Effect<A, E, R>
}

class SpawnFailed extends Schema.TaggedError<SpawnFailed>()(
  'Subprocess.SpawnFailed',
  {cause: Schema.Unknown}
) {}

function environment(input: RunInput) {
  return {...Bun.env, ...input.env}
}

function isSpawnFailure(error: unknown) {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^E[A-Z][A-Z0-9]+$/u.test(error.code)
  )
}

interface GroupSignal {
  readonly pid: number
  readonly signal: 'SIGTERM' | 'SIGKILL'
}

function signalGroup(input: GroupSignal) {
  const {pid, signal} = input
  try {
    return process.kill(-pid, signal)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH')
      return false
    throw error
  }
}

const stopGroup = Effect.fnUntraced(function* (pid: number) {
  if (!signalGroup({pid, signal: 'SIGTERM'})) return
  yield* Effect.sleep('250 millis')
  signalGroup({pid, signal: 'SIGKILL'})
})

const withChild = Effect.fnUntraced(function* <A, E, R>(
  input: WithChildInput<A, E, R>
) {
  const {cmd, cwd, stdin, consume} = input
  const detached = input.processGroup === true && process.platform !== 'win32'
  const child = yield* Effect.acquireRelease(
    Effect.try({
      try: () =>
        Bun.spawn([...cmd], {
          ...(cwd === undefined ? {} : {cwd}),
          env: environment(input),
          stdin:
            stdin === undefined ? 'ignore' : new TextEncoder().encode(stdin),
          stdout: 'pipe',
          stderr: 'pipe',
          detached,
        }),
      catch: error => {
        if (isSpawnFailure(error)) return new SpawnFailed({cause: error})
        throw error
      },
    }),
    spawned =>
      detached
        ? stopGroup(spawned.pid).pipe(
            Effect.andThen(Effect.promise(() => spawned.exited)),
            Effect.timeoutOption('1 second')
          )
        : Effect.promise(() => {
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
  secrets: (input: RunInput) => Redact.diagnosticSecrets(environment(input)),
  run: Effect.fnUntraced(function* (input: RunInput) {
    const [stdout, stderr, exitCode] = yield* withChild({
      ...input,
      consume: child =>
        Effect.promise(() =>
          Promise.all([
            new Response(child.stdout).text(),
            new Response(child.stderr).text(),
            child.exited,
          ])
        ),
    }).pipe(
      Effect.catchTag('Subprocess.SpawnFailed', error =>
        Effect.die(error.cause)
      )
    )
    return {exitCode, stdout, stderr} satisfies RunResult
  }),
}
