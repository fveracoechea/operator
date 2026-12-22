import type {LineRange, Sha, Worktree} from '../git/main.ts'
import type {Snapshot} from '../review-target/main.ts'
import type {AnchoredFlag} from './flag-anchors.ts'
import type {CommentSickoShape} from './main.ts'
import type {Cut} from './place-deletions.ts'
import type {CommentCount} from './schemas.ts'
import type {Duration} from 'effect'

import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'
import {ToolDirectives} from '../../lib/tool-directives.ts'
import {AgentHost} from '../agent-host/main.ts'
import {Git} from '../git/main.ts'
import {AGENT} from './agent.ts'
import {codeOf} from './code-of.ts'
import {FilesChanged, NotCommentsOnly} from './errors.ts'
import {anchorFlags} from './flag-anchors.ts'
import {judgePrompt} from './judge-prompt.ts'
import {cutsOf, isPresent, placeDeletions} from './place-deletions.ts'
import {Judged, Scope} from './schemas.ts'
import {isCleanable, outsideVendored, pathsOf, scopeOf} from './scope.ts'

export interface CountInput {
  readonly cwd: string
  readonly commit: Sha
  readonly paths: readonly string[]
}

/** A snapshot to scope, and the `vendored` folders to leave out, none if unset. */
export interface ScopeInput {
  readonly cwd: string
  readonly snapshot: Snapshot
  readonly vendored?: readonly string[]
}

export interface ApplyInput {
  readonly worktree: Worktree
  readonly scope: Scope
  readonly judged: Judged
}

export interface VerifyInput {
  readonly cwd: string
  readonly head: Sha
  readonly applied: Sha
  readonly before: CommentCount
  readonly paths: readonly string[]
}

interface VerdictInput {
  readonly cwd: string
  readonly head: Sha
  readonly applied: Sha
  readonly path: string
}

export interface DeliverInput {
  readonly cwd: string
  readonly head: Sha
  readonly applied: Sha
}

interface FileStateInput {
  readonly input: DeliverInput
  readonly root: string
  readonly path: string
}

/**
 * What a review posts of Comment Sicko's report: each verified deletion as the
 * lines it cuts, each Reshape Flag on its symbol, the deletions left out, where
 * a file that fails the comments-only check loses all of its deletions and a
 * dropped directive loses every deletion, and the flags with no reviewed line.
 */
export interface Suggested {
  readonly suggestions: readonly Cut[]
  readonly flags: readonly AnchoredFlag[]
  readonly skipped: number
  readonly outOfScope: number
}

export interface GoneInput {
  readonly cwd: string
  readonly commit: Sha
  readonly path: string
  readonly text: string
  readonly ranges?: readonly LineRange[]
}

interface ShowAllInput {
  readonly cwd: string
  readonly commit: Sha
  readonly paths: readonly string[]
}

export interface JudgeInput {
  readonly cwd: string
  readonly scope: Scope
  readonly timeout?: Duration.Input
}

/**
 * A line that holds only a comment, so a count before and after a cleanup
 * compares like with like.
 */
const COMMENT_LINE = String.raw`^[[:space:]]*(//|/\*|\*)`

/** The files Verify minifies at once. */
const VERIFY_CONCURRENCY = 8

export const make = Effect.gen(function* () {
  const git = yield* Git
  const host = yield* AgentHost

  const count = Effect.fn('CommentSicko.count')(function* (input: CountInput) {
    const {cwd, commit, paths} = input
    if (paths.length === 0) return {files: [], total: 0, directives: []}
    const matches = yield* git.grepCount({
      cwd,
      commit,
      pattern: COMMENT_LINE,
      paths,
    })
    const found = yield* git.grepMatches({
      cwd,
      commit,
      fixed: ToolDirectives.tokens,
      paths,
    })
    const files = matches
      .filter(({path}) => isCleanable(path))
      .map(({path, count: comments}) => ({path, comments}))
    const total = files.reduce((sum, file) => sum + file.comments, 0)
    const hits = found.filter(({path}) => isCleanable(path))
    const directives = ToolDirectives.tokens
      .map(directive => ({
        directive,
        count: hits.filter(({match}) => match === directive).length,
      }))
      .filter(({count: hit}) => hit > 0)
    return {files, total, directives}
  })

  const scope = Effect.fn('CommentSicko.scope')(function* (input: ScopeInput) {
    const {cwd, snapshot, vendored = []} = input
    const listed =
      snapshot._tag === 'Paths'
        ? yield* git.listFiles({
            cwd,
            commit: snapshot.head,
            paths: snapshot.paths,
          })
        : snapshot.files.map(({path}) => path)
    const {paths, left} = outsideVendored({paths: listed, vendored})
    if (left > 0)
      yield* Effect.logInfo(
        `Comment Sicko leaves out ${left} source ${left === 1 ? 'file' : 'files'} under the folders that vendored lists in .github/agent-review.json.`
      )
    return snapshot._tag === 'Paths'
      ? Scope.cases.Sweep.make({paths: listed.filter(path => paths.has(path))})
      : scopeOf(snapshot.files.filter(({path}) => paths.has(path)))
  })

  const judge = Effect.fn('CommentSicko.judge')(function* (input: JudgeInput) {
    const {cwd, timeout} = input
    return yield* host.run({
      agent: AGENT,
      report: Judged,
      cwd,
      prompt: judgePrompt(input.scope),
      ...(timeout === undefined ? {} : {timeout}),
    })
  })

  const readTexts = Effect.fn('CommentSicko.readTexts')(function* (
    input: ApplyInput
  ) {
    const {worktree, scope: reach, judged} = input
    const inReach = new Set(pathsOf(reach))
    const named = [...new Set(judged.deletions.map(({path}) => path))].filter(
      path => inReach.has(path)
    )
    const texts = yield* Effect.forEach(
      named,
      path =>
        Files.readText(`${worktree.path}/${path}`).pipe(
          Effect.map(text => Option.map(text, value => [path, value] as const))
        ),
      {concurrency: 'unbounded'}
    )
    return new Map(texts.flatMap(text => Option.toArray(text)))
  })

  const apply = Effect.fn('CommentSicko.apply')(function* (input: ApplyInput) {
    const {worktree, judged} = input
    const placed = placeDeletions({
      texts: yield* readTexts(input),
      scope: input.scope,
      deletions: judged.deletions,
    })
    yield* Effect.forEach(
      placed.texts,
      ([path, text]) =>
        Files.writeText({path: `${worktree.path}/${path}`, text}),
      {concurrency: 'unbounded'}
    )
    const commit = yield* git.commitPaths({
      cwd: worktree.path,
      parent: worktree.commit,
      paths: [...placed.texts.keys()],
    })
    return {commit, deletions: placed.deletions, skips: placed.skips}
  })

  const verdictOf = Effect.fn('CommentSicko.verdictOf')(function* (
    input: VerdictInput
  ) {
    const {cwd, head, applied, path} = input
    const old = yield* git.show({cwd, commit: head, path})
    const now = yield* git.show({cwd, commit: applied, path})
    if (Option.isNone(old)) return 'added' as const
    if (Option.isNone(now)) return 'deleted' as const
    const oldCode = yield* codeOf({path, text: old.value})
    const newCode = yield* codeOf({path, text: now.value})
    if (Option.isNone(oldCode) || Option.isNone(newCode))
      return 'unparsable' as const
    if (oldCode.value === '' && newCode.value === '') return 'by-hand' as const
    return oldCode.value === newCode.value
      ? ('same' as const)
      : ('code-changed' as const)
  })

  const verify = Effect.fn('CommentSicko.verify')(function* (
    input: VerifyInput
  ) {
    const {cwd, head, applied, before, paths} = input
    const changed = yield* git.diffNames({cwd, from: head, to: applied})
    const verdicts = yield* Effect.forEach(
      changed,
      path =>
        verdictOf({cwd, head, applied, path}).pipe(
          Effect.map(verdict => ({path, verdict}))
        ),
      {concurrency: VERIFY_CONCURRENCY}
    )
    const after = yield* count({cwd, commit: applied, paths})
    const files = verdicts.flatMap(({path, verdict}) =>
      verdict === 'same' || verdict === 'by-hand'
        ? []
        : [{path, reason: verdict}]
    )
    const directives = before.directives.flatMap(({directive, count: was}) => {
      const now =
        after.directives.find(found => found.directive === directive)?.count ??
        0
      return now < was ? [{directive, before: was, after: now}] : []
    })
    if (files.length > 0 || directives.length > 0)
      return yield* new NotCommentsOnly({files, directives})
    return {
      after,
      checked: verdicts
        .filter(({verdict}) => verdict === 'same')
        .map(({path}) => path),
      byHand: verdicts
        .filter(({verdict}) => verdict === 'by-hand')
        .map(({path}) => path),
    }
  })

  const patch = Effect.fn('CommentSicko.patch')(function* (
    input: DeliverInput
  ) {
    const {cwd, head, applied} = input
    return yield* git.diff({cwd, from: head, to: applied})
  })

  const fileState = Effect.fn('CommentSicko.fileState')(function* (
    state: FileStateInput
  ) {
    const {input, root, path} = state
    const {cwd, head, applied} = input
    const current = yield* Files.readText(`${root}/${path}`)
    const snapshot = yield* git.show({cwd, commit: head, path})
    const cleaned = yield* git.show({cwd, commit: applied, path})
    const text = Option.getOrUndefined(current)
    if (text === Option.getOrUndefined(cleaned))
      return {path, state: 'delivered' as const}
    if (text === Option.getOrUndefined(snapshot) && Option.isSome(cleaned))
      return {path, state: 'pending' as const, text: cleaned.value}
    return {path, state: 'changed' as const}
  })

  const deliver = Effect.fn('CommentSicko.deliver')(function* (
    input: DeliverInput
  ) {
    const {cwd, head, applied} = input
    const paths = yield* git.diffNames({cwd, from: head, to: applied})
    const root = yield* git.topLevel({cwd})
    const states = yield* Effect.forEach(
      paths,
      path => fileState({input, root, path}),
      {concurrency: 'unbounded'}
    )
    const changed = states.filter(({state}) => state === 'changed')
    if (changed.length > 0)
      return yield* new FilesChanged({files: changed.map(({path}) => path)})
    const pending = states.flatMap(found =>
      found.state === 'pending' ? [found] : []
    )
    yield* Effect.forEach(
      pending,
      ({path, text}) => Files.writeText({path: `${root}/${path}`, text}),
      {concurrency: 'unbounded'}
    )
    return pending.map(({path}) => path)
  })

  const showAll = Effect.fn('CommentSicko.showAll')(function* (
    input: ShowAllInput
  ) {
    const {cwd, commit, paths} = input
    const texts = yield* Effect.forEach(
      paths,
      path =>
        git
          .show({cwd, commit, path})
          .pipe(
            Effect.map(text =>
              Option.map(text, value => [path, value] as const)
            )
          ),
      {concurrency: 'unbounded'}
    )
    return new Map(texts.flatMap(text => Option.toArray(text)))
  })

  const proven = Effect.fn('CommentSicko.proven')(function* (
    input: ApplyInput
  ) {
    const {worktree, scope: reach} = input
    const paths = pathsOf(reach)
    const before = yield* count({
      cwd: worktree.path,
      commit: worktree.commit,
      paths,
    })
    const applied = yield* apply(input)
    const failed = yield* verify({
      cwd: worktree.path,
      head: worktree.commit,
      applied: applied.commit,
      before,
      paths,
    }).pipe(
      Effect.as(undefined),
      Effect.catchTag('CommentSicko.NotCommentsOnly', error =>
        Effect.succeed(error)
      )
    )
    if (failed === undefined) return applied.deletions
    if (failed.directives.length > 0) return []
    const broken = new Set(failed.files.map(({path}) => path))
    return applied.deletions.filter(({path}) => !broken.has(path))
  })

  const suggest = Effect.fn('CommentSicko.suggest')(function* (
    input: ApplyInput
  ) {
    const {worktree, scope: reach, judged} = input
    const inReach = new Set(pathsOf(reach))
    const named = [
      ...new Set([...judged.deletions, ...judged.flags].map(({path}) => path)),
    ].filter(path => inReach.has(path))
    const texts = yield* showAll({
      cwd: worktree.path,
      commit: worktree.commit,
      paths: named,
    })
    const anchored = anchorFlags({texts, scope: reach, flags: judged.flags})
    const kept = judged.deletions.length === 0 ? [] : yield* proven(input)
    return {
      suggestions: cutsOf({texts, scope: reach, deletions: kept}),
      flags: anchored.flags,
      skipped: judged.deletions.length - kept.length,
      outOfScope: anchored.outOfScope,
    } satisfies Suggested
  })

  const gone = Effect.fn('CommentSicko.gone')(function* (input: GoneInput) {
    const {cwd, commit, path, text, ranges} = input
    const source = yield* git.show({cwd, commit, path})
    return Option.match(source, {
      onNone: () => true,
      onSome: found =>
        !isPresent({
          source: found,
          text,
          ...(ranges === undefined ? {} : {ranges}),
        }),
    })
  })

  return {
    count,
    scope,
    judge,
    apply,
    verify,
    patch,
    deliver,
    suggest,
    gone,
  } satisfies CommentSickoShape
})
