import type {ReviewerId} from '../../src/modules/review/main.ts'
import type {Fixture, Kind} from './judge.ts'

import {Effect, Schema} from 'effect'

import {PackageRoot} from '../../src/lib/package-root.ts'
import {Skills} from '../../src/modules/skills/main.ts'

/** Each Reviewer's folder of `base.diff`, `flag.diff` and `pass.diff`. */
export const SMOKE_SET_FOLDER = `${PackageRoot.path}/tooling/opinion-fixtures/smoke-set`

interface Entry {
  readonly reviewer: ReviewerId
  readonly topic: string
  readonly anchor: string
}

/** The opinion each Reviewer's flag diff breaks and its pass diff keeps. */
const ENTRIES: readonly Entry[] = [
  {
    reviewer: 'review-correctness',
    topic: 'web-platform',
    anchor: 'render-dates-on-the-viewers-clock-and-zone',
  },
  {
    reviewer: 'review-frontend-quality',
    topic: 'react-and-typescript',
    anchor: 'remove-the-effect-that-does-not-need-to-exist',
  },
  {
    reviewer: 'review-architecture',
    topic: 'architecture',
    anchor: 'import-from-the-file-that-defines-the-code-not-through-a-barrel',
  },
  {
    reviewer: 'review-performance',
    topic: 'client-state',
    anchor: 'refetch-a-rare-event-on-window-focus-not-by-polling',
  },
  {
    reviewer: 'review-accessibility',
    topic: 'design-systems',
    anchor: 'never-let-color-carry-meaning-alone',
  },
]

const KINDS = ['flag', 'pass'] as const

/** A Reviewer's folder name in the smoke set, its id without `review-`. */
export function folderOf(reviewer: ReviewerId) {
  return reviewer.replace(/^review-/u, '')
}

function idOf(entry: Entry, kind: Kind) {
  return `${folderOf(entry.reviewer)}:${kind}`
}

/** Every fixture's id, `<reviewer folder>:<flag or pass>`, in smoke-set order. */
export const FIXTURE_IDS = ENTRIES.flatMap(entry =>
  KINDS.map(kind => idOf(entry, kind))
)

/** A fixture's id, so a name that is no fixture fails to decode. */
export const FixtureId = Schema.Literals(FIXTURE_IDS)
export type FixtureId = typeof FixtureId.Type

const headingOf = Effect.fn('SmokeSet.headingOf')(function* (entry: Entry) {
  const skills = yield* Skills
  const topics = yield* skills.opinionTopics
  const topic = topics.find(({name}) => name === entry.topic)
  const opinions =
    topic === undefined ? [] : (yield* skills.topicFile(topic)).opinions
  const opinion = opinions.find(({anchor}) => anchor === entry.anchor)
  if (opinion === undefined)
    return yield* Effect.die(
      new Error(
        `The smoke set names ${entry.topic}#${entry.anchor}, which is no opinion in the engineering-opinions skill.`
      )
    )
  return opinion.heading
})

/** Every fixture of the smoke set, with its opinion's heading at this operator. */
const load = Effect.gen(function* () {
  const headed = yield* Effect.forEach(ENTRIES, entry =>
    Effect.map(headingOf(entry), opinion => ({entry, opinion}))
  )
  return headed.flatMap(({entry, opinion}) =>
    KINDS.map((kind): Fixture => ({
      id: `${folderOf(entry.reviewer)}:${kind}`,
      reviewer: entry.reviewer,
      kind,
      opinion,
    }))
  )
})

interface PickInput {
  readonly fixtures: readonly Fixture[]
  readonly ids: readonly FixtureId[]
}

/** The fixtures the ids name, in smoke-set order. */
function pick(input: PickInput) {
  const {fixtures, ids} = input
  return fixtures.filter(({id}) => ids.some(picked => picked === id))
}

/** The smoke set: one flag and one pass diff per opinion-based Reviewer. */
export const SmokeSet = {load, pick}
