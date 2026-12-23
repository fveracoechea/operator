import type {Sha} from '../git/main.ts'
import type {Target} from '../review-target/main.ts'
import type {AdrShape} from './main.ts'
import type {AdrChanges, Outcome, Published} from './schemas.ts'

import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'
import {Git} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {ADR_GUIDE, ADR_SKILL} from './guidance.ts'
import {ADR_FOLDER, numberingFindings, textPaths} from './numbering.ts'
import {commentOf} from './outcome.ts'

/** The files one tool call is about to edit, relative to `root` or absolute. */
export interface GateInput {
  readonly root: string
  readonly paths: readonly string[]
}

export interface DiffInput {
  readonly cwd: string
  readonly target: Target
}

export interface ChangesInput {
  readonly cwd: string
  readonly changes: AdrChanges
}

export interface LiveInput {
  readonly cwd: string
  readonly number: number
  readonly bot?: string
}

/**
 * What a pull request holds when Publish runs: its head commit, and the
 * summary comment an earlier run left.
 */
export interface Live {
  readonly head: Sha
  readonly comment?: {readonly id: number; readonly body: string}
}

export interface PublishInput {
  readonly cwd: string
  readonly number: number
  readonly head: Sha
  readonly outcome: Outcome
  readonly runUrl?: string
  readonly live: Live
}

const DENIAL = `ADRs are written through the \`${ADR_SKILL}\` skill. Invoke it successfully, read the house guide at \`${ADR_GUIDE}\`, then retry this edit.`

/**
 * The marker that finds the summary comment, with the author that posts it
 * unless the caller names another: a GitHub workflow's `GITHUB_TOKEN`.
 */
const MARKER = '<!-- review:adr-review:summary -->'

const AUTHOR = 'github-actions[bot]'

/** An ADR file directly in `docs/adr`, which the workspace copies. */
const ADR_FILE = /^docs\/adr\/[^/]+\.md$/u

/** Compares lowercased real paths, since macOS folders ignore case. */
function isInside(path: string, folder: string) {
  const candidate = path.toLowerCase()
  const parent = folder.toLowerCase()
  return candidate === parent || candidate.startsWith(`${parent}/`)
}

export const make = Effect.gen(function* () {
  const git = yield* Git
  const github = yield* GitHub
  const targets = yield* ReviewTarget

  const gate = Effect.fn('Adr.gate')(function* (input: GateInput) {
    const {root, paths} = input
    if (paths.length === 0) return Option.none<string>()
    const folder = yield* Files.canonical({root, path: ADR_FOLDER})
    const edited = yield* Effect.forEach(
      paths,
      path => Files.canonical({root, path}),
      {concurrency: 'unbounded'}
    )
    return edited.some(path => isInside(path, folder))
      ? Option.some(DENIAL)
      : Option.none()
  })

  const diff = Effect.fn('Adr.diff')(function* (input: DiffInput) {
    const {cwd, target} = input
    const {head, base} = yield* targets.snapshot({cwd, target})
    const paths = [ADR_FOLDER]
    const changes = yield* git.diffStatus({cwd, from: base, to: head, paths})
    const patch = yield* git.diff({cwd, from: base, to: head, paths})
    return {head, base, changes, diff: patch} satisfies AdrChanges
  })

  const numbering = Effect.fn('Adr.numbering')(function* (input: ChangesInput) {
    const {cwd, changes} = input
    const {head} = changes
    const entries = yield* git.entries({cwd, commit: head, paths: [ADR_FOLDER]})
    const read = textPaths({changes: changes.changes, entries})
    const texts = yield* Effect.forEach(
      read,
      path =>
        git
          .show({cwd, commit: head, path})
          .pipe(
            Effect.map(
              text => [path, Option.getOrElse(text, () => '')] as const
            )
          ),
      {concurrency: 'unbounded'}
    )
    return numberingFindings({
      changes: changes.changes,
      entries,
      texts: new Map(texts),
    })
  })

  const workspace = Effect.fn('Adr.workspace')(function* (input: ChangesInput) {
    const {cwd, changes} = input
    const {head} = changes
    const folder = yield* Files.tempFolder
    yield* git.init({cwd: folder})
    const entries = yield* git.entries({cwd, commit: head, paths: [ADR_FOLDER]})
    const adrs = entries.filter(
      ({path, kind}) => kind === 'file' && ADR_FILE.test(path)
    )
    yield* Effect.forEach(
      adrs,
      ({path}) =>
        git.show({cwd, commit: head, path}).pipe(
          Effect.flatMap(text =>
            Files.writeText({
              path: `${folder}/${path}`,
              text: Option.getOrElse(text, () => ''),
            })
          )
        ),
      {concurrency: 'unbounded'}
    )
    yield* Files.writeText({
      path: `${folder}/inputs/changed-files.txt`,
      text: changes.changes
        .map(({status, path}) => `${status}\t${path}\n`)
        .join(''),
    })
    yield* Files.writeText({
      path: `${folder}/inputs/adr.diff`,
      text: changes.diff,
    })
    return folder
  })

  const live = Effect.fn('Adr.live')(function* (input: LiveInput) {
    const {cwd, number, bot = AUTHOR} = input
    const {headSha} = yield* github.pullRequest({cwd, number})
    const comments = yield* github.issueComments({cwd, number})
    const comment = comments.find(
      ({author, bot: isBot, body}) =>
        isBot && author === bot && body.trimEnd().endsWith(MARKER)
    )
    return {
      head: headSha,
      ...(comment === undefined
        ? {}
        : {comment: {id: comment.id, body: comment.body}}),
    } satisfies Live
  })

  const publish = Effect.fn('Adr.publish')(function* (input: PublishInput) {
    const {cwd, number, head, outcome, runUrl} = input
    const {comment: existing} = input.live
    if (input.live.head !== head) {
      yield* Effect.logWarning(
        `The pull request moved from ${head} to ${input.live.head}, so this run leaves the summary comment to the run on that commit.`
      )
      return 'none' satisfies Published
    }
    const comment = commentOf({
      outcome,
      head,
      ...(runUrl === undefined ? {} : {runUrl}),
    })
    if (comment === undefined) return 'none' satisfies Published
    const next = `${comment.body}\n\n${MARKER}`
    if (existing === undefined) {
      if (!comment.create) return 'none' satisfies Published
      yield* github.createIssueComment({cwd, number, body: next})
      return 'created' satisfies Published
    }
    if (existing.body.trimEnd() === next) return 'unchanged' satisfies Published
    yield* github.editIssueComment({cwd, commentId: existing.id, body: next})
    return 'updated' satisfies Published
  })

  return {gate, diff, numbering, workspace, live, publish} satisfies AdrShape
})
