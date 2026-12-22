import type {Context} from '@oxlint/plugins'

import {Schema} from 'effect'
import {relative, resolve, sep} from 'node:path'

/** The linted file, relative to the project root, with `/` separators. */
export function projectPath(context: Context) {
  return relative(context.cwd, resolve(context.cwd, context.filename))
    .split(sep)
    .join('/')
}

/** Whether the linted file matches one of the project's globs. */
export function isListed(context: Context, globs: readonly string[]) {
  const path = projectPath(context)
  return globs.some(glob => new Bun.Glob(glob).match(path))
}

/**
 * A rule's first option with its defaults, which throws on a bad option, so a
 * typo in a project's config fails the lint run instead of turning a rule off.
 */
export function optionsOf<Options extends Schema.Decoder<unknown>>(
  context: Context,
  schema: Options
): Options['Type'] {
  return Schema.decodeSync(schema)(context.options[0] ?? {})
}
