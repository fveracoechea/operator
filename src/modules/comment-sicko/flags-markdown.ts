import type {ReshapeFlag} from './schemas.ts'

/** A fence longer than any backtick run in the text, so the text stays whole. */
function fenced(text: string) {
  const runs = [...text.matchAll(/`+/gu)].map(([run]) => run.length)
  const fence = '`'.repeat(Math.max(2, ...runs) + 1)
  return `${fence}\n${text}\n${fence}`
}

function section(flag: ReshapeFlag) {
  return [
    `## \`${flag.symbol}\` in \`${flag.path}\``,
    '',
    `- Kind: ${flag.kind}`,
    `- Reason: ${flag.reason}`,
    '',
    fenced(flag.comment),
  ].join('\n')
}

/**
 * The run folder's `flags.md`: each symbol to reshape so the code says what
 * its comment or suppression said.
 */
export function flagsMarkdown(flags: readonly ReshapeFlag[]) {
  const intro =
    flags.length === 0
      ? 'Comment Sicko flagged no symbol.'
      : 'Reshape each symbol so the code says what the comment or suppression below said.'
  const sections = flags.flatMap(flag => ['', section(flag)])
  return `${['# Reshape Flags', '', intro, ...sections].join('\n')}\n`
}
