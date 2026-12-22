import {join} from 'node:path'

import {Review} from '../src/modules/review/main.ts'
import {repoRoot} from './skill-tree.ts'

/**
 * An opinion topic a Reviewer reads: every opinion in it, or only the opinions
 * whose anchors `only` names.
 */
export type TopicEntry =
  | string
  | {readonly topic: string; readonly only: readonly string[]}

const LINE = /^- `engineering-opinions`(.*)$/mu

const NAME = /`([\w-]+)`/gu

const TOPIC = /`([\w-]+)\.md`/gu

function namesIn(text: string, pattern: RegExp) {
  return [...text.matchAll(pattern)].flatMap(([, name]) =>
    name === undefined ? [] : [name]
  )
}

/** The topics and opinions the agent file's `engineering-opinions` line names. */
export function opinionsOf(text: string): TopicEntry[] {
  const line = LINE.exec(text)?.[1]
  if (line === undefined) return []
  const single = /^, only `([\w-]+)` in `([\w-]+)\.md`/u.exec(line)
  if (single?.[1] !== undefined && single[2] !== undefined)
    return [{topic: single[2], only: [single[1]]}]
  const [whole = '', ...parts] = line.split(/only these (?:opinions|others): /u)
  const every = /every opinion in (.*)/u.exec(whole)?.[1] ?? ''
  const some = parts
    .join('')
    .split('; ')
    .flatMap(part => {
      const match = /^in `([\w-]+)\.md`, (.*)$/u.exec(part)
      if (match?.[1] === undefined || match[2] === undefined) return []
      return [{topic: match[1], only: namesIn(match[2], NAME)}]
    })
  return [...namesIn(every, TOPIC), ...some]
}

/** The topics a Reviewer reads. */
export function topicsOf(entries: readonly TopicEntry[]) {
  return entries.map(entry => (typeof entry === 'string' ? entry : entry.topic))
}

/**
 * The anchors of the opinions a Reviewer owns in a topic, undefined when it
 * owns every opinion there, and none when it does not read the topic.
 */
export function ownedAnchors(entries: readonly TopicEntry[], topic: string) {
  const entry = entries.find(
    e => (typeof e === 'string' ? e : e.topic) === topic
  )
  if (entry === undefined) return []
  return typeof entry === 'string' ? undefined : entry.only
}

/**
 * The engineering opinions each Reviewer of the roster reads, by Reviewer id,
 * from the `engineering-opinions` line of its agent file, which is the guidance
 * its session loads.
 */
export async function readReviewerOpinions() {
  const read = await Promise.all(
    Review.roster.map(async ({id, agent}) => {
      const text = await Bun.file(
        join(repoRoot, 'opencode/agents', `${agent}.md`)
      ).text()
      return [id, opinionsOf(text)] as const
    })
  )
  return Object.fromEntries(read)
}
