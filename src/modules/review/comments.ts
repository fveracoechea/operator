import type {
  AnchoredFlag,
  Cut,
  Judged,
  ReshapeKind,
} from '../comment-sicko/main.ts'
import type {FileRanges} from '../git/main.ts'
import type {Worktrees} from '../review-target/main.ts'
import type {
  ReviewerPlan,
  RoundThread,
  ThreadVerdict,
  Verified,
  VerifiedFinding,
} from './schemas.ts'

import {Effect} from 'effect'

import {CommentSicko} from '../comment-sicko/main.ts'
import {Git} from '../git/main.ts'
import {withFingerprints} from './fingerprints.ts'
import {COMMENT_CATEGORIES, COMMENT_SICKO} from './roster.ts'

/** Comment Sicko's verify Step: its report, its plan, and where the head is. */
export interface CommentsInput {
  readonly reviewer: ReviewerPlan
  readonly judged: Judged
  readonly files: readonly FileRanges[]
  readonly worktrees: Worktrees
}

const DELETION_PROBLEM =
  'Comment Sicko judges this comment as noise under the no-comments skill, so apply the suggestion to delete it.'

const RESHAPE: Record<ReshapeKind, string> = {
  rename: 'a rename',
  extraction: 'an extraction',
  type: 'a type',
  test: 'a test',
  'lint-rule': 'a lint rule',
  redesign: 'a redesign',
}

type Unfingerprinted = Omit<VerifiedFinding, 'fingerprint'>

function deletionFinding(cut: Cut): Unfingerprinted {
  return {
    file: cut.path,
    line: cut.start,
    ...(cut.end > cut.start ? {endLine: cut.end} : {}),
    tier: 'nice-to-have',
    title: 'Delete this comment',
    problem: DELETION_PROBLEM,
    reviewer: COMMENT_SICKO,
    category: COMMENT_CATEGORIES.deletion,
    anchor: cut.lines,
    suggestion: cut.replacement,
    comment: cut.text,
  }
}

function flagFinding(anchored: AnchoredFlag): Unfingerprinted {
  const {flag, line, code} = anchored
  const reason = flag.reason.trim()
  return {
    file: flag.path,
    line,
    tier: 'nice-to-have',
    title: `Reshape ${flag.symbol.trim() === '' ? 'this symbol' : flag.symbol.trim()} with ${RESHAPE[flag.kind]}`,
    problem: `${reason === '' ? 'The code can say what this comment says.' : reason} The flagged comment: ${flag.comment.trim()}`,
    reviewer: COMMENT_SICKO,
    category: COMMENT_CATEGORIES.flag,
    anchor: [code],
    comment: flag.comment,
  }
}

interface VerdictsInput {
  readonly threads: readonly RoundThread[]
  readonly worktrees: Worktrees
  readonly files: readonly FileRanges[]
}

/**
 * Resolves each of Comment Sicko's open threads whose comment or suppression
 * is gone from the lines the change adds to its file at the head, and leaves
 * the rest open with no reply.
 */
const verdictsOf = Effect.fnUntraced(function* (input: VerdictsInput) {
  const {head} = input.worktrees
  const sicko = yield* CommentSicko
  const verdicts = yield* Effect.forEach(
    input.threads,
    ({fingerprint, file, comment}) =>
      comment === undefined
        ? Effect.succeed([])
        : sicko
            .gone({
              cwd: head.path,
              commit: head.commit,
              path: file,
              text: comment,
              ranges: input.files.find(({path}) => path === file)?.ranges ?? [],
            })
            .pipe(
              Effect.map(gone =>
                gone
                  ? [{fingerprint, accepted: true} satisfies ThreadVerdict]
                  : []
              )
            ),
    {concurrency: 'unbounded'}
  )
  return verdicts.flat()
})

/**
 * Applies Comment Sicko's deletions on its own worktree of the head and proves
 * them comments only, then turns each one left into a finding with a
 * suggestion that removes it, each Reshape Flag into a finding on its symbol,
 * and judges its threads with no model.
 */
export const verifyComments = Effect.fn('Review.verifyComments')(function* (
  input: CommentsInput
) {
  const {reviewer, judged, worktrees} = input
  const git = yield* Git
  const sicko = yield* CommentSicko
  const scope = CommentSicko.scopeOf(reviewer.lines ?? input.files)
  const suggested = yield* Effect.scoped(
    git
      .worktree({cwd: worktrees.head.path, commit: worktrees.head.commit})
      .pipe(
        Effect.flatMap(worktree => sicko.suggest({worktree, scope, judged}))
      )
  )
  const threads = reviewer.threads ?? []
  const verdicts = yield* verdictsOf({threads, worktrees, files: input.files})
  return {
    reviewer: COMMENT_SICKO,
    findings: yield* withFingerprints([
      ...suggested.suggestions.map(cut => deletionFinding(cut)),
      ...suggested.flags.map(anchored => flagFinding(anchored)),
    ]),
    outOfScope: suggested.outOfScope,
    unanchored: [],
    adrChecks: [],
    ...(threads.length === 0 ? {} : {verdicts}),
    ...(suggested.skipped === 0 ? {} : {skipped: suggested.skipped}),
  } satisfies Verified
})
