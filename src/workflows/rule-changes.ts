import type {WorkflowDefinition} from '../modules/workflow/main.ts'

import {Effect, Match, Result, Schema} from 'effect'

import {AgentHost} from '../modules/agent-host/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {
  Oxlint,
  ReleaseNotes,
  ReleaseReport,
  ReleaseUnread,
  RuleChangesReport,
  TooManyReleases,
  VersionRange,
} from '../modules/oxlint/main.ts'
import {ProjectRoot} from '../modules/project/main.ts'
import {Workflow} from '../modules/workflow/main.ts'

const Input = Schema.Struct({})
type Input = typeof Input.Type

const ReadRelease = Schema.Struct({
  release: ReleaseNotes,
  report: ReleaseReport,
})
type ReadRelease = typeof ReadRelease.Type

const State = Schema.TaggedUnion({
  Reading: {},
  Fetching: {range: VersionRange},
  Judging: {range: VersionRange, releases: Schema.Array(ReleaseNotes)},
  Rendering: {range: VersionRange, read: Schema.Array(ReadRelease)},
  Done: {result: RuleChangesReport},
})
type State = typeof State.Type

/** The oxlint-release-reader sessions that run at once. */
const JUDGE_CONCURRENCY = 4

/** The most releases one run reads, since each one is a model session. */
const MAX_RELEASES = 100

/** The file in the run folder that holds the report as Markdown. */
const REPORT_FILE = 'rule-changes.md'

/**
 * One Judge Step per release, keyed on its tag, its notes and the joined
 * agent, so a resumed run only reads the releases that never got a report.
 */
const judge = Effect.fn('RuleChanges.judge')(function* (release: ReleaseNotes) {
  const workflow = yield* Workflow
  const host = yield* AgentHost
  const agents = yield* DomainSpecificAgents
  const {key} = yield* agents.join({agent: Oxlint.releaseReader.id})
  const report = yield* workflow.step(
    {
      name: 'judge',
      input: {tag: release.tag, notes: release.notes, agent: key},
      success: ReleaseReport,
      version: 1,
    },
    host.run(Oxlint.releaseSession(release)).pipe(
      Effect.catchTag('AgentHost.StepIncomplete', incomplete =>
        Effect.fail(
          new ReleaseUnread({
            version: release.version,
            reason: incomplete.reason,
          })
        )
      )
    )
  )
  return {release, report} satisfies ReadRelease
})

/**
 * Reads every release before it fails on the first that gave no report, so
 * each release that did read keeps its Step Record for the next run; any
 * other failure, such as a host with no model key, ends the run at once.
 */
const judgeAll = Effect.fn('RuleChanges.judgeAll')(function* (
  releases: readonly ReleaseNotes[]
) {
  const results = yield* Effect.forEach(
    releases,
    release =>
      judge(release).pipe(
        Effect.map(read => Result.succeed(read)),
        Effect.catchTag('Oxlint.ReleaseUnread', unread =>
          unread.pipe(Result.fail, Effect.succeed)
        )
      ),
    {concurrency: JUDGE_CONCURRENCY}
  )
  const read: ReadRelease[] = []
  for (const result of results) {
    if (Result.isFailure(result)) return yield* result.failure
    read.push(result.success)
  }
  return read
})

interface NextInput {
  readonly state: State
  readonly input: Input
}

const next = Effect.fn('RuleChanges.next')(function* (machine: NextInput) {
  const {state} = machine
  const workflow = yield* Workflow
  const oxlint = yield* Oxlint

  return yield* Match.valueTags(state, {
    Reading: () =>
      Effect.gen(function* () {
        const directory = yield* Workflow.Directory
        const range = yield* oxlint.versions({
          root: ProjectRoot.make(directory),
        })
        return State.cases.Fetching.make({range})
      }),
    Fetching: ({range}) =>
      workflow
        .step(
          {
            name: 'fetch',
            input: range,
            success: Schema.Array(ReleaseNotes),
            version: 1,
          },
          oxlint.releaseNotes(range)
        )
        .pipe(
          Effect.filterOrFail(
            releases => releases.length <= MAX_RELEASES,
            releases =>
              new TooManyReleases({
                ...range,
                releases: releases.length,
                limit: MAX_RELEASES,
              })
          ),
          Effect.map(releases =>
            releases.length === 0
              ? State.cases.Rendering.make({range, read: []})
              : State.cases.Judging.make({range, releases})
          )
        ),
    Judging: ({range, releases}) =>
      judgeAll(releases).pipe(
        Effect.map(read => State.cases.Rendering.make({range, read}))
      ),
    Rendering: ({range, read}) =>
      Effect.gen(function* () {
        const result = Oxlint.render({range, read})
        yield* workflow.artifact({
          name: REPORT_FILE,
          text: `${Oxlint.markdown(result)}\n`,
        })
        return State.cases.Done.make({result})
      }),
    Done: current => Effect.succeed(current),
  })
})

const run = Effect.fn('RuleChanges.run')(function* (input: Input) {
  let state: State = State.cases.Reading.make({})
  while (state._tag !== 'Done') state = yield* next({state, input})
  return state.result
})

export const RuleChanges = {
  name: 'rule-changes',
  summary:
    'Sort the rules each oxlint release after the reviewed version changed into four lists, up to the installed oxlint',
  input: Input,
  result: RuleChangesReport,
  run,
} satisfies WorkflowDefinition<typeof Input, typeof RuleChangesReport>
