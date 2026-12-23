import type {LineRange} from '../git/main.ts'
import type {Scope} from './schemas.ts'

import {Match} from 'effect'

function rangesOf(ranges: readonly LineRange[]) {
  return ranges
    .map(({start, end}) => (start === end ? `${start}` : `${start}-${end}`))
    .join(', ')
}

/** The prompt that names what Comment Sicko judges in a Scope. */
export function judgePrompt(scope: Scope) {
  return Match.valueTags(scope, {
    Diff: ({files}) =>
      [
        'Judge only the comments on these added or changed lines of the checkout:',
        ...files.map(
          ({path, ranges}) => `- ${path}: lines ${rangesOf(ranges)}`
        ),
      ].join('\n'),
    Sweep: ({paths}) =>
      [
        'Judge every comment in these files of the checkout:',
        ...paths.map(path => `- ${path}`),
      ].join('\n'),
  })
}
