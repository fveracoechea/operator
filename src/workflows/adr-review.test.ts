import type {Script} from '../fixtures/adr-review.ts'
import type {RunInput} from '../modules/agent-host/main.ts'
import type {
  ProfileName,
  ReportSchema,
} from '../modules/domain-specific-agents/main.ts'
import type {GhInput, GhResult} from '../modules/github/main.ts'
import type {RecordsMode} from '../modules/workflow/main.ts'
import type {Layer, Scope} from 'effect'

import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {
  ADDS_THREE,
  BASE,
  BLOCKER,
  MARKER,
  NOTE,
  adrText,
  conversationGh,
  isWrite,
  project,
  reviewLayer,
} from '../fixtures/adr-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Sha} from '../modules/git/main.ts'
import {GitHub} from '../modules/github/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {AdrReview} from './adr-review.ts'

const HEAD = Sha.make('0123456789abcdef0123456789abcdef01234567')

const TARGET = {_tag: 'WorkingTree', base: 'main'} as const

const PUBLISH = {
  number: 42,
  head: HEAD,
  runUrl: 'https://github.com/o/r/actions/runs/1',
}

/** A `gh` that fails every call, for a run that must not reach GitHub. */
function noGh(calls: GhInput[]) {
  return (input: GhInput) => {
    calls.push(input)
    return Effect.succeed<GhResult>({exitCode: 1, stdout: '', stderr: 'no'})
  }
}

interface ReviewInput {
  readonly cwd: string
  readonly input: typeof AdrReview.input.Type
  readonly gh: (input: GhInput) => Effect.Effect<GhResult>
  readonly steps?: readonly string[]
  readonly handOff?: boolean
  readonly profile?: ProfileName
  readonly records?: RecordsMode
}

/** One run of the Workflow in `cwd`, as a CI job or a developer runs it. */
const job = Effect.fn('AdrReviewTest.job')(function* (
  reviewInput: ReviewInput
) {
  const {cwd, input, gh, steps, handOff = false} = reviewInput
  const workflow = yield* Workflow
  return yield* workflow
    .run({definition: AdrReview, input})
    .pipe(
      Effect.provideService(Workflow.Directory, cwd),
      Effect.provideService(
        Workflow.Steps,
        steps === undefined ? Option.none() : Option.some(steps)
      ),
      Effect.provideService(Workflow.HandOff, handOff),
      Effect.provideService(Workflow.Records, reviewInput.records ?? 'resume'),
      Effect.provideService(GitHub.Gh, gh),
      Effect.provideService(
        DomainSpecificAgents.Profile,
        reviewInput.profile ?? 'ci'
      )
    )
})

/** A run that no hand-off ends. */
function review(reviewInput: ReviewInput) {
  return Effect.map(job(reviewInput), Workflow.finished)
}

type Services = Layer.Success<ReturnType<typeof reviewLayer>>

/** Runs a test body on a fresh layer whose adr-critic follows the script. */
async function scenario<E>(
  script: Script,
  body: (
    calls: RunInput<ReportSchema>[]
  ) => Effect.Effect<void, E, Services | Scope.Scope>
) {
  const calls: RunInput<ReportSchema>[] = []
  return EffectTest.runLive({
    layer: reviewLayer({script, calls}),
    effect: body(calls),
  })
}

describe('the adr-review Workflow', () => {
  test('ends as no-changes, with no adr-critic, when no ADR changed', async () =>
    scenario({report: {adrs: []}}, calls =>
      Effect.gen(function* () {
        const cwd = yield* project({
          base: BASE,
          head: {'src/a.ts': 'export const a = 2\n'},
        })
        const gh: GhInput[] = []
        const {result} = yield* review({
          cwd,
          input: {target: TARGET, skip: 'A fork.'},
          gh: noGh(gh),
        })
        expect(result.outcome).toEqual({_tag: 'NoChanges'})
        expect(calls).toEqual([])
        expect(gh).toEqual([])
      })
    ))

  test('ends as skipped when the caller skips a change to an ADR', async () =>
    scenario({report: {adrs: []}}, calls =>
      Effect.gen(function* () {
        const cwd = yield* project(ADDS_THREE)
        const {result} = yield* review({
          cwd,
          input: {target: TARGET, skip: 'No model key on a fork.'},
          gh: noGh([]),
        })
        expect(result.outcome).toEqual({
          _tag: 'Skipped',
          reason: 'No model key on a fork.',
        })
        expect(calls).toEqual([])
      })
    ))

  test('passes on notes alone, and writes every finding to the report', async () =>
    scenario(
      {report: {adrs: [{path: 'docs/adr/0003-three.md', findings: [NOTE]}]}},
      calls =>
        Effect.gen(function* () {
          const cwd = yield* project(ADDS_THREE)
          const {result} = yield* review({
            cwd,
            input: {target: TARGET},
            gh: noGh([]),
          })
          expect(result.outcome).toEqual({
            _tag: 'Pass',
            adrs: [{path: 'docs/adr/0003-three.md', findings: [NOTE]}],
          })
          expect(calls.map(({agent}) => agent)).toEqual(['adr-critic'])
          const report = yield* Files.readText(result.report)
          expect(report._tag === 'Some' && report.value).toContain(
            '- **Note** (house shape): "Three". A title that states the decision.'
          )
        })
    ))

  test('fails exactly when the adr-critic reports a Blocking rename-test finding', async () =>
    scenario(
      {report: {adrs: [{path: 'docs/adr/0003-three.md', findings: [BLOCKER]}]}},
      () =>
        Effect.gen(function* () {
          const cwd = yield* project({
            base: BASE,
            head: {
              'docs/adr/0003-three.md': adrText(
                '0003',
                'Three',
                `\n## Decision\n\n${BLOCKER.quote}\n`
              ),
            },
          })
          const {result} = yield* review({
            cwd,
            input: {target: TARGET},
            gh: noGh([]),
          })
          expect(result.outcome._tag).toBe('Fail')
          const report = yield* Files.readText(result.report)
          expect(report._tag === 'Some' && report.value).toContain(
            '**Blocking** (rename test): "src/cache.ts holds the cache."'
          )
        })
    ))

  test('fails on the numbering Verification Step, whatever the adr-critic says', async () =>
    scenario(
      {report: {adrs: [{path: 'docs/adr/0004-four.md', findings: []}]}},
      () =>
        Effect.gen(function* () {
          const cwd = yield* project({
            base: BASE,
            head: {'docs/adr/0004-four.md': adrText('0004', 'Four')},
          })
          const {result} = yield* review({
            cwd,
            input: {target: TARGET},
            gh: noGh([]),
          })
          expect(result.outcome).toEqual({
            _tag: 'Fail',
            adrs: [
              {path: 'docs/adr/0004-four.md', findings: []},
              {
                path: 'docs/adr',
                findings: [
                  {
                    severity: 'blocking',
                    check: 'numbering',
                    quote: '0001, 0002, 0004',
                    requires:
                      'ADRs are numbered from 0001 with no gaps, and 0003 is missing.',
                  },
                ],
              },
            ],
          })
        })
    ))

  test('ends as not-run when the adr-critic gives no valid report, and records no judgment', async () =>
    scenario({incomplete: 'no-report'}, calls =>
      Effect.gen(function* () {
        const cwd = yield* project(ADDS_THREE)
        const first = yield* review({
          cwd,
          input: {target: TARGET},
          gh: noGh([]),
        })
        expect(first.result.outcome).toEqual({
          _tag: 'NotRun',
          reason:
            'adr-critic ended session ses_test without a valid report: no-report.',
        })
        const strict = yield* review({
          cwd,
          input: {target: TARGET},
          gh: noGh([]),
          records: 'strict',
        }).pipe(Effect.flip)
        expect(strict).toMatchObject({
          _tag: 'Workflow.StepRecordMissing',
          step: 'judge',
        })
        expect(calls).toHaveLength(1)
      })
    ))

  test('ends as not-run when the host cannot start', async () =>
    scenario({hostFailed: 'no provider'}, () =>
      Effect.gen(function* () {
        const cwd = yield* project(ADDS_THREE)
        const {result} = yield* review({
          cwd,
          input: {target: TARGET},
          gh: noGh([]),
        })
        expect(result.outcome).toEqual({
          _tag: 'NotRun',
          reason: 'The OpenCode host failed to start: no provider',
        })
      })
    ))

  test('replays every Step on a second run, and judges again under another Profile', async () =>
    scenario({report: {adrs: []}}, calls =>
      Effect.gen(function* () {
        const cwd = yield* project(ADDS_THREE)
        const input = {target: TARGET}
        yield* review({cwd, input, gh: noGh([])})
        yield* review({cwd, input, gh: noGh([])})
        expect(calls).toHaveLength(1)
        yield* review({cwd, input, gh: noGh([]), profile: 'local'})
        expect(calls).toHaveLength(2)
      })
    ))
})

describe('the adr-review Workflow in CI', () => {
  test('the review job hands publishing on, and the poster job replays it and posts the failure', async () =>
    scenario(
      {report: {adrs: [{path: 'docs/adr/0003-three.md', findings: [BLOCKER]}]}},
      calls =>
        Effect.gen(function* () {
          const cwd = yield* project(ADDS_THREE)
          const input = {target: TARGET, publish: PUBLISH}
          const reviewGh: GhInput[] = []
          const handed = yield* job({
            cwd,
            input,
            gh: noGh(reviewGh),
            steps: ['diff', 'numbering', 'judge'],
            handOff: true,
          })
          expect(handed).toMatchObject({
            _tag: 'HandedOff',
            step: 'publish',
          })
          expect(reviewGh).toEqual([])
          const poster = conversationGh([])
          const {result} = yield* review({
            cwd,
            input,
            gh: poster.gh,
            steps: ['publish'],
          })
          expect(calls).toHaveLength(1)
          expect(result.published).toBe('created')
          expect(poster.writes).toEqual([
            {
              method: 'POST',
              path: 'repos/{owner}/{repo}/issues/42/comments',
              body: [
                '## ADR review',
                '',
                '### docs/adr/0003-three.md',
                '',
                '- **Blocking** (rename test): "src/cache.ts holds the cache.". A Decision that names no file.',
                '',
                '_Reviewed `0123456`._',
                '',
                MARKER,
              ].join('\n'),
            },
          ])
        })
    ))

  test('the poster job posts a review that did not complete when the review job left no judgment', async () =>
    scenario({incomplete: 'timeout'}, () =>
      Effect.gen(function* () {
        const cwd = yield* project(ADDS_THREE)
        const input = {target: TARGET, publish: PUBLISH}
        yield* job({
          cwd,
          input,
          gh: noGh([]),
          steps: ['diff', 'numbering', 'judge'],
          handOff: true,
        }).pipe(Effect.ignore)
        const poster = conversationGh([])
        const {result} = yield* review({
          cwd,
          input,
          gh: poster.gh,
          steps: ['publish'],
        })
        expect(result.outcome).toEqual({
          _tag: 'NotRun',
          reason:
            'The review job left no record of its judge Step, so it did not finish. Its log says why.',
        })
        expect(poster.writes.map(({body}) => body)).toEqual([
          [
            '## ADR review',
            '',
            ':warning: **This review did not complete for `0123456`.**',
            '',
            'Reason: The review job left no record of its judge Step, so it did not finish. Its log says why.',
            '',
            'See [the workflow run](https://github.com/o/r/actions/runs/1).',
            '',
            MARKER,
          ].join('\n'),
        ])
      })
    ))

  test('a local run writes its folder and never writes to GitHub', async () =>
    scenario(
      {report: {adrs: [{path: 'docs/adr/0003-three.md', findings: [BLOCKER]}]}},
      () =>
        Effect.gen(function* () {
          const cwd = yield* project(ADDS_THREE)
          const gh: GhInput[] = []
          const {folder, result} = yield* review({
            cwd,
            input: {target: TARGET},
            gh: noGh(gh),
            profile: 'local',
          })
          const files = yield* Files.glob({cwd: folder, pattern: '*'})
          expect(files).toEqual(['adr-review.md', 'input.json', 'result.json'])
          expect(result.published).toBeUndefined()
          expect(gh.filter(call => isWrite(call))).toEqual([])
        })
    ))

  test('a local run with a pull request to publish to fails before any Step, and never reaches GitHub', async () =>
    scenario(
      {report: {adrs: [{path: 'docs/adr/0003-three.md', findings: [BLOCKER]}]}},
      calls =>
        Effect.gen(function* () {
          const cwd = yield* project(ADDS_THREE)
          const poster = conversationGh([])
          const error = yield* review({
            cwd,
            input: {target: TARGET, publish: PUBLISH},
            gh: poster.gh,
            profile: 'local',
          }).pipe(Effect.flip)
          expect(error).toMatchObject({_tag: 'Adr.PublishNeedsCi'})
          expect(error.message).toContain('--profile ci')
          expect(poster.writes).toEqual([])
          expect(calls).toEqual([])
        })
    ))
})
