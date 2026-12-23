import type {FormattingShape} from './main.ts'

import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {FormatResult} from './schemas.ts'

/** The files one edit left behind, relative to `root` or absolute. */
export interface FormatInput {
  readonly root: string
  readonly paths: readonly string[]
}

interface RunInput {
  readonly oxfmt: string
  readonly root: string
  readonly file: string
}

/**
 * Runs the bin with Bun, never through its Node shebang, since Node cannot load
 * the shared TypeScript config from `node_modules`, and a run that cannot start
 * fails its file like a run oxfmt refused.
 *
 * @see docs/adr/0011-operator-is-typescript-and-its-tools-run-under-bun.md
 */
const formatOne = Effect.fnUntraced(function* (input: RunInput) {
  const {oxfmt, root, file} = input
  const ran = yield* Subprocess.run({
    cmd: [process.execPath, oxfmt, '--no-error-on-unmatched-pattern', file],
    cwd: root,
  }).pipe(
    Effect.catchDefect(defect =>
      Effect.succeed({exitCode: 1, stdout: '', stderr: String(defect)})
    )
  )
  if (ran.exitCode === 0) return Option.none<FormatResult>()
  return Option.some(
    FormatResult.cases.Failed.make({
      message: `oxfmt could not format ${file}:\n${(ran.stderr + ran.stdout).trim()}`,
    })
  )
})

export const make = Effect.sync(() => {
  const format = Effect.fn('Formatting.format')(function* (input: FormatInput) {
    const {root, paths} = input
    const files = [...new Set(paths.map(path => Files.resolve({root, path})))]
    if (files.length === 0) return []
    const oxfmt = `${root}/node_modules/.bin/oxfmt`
    if (!(yield* Files.exists(oxfmt)))
      return [
        FormatResult.cases.Skipped.make({
          message: `no node_modules/.bin/oxfmt under ${root}, skipping`,
        }),
      ]
    const results = yield* Effect.forEach(
      files,
      file => formatOne({oxfmt, root, file}),
      {concurrency: 'unbounded'}
    )
    return results.flatMap(result => Option.toArray(result))
  })

  return {format} satisfies FormattingShape
})
