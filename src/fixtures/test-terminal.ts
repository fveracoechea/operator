/* oxlint-disable effecttsgo/unstable-api-usage -- effect/Terminal is unstable as effect/cli is, and operator pins effect exactly */

import type {Cause} from 'effect'

import {Effect, Layer, Option, Queue, Terminal} from 'effect'

interface ScriptedTerminal extends Terminal.Terminal {
  readonly enqueue: (
    inputs: readonly Terminal.UserInput[]
  ) => Effect.Effect<void>
  readonly output: Effect.Effect<readonly string[]>
}

const COLUMNS = 80
const ROWS = 24

function isQuitKey(input: Terminal.UserInput) {
  const {key} = input
  return (
    key.name === 'escape' ||
    (key.ctrl && (key.name === 'c' || key.name === 'd'))
  )
}

function keyInput(name: string): Terminal.UserInput {
  return {
    input: Array.from(name).length === 1 ? Option.some(name) : Option.none(),
    key: {name, ctrl: false, meta: false, shift: false},
  }
}

function textInput(char: string) {
  if (char === '\n') return keyInput('enter')
  if (char === '\r') return keyInput('return')
  return keyInput(char)
}

function make() {
  return Effect.sync((): ScriptedTerminal => {
    let script: Terminal.UserInput[] = []
    const readers = new Set<Queue.Queue<Terminal.UserInput, Cause.Done>>()
    const output: string[] = []

    function deliver() {
      for (const reader of readers) {
        const quit = script.findIndex(input => isQuitKey(input))
        Queue.offerAllUnsafe(
          reader,
          script.splice(0, quit === -1 ? script.length : quit + 1)
        )
        Queue.endUnsafe(reader)
        readers.delete(reader)
      }
    }

    const readInput = Effect.acquireRelease(
      Effect.tap(Queue.make<Terminal.UserInput, Cause.Done>(), reader =>
        Effect.sync(() => {
          readers.add(reader)
          deliver()
        })
      ),
      reader =>
        Effect.map(Queue.clear(reader), unread => {
          readers.delete(reader)
          Queue.endUnsafe(reader)
          script = [...unread, ...script]
          deliver()
        })
    )

    const readLine = Effect.scoped(
      Effect.gen(function* () {
        const reader = yield* readInput
        let line = ''
        while (true) {
          const input = yield* Effect.option(Queue.take(reader))
          if (Option.isNone(input))
            return line.length > 0 ? line : yield* new Terminal.QuitError({})
          if (isQuitKey(input.value)) return yield* new Terminal.QuitError({})
          const {key} = input.value
          if (key.name === 'enter' || key.name === 'return') return line
          if (Option.isSome(input.value.input)) line += input.value.input.value
        }
      })
    )

    const terminal = Terminal.make({
      columns: Effect.succeed(COLUMNS),
      rows: Effect.succeed(ROWS),
      size: Effect.acquireRelease(
        Effect.tap(Queue.make<Terminal.Size, Cause.Done>(), queue =>
          Queue.offer(queue, {columns: COLUMNS, rows: ROWS})
        ),
        Queue.end
      ),
      readInput,
      readLine,
      display: text =>
        Effect.sync(() => {
          output.push(text)
        }),
    })

    return Object.assign(terminal, {
      enqueue: (inputs: readonly Terminal.UserInput[]) =>
        Effect.sync(() => {
          script = [...script, ...inputs]
          deliver()
        }),
      output: Effect.sync(() => [...output]),
    })
  })
}

function isScripted(terminal: Terminal.Terminal): terminal is ScriptedTerminal {
  return 'enqueue' in terminal
}

function scripted() {
  return Effect.filterOrElse(Terminal.Terminal, isScripted, () =>
    Effect.die(new Error('TestTerminal.layer() provides no Terminal here'))
  )
}

/**
 * Stands in for `effect/testing`'s `TestTerminal`, which Effect ships only from
 * 4.2, above the Effect version OpenCode pins.
 *
 * @see docs/adr/0019-effect-coordinates-and-bun-does-the-low-level-work.md
 */
export const TestTerminal = {
  layer: () => Layer.effect(Terminal.Terminal, make()),
  inputKey: (name: string) =>
    Effect.flatMap(scripted(), terminal => terminal.enqueue([keyInput(name)])),
  inputText: (text: string) =>
    Effect.flatMap(scripted(), terminal =>
      terminal.enqueue(Array.from(text, textInput))
    ),
  output: Effect.flatMap(scripted(), terminal => terminal.output),
}
