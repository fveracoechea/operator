import type {
  RoundDecision,
  RoundEffect,
  RoundFacts,
  RoundState,
  RoundThread,
  RoundVerdict,
} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Result} from 'effect'

import {Sha} from '../git/main.ts'
import {FindingId, Review} from './main.ts'

const {RoundEffect: Effects, RoundEvent} = Review

function facts(overrides: Partial<RoundFacts> = {}): RoundFacts {
  return {
    round: 2,
    triggers: [],
    carried: [],
    standing: new Set(),
    openBlockers: 0,
    survivors: 0,
    failed: 0,
    mutationIncomplete: false,
    ownLabel: false,
    moved: false,
    approval: true,
    listed: true,
    ...overrides,
  }
}

function state(tag: RoundState['_tag']): RoundState {
  return {_tag: tag}
}

function thread(overrides: Partial<RoundThread> = {}): RoundThread {
  return {
    thread: 'PRRT_1',
    commentId: 1,
    url: 'https://github.com/o/r/pull/7#discussion_r1',
    reviewer: 'review-architecture',
    fingerprint: FindingId.make('aaaaaaaaaaaa'),
    tier: 'blocker',
    title: 'Caller assembles the view',
    file: 'src/view.tsx',
    line: 2,
    resolved: false,
    ...overrides,
  }
}

function post(tag: RoundState['_tag'], overrides: Partial<RoundFacts> = {}) {
  const decided = Review.decide({
    state: state(tag),
    event: RoundEvent.Post({facts: facts(overrides)}),
  })
  if (Result.isFailure(decided)) throw new Error(`${tag} refused the post.`)
  return decided.success
}

const EVENTS = {
  Person: 'COMMENT',
  Changes: 'REQUEST_CHANGES',
  Approved: 'APPROVE',
  Comment: 'COMMENT',
} as const

interface Expected {
  readonly to?: RoundState['_tag']
  readonly unlabel?: boolean
  readonly label?: boolean
  readonly request?: boolean
  readonly dismiss?: boolean
}

/** A decision's effects in the order the machine lists them. */
function decision(
  verdict: RoundVerdict,
  expected: Expected = {}
): RoundDecision {
  const {
    to = verdict._tag,
    unlabel = false,
    label = false,
    request = false,
    dismiss = true,
  } = expected
  const effects: RoundEffect[] = [
    ...(unlabel ? [Effects.Unlabel({label: 'needs-human'})] : []),
    Effects.Post({event: EVENTS[verdict._tag], verdict, escalations: []}),
    ...(label ? [Effects.Label({label: 'needs-human'})] : []),
    ...(request ? [Effects.RequestReview()] : []),
    ...(dismiss ? [Effects.Dismiss()] : []),
  ]
  return {to: state(to), effects}
}

const approved: RoundVerdict = {_tag: 'Approved'}
const changes: RoundVerdict = {_tag: 'Changes'}
const person: RoundVerdict = {_tag: 'Person'}
type CommentVerdict = Extract<RoundVerdict, {_tag: 'Comment'}>

function comment(hold: CommentVerdict['hold']) {
  return {_tag: 'Comment', hold} as const
}
const asked = {label: true, request: true}

const breach = thread({escalation: 'principle'})
const trigger = {path: '.github/workflows/ci.yml', reason: 'changes a workflow'}

describe('the post table', () => {
  test.each<[string, RoundState['_tag'], Partial<RoundFacts>, RoundDecision]>([
    ['a clean Round approves', 'Changes', {}, decision(approved)],
    [
      'a push after an approval approves the new head',
      'Approved',
      {},
      decision(approved),
    ],
    [
      'with approval off, a clean Round is a comment',
      'None',
      {approval: false, listed: false},
      decision(comment('approval')),
    ],
    [
      'an author off the approval list gets a comment, and the request is still dismissed',
      'Changes',
      {listed: false},
      decision(comment('author')),
    ],
    [
      'an open blocker requests changes',
      'Changes',
      {openBlockers: 1},
      decision(changes, {dismiss: false}),
    ],
    [
      'a survivor requests changes',
      'Changes',
      {survivors: 1},
      decision(changes, {dismiss: false}),
    ],
    [
      'Round four with an open blocker still requests changes',
      'Changes',
      {round: 4, openBlockers: 1},
      decision(changes, {dismiss: false}),
    ],
    [
      'a fixed trigger asks a person, also with no blocker',
      'None',
      {triggers: [trigger]},
      {
        to: state('Person'),
        effects: [
          Effects.Post({
            event: 'COMMENT',
            verdict: person,
            escalations: [{_tag: 'Triggered', ...trigger}],
          }),
          Effects.Label({label: 'needs-human'}),
          Effects.RequestReview(),
          Effects.Dismiss(),
        ],
      },
    ],
    [
      'a breach with no verdict does not escalate',
      'Changes',
      {carried: [breach], openBlockers: 1},
      decision(changes, {dismiss: false}),
    ],
    [
      'Round five with an open blocker asks a person and stops',
      'Changes',
      {round: 5, openBlockers: 1},
      decision(person, {...asked, to: 'Stopped', dismiss: false}),
    ],
    [
      'Round five with no open blocker approves',
      'Changes',
      {round: 5},
      decision(approved),
    ],
    [
      'a Reviewer that did not complete, with no open blocker, still dismisses the request',
      'Changes',
      {failed: 1},
      decision(comment('failed')),
    ],
    [
      'a Reviewer that did not complete, with an open blocker, keeps the request',
      'Changes',
      {failed: 1, openBlockers: 1},
      decision(changes, {dismiss: false}),
    ],
    [
      'a mutation shard that did not finish keeps the request',
      'Changes',
      {mutationIncomplete: true},
      decision(comment('mutation'), {dismiss: false}),
    ],
    [
      'a push while the Round ran holds the approval and dismisses the request',
      'Changes',
      {moved: true},
      decision(comment('moved')),
    ],
    [
      'the first hold in order names the reason',
      'Changes',
      {failed: 1, mutationIncomplete: true, moved: true},
      decision(comment('failed'), {dismiss: false}),
    ],
    [
      'only a pull request with the label can lose it',
      'Changes',
      {ownLabel: true},
      decision(approved),
    ],
    [
      'a label a person added holds the approval',
      'Person',
      {},
      decision(comment('labelled'), {to: 'Person'}),
    ],
    [
      'the bot removes its own label once the reason cleared, and approves',
      'Person',
      {ownLabel: true},
      decision(approved, {unlabel: true}),
    ],
    [
      'the bot removes its own label beside an open blocker that is no breach',
      'Person',
      {ownLabel: true, openBlockers: 1},
      decision(changes, {unlabel: true, dismiss: false}),
    ],
    [
      'an open breach with no verdict keeps the label',
      'Person',
      {ownLabel: true, carried: [breach], openBlockers: 1},
      decision(changes, {to: 'Person', dismiss: false}),
    ],
    [
      'a Reviewer that did not complete keeps the label',
      'Person',
      {ownLabel: true, failed: 1},
      decision(comment('failed'), {to: 'Person'}),
    ],
    [
      'a mutation shard that did not finish keeps the label',
      'Person',
      {ownLabel: true, mutationIncomplete: true},
      decision(comment('mutation'), {to: 'Person', dismiss: false}),
    ],
    [
      'a push while the Round ran keeps the label',
      'Person',
      {ownLabel: true, moved: true},
      decision(comment('labelled'), {to: 'Person'}),
    ],
    [
      'Round five with an open blocker keeps the label and asks nobody again',
      'Person',
      {ownLabel: true, round: 5, openBlockers: 1},
      decision(person, {label: true, to: 'Stopped', dismiss: false}),
    ],
  ])('%s', (_, tag, overrides, expected) => {
    expect(post(tag, overrides)).toEqual(expected)
  })

  test('a breach that still stands after the author turn asks a person, and keeps the request', () => {
    const standing = new Set([Review.threadKey(breach)])
    expect(
      post('Changes', {carried: [breach], standing, openBlockers: 1})
    ).toEqual({
      to: state('Person'),
      effects: [
        Effects.Post({
          event: 'COMMENT',
          verdict: person,
          escalations: [
            {
              _tag: 'Breach',
              title: breach.title,
              url: breach.url,
              escalation: 'principle',
            },
          ],
        }),
        Effects.Label({label: 'needs-human'}),
        Effects.RequestReview(),
      ],
    })
  })

  test('a thread kept open with no escalation is no breach', () => {
    const plain = thread({fingerprint: FindingId.make('cccccccccccc')})
    const standing = new Set([Review.threadKey(plain)])
    expect(post('None', {carried: [plain], standing, openBlockers: 1})).toEqual(
      decision(changes, {dismiss: false})
    )
  })

  test('a pull request that stopped refuses the post, naming the state and the event', () => {
    const decided = Review.decide({
      state: state('Stopped'),
      event: RoundEvent.Post({facts: facts()}),
    })
    expect(Result.isFailure(decided)).toBe(true)
    if (Result.isFailure(decided))
      expect(decided.failure).toMatchObject({
        _tag: 'Review.InvalidTransition',
        state: 'Stopped',
        event: 'Post',
      })
  })
})

describe('the plan table', () => {
  test.each<RoundState['_tag']>([
    'None',
    'Changes',
    'Approved',
    'Comment',
    'Person',
  ])('a push in %s runs a Round', tag => {
    expect(
      Review.decide({state: state(tag), event: RoundEvent.Plan()})
    ).toEqual(Result.succeed({to: state(tag), effects: [Effects.Run()]}))
  })

  test('a push to a pull request that stopped runs no Round', () => {
    expect(
      Review.decide({state: state('Stopped'), event: RoundEvent.Plan()})
    ).toEqual(Result.succeed({to: state('Stopped'), effects: [Effects.Stop()]}))
  })
})

describe('the state GitHub stores', () => {
  const COMMIT = Sha.make('c0ffee5'.padEnd(40, '0'))
  function review(reviewState: string, round: number, openBlockers = 0) {
    return {
      id: round,
      state: reviewState,
      marker: {round, commit: COMMIT, reviewers: {}, openBlockers},
    }
  }

  test.each<
    [string, Parameters<typeof Review.roundStateOf>[0], RoundState['_tag']]
  >([
    ['no Round', {rounds: [], labels: []}, 'None'],
    [
      'needs-human before any Round',
      {rounds: [], labels: ['needs-human']},
      'Person',
    ],
    [
      'the last Round approved',
      {rounds: [review('APPROVED', 1)], labels: []},
      'Approved',
    ],
    [
      'the last Round requested changes',
      {rounds: [review('CHANGES_REQUESTED', 1, 1)], labels: []},
      'Changes',
    ],
    [
      'the last Round commented',
      {rounds: [review('COMMENTED', 1)], labels: []},
      'Comment',
    ],
    [
      'the newest Round decides, in any order',
      {
        rounds: [review('APPROVED', 2), review('CHANGES_REQUESTED', 1, 1)],
        labels: [],
      },
      'Approved',
    ],
    [
      'needs-human over the last Round',
      {rounds: [review('APPROVED', 2)], labels: ['needs-human']},
      'Person',
    ],
    [
      'Round five with an open blocker stopped, also once a person removes needs-human',
      {rounds: [review('COMMENTED', 5, 1)], labels: []},
      'Stopped',
    ],
    [
      'Round five with no open blocker did not stop',
      {rounds: [review('APPROVED', 5)], labels: []},
      'Approved',
    ],
    [
      'an earlier Round at the limit does not decide',
      {rounds: [review('COMMENTED', 5, 1), review('APPROVED', 6)], labels: []},
      'Approved',
    ],
  ])('%s', (_, pull, expected) => {
    expect(Review.roundStateOf(pull)).toEqual(state(expected))
  })
})
