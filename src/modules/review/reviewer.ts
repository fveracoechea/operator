import type {FileRanges, LineRange} from '../git/main.ts'
import type {Snapshot, Worktrees} from '../review-target/main.ts'
import type {ReviewerPlan, RoundThread, RoundWork} from './schemas.ts'

import {Effect, Match} from 'effect'

import {Files} from '../../lib/files.ts'
import {Markdown} from '../../lib/markdown.ts'
import {Skills} from '../skills/main.ts'

/** One Reviewer's Step: its plan, the lines in scope, and where they live. */
export interface ReviewerInput {
  readonly reviewer: ReviewerPlan
  readonly files: readonly FileRanges[]
  readonly snapshot: Snapshot
  readonly worktrees: Worktrees
}

/** Where a project keeps its ADRs, which the architecture Reviewer reads whole. */
const ADR_FOLDER = 'docs/adr'

/** The agent instruction files a Reviewer reads from the base worktree. */
const INSTRUCTIONS = ['AGENTS.md', 'CODE_STYLE.md']

function span(range: LineRange) {
  return range.start === range.end
    ? `${range.start}`
    : `${range.start}-${range.end}`
}

function listed(items: readonly string[]) {
  return items.map(item => `\`${item}\``).join(', ')
}

function changeOf(snapshot: Snapshot) {
  return Match.valueTags(snapshot, {
    WorkingTree: ({head, base, baseBranch}) =>
      `It is a developer's working tree, frozen as commit \`${head}\`, against its merge-base \`${base}\` with \`${baseBranch}\`.`,
    PullRequest: ({number, head, base, baseBranch}) =>
      `It is pull request #${number} at commit \`${head}\`, against its merge-base \`${base}\` with \`${baseBranch}\`.`,
    Paths: ({head, base}) => `It is commit \`${head}\`, against \`${base}\`.`,
  })
}

function workOf(work: RoundWork | undefined) {
  if (work === undefined)
    return 'Review these files and lines, numbered at the head:'
  return Match.valueTags(work, {
    Full: () =>
      'This is your first full review of the pull request, so review every line it added, numbered at the head:',
    Since: ({since}) =>
      `You read this pull request at \`${since}\` in an earlier Round, so raise new findings only on the lines changed since, numbered at the head:`,
    Whole: ({since}) =>
      `The commit you last read, \`${since}\`, is no longer in the history, so review every line the pull request added, numbered at the head:`,
  })
}

function threadLine(thread: RoundThread) {
  const answer =
    thread.answer === undefined
      ? 'no answer yet'
      : `answer ${thread.answer.kind}${thread.answer.commit === undefined ? '' : ` at \`${thread.answer.commit}\``}: "${Markdown.oneLine(thread.answer.text)}"`
  return `- \`${thread.fingerprint}\`, ${thread.tier}, "${thread.title}" at \`${thread.file}:${thread.line}\`, ${answer}`
}

function threadsOf(threads: readonly RoundThread[] | undefined) {
  if (threads === undefined || threads.length === 0) return []
  return [
    '',
    'Judge these threads you raised in earlier Rounds: read the code at the head for each, and pass one `verdicts` entry for every thread, with its `fingerprint`, `accepted`, and a `reply` when you keep it open.',
    '',
    ...threads.map(thread => threadLine(thread)),
  ]
}

/**
 * The Reviewer's first message, which points at every input in the head and
 * base worktrees and holds none of their text.
 */
export function promptOf(input: ReviewerInput) {
  const {reviewer, snapshot, worktrees} = input
  const files = reviewer.lines ?? input.files
  const base = worktrees.base.path
  const adrs =
    reviewer.adrs.length === 0
      ? 'No ADR is mapped to these paths for you, so write no `adrChecks`.'
      : `These apply to the changed paths, so write one \`adrChecks\` entry for each, with \`adr\` as its path relative to the base folder: ${listed(reviewer.adrs.map(path => `${base}/${path}`))}.`
  return [
    `Review the change in your working directory, \`${worktrees.head.path}\`.`,
    changeOf(snapshot),
    `The base folder \`${base}\` holds the merge-base: read a file there to see it before the change, and take every skill, doc, ADR and agent instruction from it.`,
    '',
    workOf(reviewer.work),
    '',
    ...files.map(
      ({path, ranges}) =>
        `- \`${path}\`: lines ${ranges.map(range => span(range)).join(', ')}`
    ),
    ...threadsOf(reviewer.threads),
    '',
    ...(reviewer.skills.length === 0
      ? []
      : [
          `Load these skills beside the ones your instructions name: ${listed(reviewer.skills)}.`,
        ]),
    ...(reviewer.docs.length === 0
      ? []
      : [
          `Read these project docs: ${listed(reviewer.docs.map(path => `${base}/${path}`))}.`,
        ]),
    `Read ${listed(INSTRUCTIONS.map(path => `${base}/${path}`))} when they exist.`,
    `The project's ADRs are in \`${base}/${ADR_FOLDER}\`. ${adrs}`,
    ...(reviewer.context === undefined
      ? []
      : ['', `Project context: ${reviewer.context}`]),
  ].join('\n')
}

/** The Agent Directories of the base worktree that hold skills. */
export const skillFolders = Effect.fn('Review.skillFolders')(function* (
  base: string
) {
  const folders = Skills.agentDirectories.map(folder => `${base}/${folder}`)
  const found = yield* Effect.forEach(
    folders,
    folder => Files.isFolder(folder),
    {
      concurrency: 'unbounded',
    }
  )
  return folders.filter((_, index) => found[index])
})
