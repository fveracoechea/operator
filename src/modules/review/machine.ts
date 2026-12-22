import type {
  EarlierRound,
  Escalated,
  Hold,
  ReviewEvent,
  RoundThread,
  RoundVerdict,
  Trigger,
} from './schemas.ts'

import {Data, Match, Result} from 'effect'

import {InvalidTransition} from './errors.ts'
import {RoundState} from './schemas.ts'

/** The Round where an open blocker asks a person and stops the Rounds. */
export const ROUND_LIMIT = 5

export const NEEDS_HUMAN = 'needs-human'

/** What the publish read of one Round, which the post decision takes alone. */
export interface RoundFacts {
  readonly round: number
  readonly triggers: readonly Trigger[]
  readonly carried: readonly RoundThread[]
  readonly standing: ReadonlySet<string>
  readonly openBlockers: number
  readonly survivors: number
  readonly failed: number
  readonly mutationIncomplete: boolean
  readonly ownLabel: boolean
  readonly moved: boolean
  readonly approval: boolean
  readonly listed: boolean
}

/** A case of a tagged enum that carries nothing. */
// oxlint-disable-next-line typescript/no-generated-empty-object-type -- Data.TaggedEnum spells a case with no fields as an empty object
type Bare = Record<never, never>

/** A push that plans a Round, or the publish that concludes it. */
export type RoundEvent = Data.TaggedEnum<{
  Plan: Bare
  Post: {readonly facts: RoundFacts}
}>
export const RoundEvent = Data.taggedEnum<RoundEvent>()

/** What a decision does, which the publish applies in its own order. */
export type RoundEffect = Data.TaggedEnum<{
  Run: Bare
  Stop: Bare
  Post: {
    readonly event: ReviewEvent
    readonly verdict: RoundVerdict
    readonly escalations: readonly Escalated[]
  }
  Label: {readonly label: string}
  Unlabel: {readonly label: string}
  RequestReview: Bare
  Dismiss: Bare
}>
export const RoundEffect = Data.taggedEnum<RoundEffect>()

export interface RoundDecision {
  readonly to: RoundState
  readonly effects: readonly RoundEffect[]
}

export interface DecideInput {
  readonly state: RoundState
  readonly event: RoundEvent
}

export interface ThreadKeyInput {
  readonly reviewer: string
  readonly fingerprint: string
}

/** One reviewer's finding across Rounds. */
export function threadKey(input: ThreadKeyInput) {
  return `${input.reviewer}:${input.fingerprint}`
}

interface LimitInput {
  readonly round: number
  readonly openBlockers: number
}

function atLimit(input: LimitInput) {
  return input.openBlockers > 0 && input.round >= ROUND_LIMIT
}

function newest(rounds: readonly EarlierRound[]) {
  return rounds.toSorted((a, b) => b.marker.round - a.marker.round)[0]
}

export interface StateInput {
  readonly rounds: readonly EarlierRound[]
  readonly labels: readonly string[]
}

/** The state the pull request's earlier Rounds and labels give, stopped first. */
export function roundStateOf(input: StateInput): RoundState {
  const last = newest(input.rounds)
  if (last !== undefined && atLimit(last.marker))
    return RoundState.cases.Stopped.make({})
  if (input.labels.includes(NEEDS_HUMAN))
    return RoundState.cases.Person.make({})
  if (last === undefined) return RoundState.cases.None.make({})
  if (last.state === 'APPROVED') return RoundState.cases.Approved.make({})
  if (last.state === 'CHANGES_REQUESTED')
    return RoundState.cases.Changes.make({})
  return RoundState.cases.Comment.make({})
}

interface Round extends RoundFacts {
  readonly escalations: readonly Escalated[]
}

/**
 * A strong breach asks a person only once its Reviewer rejects the author's
 * turn, so a new finding, or a thread with no verdict, never escalates.
 */
function escalationsOf(facts: RoundFacts): readonly Escalated[] {
  return [
    ...facts.triggers.map(({path, reason}) => ({
      _tag: 'Triggered' as const,
      path,
      reason,
    })),
    ...facts.carried.flatMap(
      ({escalation, reviewer, fingerprint, title, url}) =>
        escalation !== undefined &&
        facts.standing.has(threadKey({reviewer, fingerprint}))
          ? [{_tag: 'Breach' as const, title, url, escalation}]
          : []
    ),
  ]
}

function needsPerson(round: Round) {
  return round.escalations.length > 0
}

function blocked(round: Round) {
  return round.openBlockers > 0 || round.survivors > 0
}

/** An unfinished mutation shard may hide a blocker. */
function mayHideBlocker(round: Round) {
  return round.mutationIncomplete
}

function readAll(round: Round) {
  return round.failed === 0 && !mayHideBlocker(round) && !round.moved
}

/** A breach thread stays open, also one its Reviewer gave no verdict. */
function openBreach(round: Round) {
  return round.carried.some(({escalation}) => escalation !== undefined)
}

interface HeldInput {
  readonly state: RoundState
  readonly round: Round
}

/** The reason the bot's own `needs-human` asked a person has cleared. */
function cleared(input: HeldInput) {
  const {state, round} = input
  return (
    state._tag === 'Person' &&
    round.ownLabel &&
    !needsPerson(round) &&
    !atLimit(round) &&
    readAll(round) &&
    !openBreach(round)
  )
}

/** The pull request keeps `needs-human` through this Round. */
function labelled(input: HeldInput) {
  return input.state._tag === 'Person' && !cleared(input)
}

const EVENT = {
  Person: 'COMMENT',
  Changes: 'REQUEST_CHANGES',
  Approved: 'APPROVE',
  Comment: 'COMMENT',
} as const satisfies Record<RoundVerdict['_tag'], ReviewEvent>

interface PostedInput {
  readonly state: RoundState
  readonly round: Round
  readonly verdict: RoundVerdict
}

function posted(input: PostedInput): RoundDecision {
  const {state, round, verdict} = input
  const asks = verdict._tag === 'Person'
  let to: RoundState = RoundState.cases[verdict._tag].make({})
  if (asks || labelled({state, round})) to = RoundState.cases.Person.make({})
  if (atLimit(round)) to = RoundState.cases.Stopped.make({})
  return {
    to,
    effects: [
      ...(cleared({state, round})
        ? [RoundEffect.Unlabel({label: NEEDS_HUMAN})]
        : []),
      RoundEffect.Post({
        event: EVENT[verdict._tag],
        verdict,
        escalations: round.escalations,
      }),
      ...(asks ? [RoundEffect.Label({label: NEEDS_HUMAN})] : []),
      ...(asks && state._tag !== 'Person' ? [RoundEffect.RequestReview()] : []),
      ...(!blocked(round) && !mayHideBlocker(round)
        ? [RoundEffect.Dismiss()]
        : []),
    ],
  }
}

interface HoldRow {
  readonly hold: Hold
  readonly when: (input: HeldInput) => boolean
}

/** The holds in order, where the first that applies names the reason. */
const HOLDS: readonly HoldRow[] = [
  {hold: 'failed', when: ({round}) => round.failed > 0},
  {hold: 'mutation', when: ({round}) => round.mutationIncomplete},
  {hold: 'labelled', when: labelled},
  {hold: 'moved', when: ({round}) => round.moved},
  {hold: 'approval', when: ({round}) => !round.approval},
  {hold: 'author', when: ({round}) => !round.listed},
]

interface PostInput {
  readonly state: RoundState
  readonly facts: RoundFacts
}

/** The post table, whose first matching row decides. */
function post(input: PostInput): RoundDecision {
  const {state, facts} = input
  const round = {...facts, escalations: escalationsOf(facts)}
  if (atLimit(round) || needsPerson(round))
    return posted({state, round, verdict: {_tag: 'Person'}})
  if (blocked(round)) return posted({state, round, verdict: {_tag: 'Changes'}})
  const held = HOLDS.find(({when}) => when({state, round}))
  return posted({
    state,
    round,
    verdict:
      held === undefined
        ? {_tag: 'Approved'}
        : {_tag: 'Comment', hold: held.hold},
  })
}

function running(input: DecideInput) {
  const {state, event} = input
  return Match.valueTags(event, {
    Plan: () =>
      Result.succeed<RoundDecision>({to: state, effects: [RoundEffect.Run()]}),
    Post: ({facts}) => Result.succeed(post({state, facts})),
  })
}

function stopped(input: DecideInput) {
  const {state, event} = input
  return Match.valueTags(event, {
    Plan: () =>
      Result.succeed<RoundDecision>({to: state, effects: [RoundEffect.Stop()]}),
    Post: () =>
      Result.fail(
        new InvalidTransition({
          state: state._tag,
          event: event._tag,
          reason:
            'The Rounds stopped at the Round limit with a blocker open, so there is no Round to post.',
        })
      ),
  })
}

/**
 * What a push that plans a Round, or the publish that concludes it, does in
 * each state, refusing a post once the Rounds stopped.
 *
 * @see docs/adr/0018-the-agent-review-lifecycle-is-an-explicit-state-machine.md
 */
export function decide(
  input: DecideInput
): Result.Result<RoundDecision, InvalidTransition> {
  return Match.valueTags(input.state, {
    None: () => running(input),
    Changes: () => running(input),
    Approved: () => running(input),
    Comment: () => running(input),
    Person: () => running(input),
    Stopped: () => stopped(input),
  })
}
