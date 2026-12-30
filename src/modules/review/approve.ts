import type {
  Decision,
  ReviewComment,
  ReviewDraft,
  ReviewEvent,
} from './schemas.ts'

import {Effect, Result} from 'effect'
import {Prompt} from 'effect/cli'

import {Markdown} from '../../lib/markdown.ts'
import {bodyOf, eventOf} from './conclude.ts'
import {ApprovalQuit, InvalidDecision} from './errors.ts'
import {blockingSurvivors} from './mutation-policy.ts'

export interface ApproveInput {
  readonly draft: ReviewDraft
  readonly event?: ReviewEvent
  readonly decision?: Decision
}

/** A draft and the decision on it, where none keeps every finding. */
export interface ApplyInput {
  readonly draft: ReviewDraft
  readonly event?: ReviewEvent
  readonly decision?: Decision
}

const EVENTS = [
  {title: 'Approve', value: 'APPROVE'},
  {title: 'Request changes', value: 'REQUEST_CHANGES'},
  {title: 'Comment', value: 'COMMENT'},
] as const

const ACTIONS = [
  {title: 'Keep', value: 'keep'},
  {title: 'Drop', value: 'drop'},
  {title: 'Edit', value: 'edit'},
] as const

function placeOf(comment: ReviewComment) {
  return comment.startLine === undefined
    ? `${comment.path}:${comment.line}`
    : `${comment.path}:${comment.startLine}-${comment.line}`
}

interface DefaultEventInput {
  readonly draft: ReviewDraft
  readonly comments: readonly ReviewComment[]
}

/**
 * The event the kept comments and the draft's mutation testing call for, as
 * `conclude` decides it.
 */
function defaultEvent(input: DefaultEventInput) {
  const {draft, comments} = input
  return eventOf({
    blockers: comments.filter(({tier}) => tier === 'blocker').length,
    incomplete: draft.planned - draft.completed - (draft.optInIncomplete ?? 0),
    blockingSurvivors: blockingSurvivors(draft),
    incompleteShards: draft.incompleteShards,
  })
}

/**
 * The Review a decision approves: the kept comments in the draft's order with
 * their edits as plain text, since a model can write one, and the event from
 * the decision, then the one `--event` gave, then the kept blockers.
 */
export function applyDecision(input: ApplyInput) {
  const {draft, event} = input
  const decision = input.decision ?? {
    keep: draft.comments.map(({fingerprint}) => fingerprint),
  }
  const edits = decision.edits ?? []
  const held = new Set(draft.comments.map(({fingerprint}) => fingerprint))
  const kept = new Set(decision.keep)
  const unknown = decision.keep.filter(id => !held.has(id))
  if (unknown.length > 0)
    return Result.fail(
      new InvalidDecision({
        message: `The draft holds no finding ${unknown.join(', ')}.`,
      })
    )
  const dropped = edits.filter(({id}) => !kept.has(id)).map(({id}) => id)
  if (dropped.length > 0)
    return Result.fail(
      new InvalidDecision({
        message: `An edit names ${dropped.join(', ')}, which the decision does not keep.`,
      })
    )
  const comments = draft.comments
    .filter(({fingerprint}) => kept.has(fingerprint))
    .map(comment => {
      const edit = edits.find(({id}) => id === comment.fingerprint)
      return edit === undefined
        ? comment
        : {...comment, body: Markdown.plain(edit.body)}
    })
  const chosen = decision.event ?? event ?? defaultEvent({draft, comments})
  return Result.succeed({
    event: chosen,
    body: bodyOf({
      ...draft,
      event: chosen,
      comments,
      blockingSurvivors: blockingSurvivors(draft),
    }),
    comments,
  })
}

/** Walks each finding in the terminal, then asks for the event. */
const askDecision = Effect.fn('Review.askDecision')(
  function* (input: ApproveInput) {
    const {draft, event} = input
    const keep: ReviewComment['fingerprint'][] = []
    const edits: {id: ReviewComment['fingerprint']; body: string}[] = []
    for (const [index, comment] of draft.comments.entries()) {
      const action = yield* Prompt.Select({
        message: `${index + 1} of ${draft.comments.length}, ${placeOf(comment)}\n\n${comment.body}\n`,
        choices: ACTIONS,
      })
      if (action !== 'drop') keep.push(comment.fingerprint)
      if (action === 'edit')
        edits.push({
          id: comment.fingerprint,
          body: yield* Prompt.String({message: 'The new text of this comment'}),
        })
    }
    const kept = draft.comments.filter(({fingerprint}) =>
      keep.includes(fingerprint)
    )
    const suggested = event ?? defaultEvent({draft, comments: kept})
    const chosen = yield* Prompt.Select({
      message: 'Post the review as',
      choices: EVENTS.map(choice => ({
        ...choice,
        selected: choice.value === suggested,
      })),
    })
    return {keep, edits, event: chosen} satisfies Decision
  },
  Effect.catchTag('QuitError', () => Effect.fail(new ApprovalQuit()))
)

/**
 * The Approval Step's body: it applies the decision it is given, or asks the
 * developer for one in the terminal.
 */
export const approve = Effect.fn('Review.approve')(function* (
  input: ApproveInput
) {
  const {draft, event, decision} = input
  const decided = decision ?? (yield* askDecision(input))
  return yield* Effect.fromResult(
    applyDecision({
      draft,
      decision: decided,
      ...(event === undefined ? {} : {event}),
    })
  )
})
