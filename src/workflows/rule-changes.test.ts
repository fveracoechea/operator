import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Option, Runtime} from 'effect'

import {lockfile, release, serve} from '../fixtures/oxlint-releases.ts'
import {
  EMPTY,
  layerAnswering,
  PAGES,
  REPORTS,
  reviewedProject,
} from '../fixtures/rule-changes.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {AgentHost, HostFailed} from '../modules/agent-host/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Git} from '../modules/git/main.ts'
import {Oxlint} from '../modules/oxlint/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {RuleChanges} from './rule-changes.ts'

interface RunOnInput {
  readonly cwd: string
  readonly url: string
}

/** Runs the Workflow on the project with the releases at `url`. */
const runOn = Effect.fn('RuleChangesTest.runOn')(function* (input: RunOnInput) {
  const workflow = yield* Workflow
  const run = workflow
    .run({definition: RuleChanges, input: {}})
    .pipe(Effect.map(Workflow.finished))
  return yield* run.pipe(
    Effect.provideService(Workflow.Directory, input.cwd),
    Effect.provideService(Oxlint.ReleasesUrl, input.url)
  )
})

/** The 101 releases after the reviewed 1.95.0, oldest first. */
const MANY = Array.from({length: 101}, (_, at) =>
  release(`oxlint_v1.${96 + at}.0`)
)

describe('RuleChanges', () => {
  test('reads each release after the reviewed version once, and writes the merged lists to rule-changes.md', async () => {
    const asked: string[] = []
    await EffectTest.runLive({
      layer: layerAnswering(tag => REPORTS[tag], asked),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0')
        const served = yield* serve({pages: PAGES})
        const run = yield* runOn({cwd, url: served.url})
        expect(asked.toSorted()).toEqual(['oxlint_v1.96.0', 'oxlint_v1.97.0'])
        const result: unknown = run.result
        expect(result).toEqual({
          reviewed: '1.95.0',
          installed: '1.97.0',
          releases: ['1.96.0', '1.97.0'],
          added: [
            {
              rule: 'eslint/no-foo',
              versions: ['1.96.0'],
              summaries: ['Reports foo.'],
            },
          ],
          updated: [],
          fixed: [
            {
              rule: 'react/no-bar',
              versions: ['1.96.0', '1.97.0'],
              summaries: ['No longer crashes.', 'Fewer false positives.'],
            },
          ],
          deprecated: [],
          dropped: 1,
        })
        const written = yield* Files.readText(`${run.folder}/rule-changes.md`)
        expect(Option.getOrThrow(written)).toBe(
          `${Oxlint.markdown(run.result)}\n`
        )
      }),
    })
  })

  test('drops an entry whose commit is not in its own release notes, and counts it', async () =>
    EffectTest.runLive({
      layer: layerAnswering(tag =>
        tag === 'oxlint_v1.97.0'
          ? {
              ...EMPTY,
              added: [
                {
                  rule: 'eslint/no-foo',
                  commit: 'abc1234',
                  summary: 'Cited from 1.96.0.',
                },
                {
                  rule: 'eslint/no-qux',
                  commit: '1234ab',
                  summary: 'A hash prefix.',
                },
                {
                  rule: 'eslint/no-quux',
                  commit: 'linter',
                  summary: 'Not a hash.',
                },
              ],
            }
          : EMPTY
      ),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0')
        const served = yield* serve({pages: PAGES})
        const run = yield* runOn({cwd, url: served.url})
        expect(run.result.added).toEqual([])
        expect(run.result.dropped).toBe(3)
      }),
    }))

  test('an empty range writes one line naming both versions, and calls no model', async () => {
    const asked: string[] = []
    await EffectTest.runLive({
      layer: layerAnswering(tag => REPORTS[tag], asked),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.97.0')
        const served = yield* serve({pages: PAGES})
        const run = yield* runOn({cwd, url: served.url})
        expect(asked).toEqual([])
        expect(run.result.releases).toEqual([])
        const written = yield* Files.readText(`${run.folder}/rule-changes.md`)
        expect(Option.getOrThrow(written)).toBe(
          'No oxlint release lies after the reviewed 1.97.0 and up to the installed 1.97.0.\n'
        )
      }),
    })
  })

  test('a range with no oxlint release in it calls no model', async () => {
    const asked: string[] = []
    await EffectTest.runLive({
      layer: layerAnswering(tag => REPORTS[tag], asked),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0', '1.95.1')
        const served = yield* serve({pages: PAGES})
        const run = yield* runOn({cwd, url: served.url})
        expect(asked).toEqual([])
        expect(served.requests).toHaveLength(1)
        expect(run.result.releases).toEqual([])
      }),
    })
  })

  test('a project with no reviewed version exits 3 before it fetches or reads', async () => {
    const asked: string[] = []
    await EffectTest.runLive({
      layer: layerAnswering(tag => REPORTS[tag], asked),
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          `printf '%s' '${lockfile('1.97.0').replaceAll('\n', ' ')}' > bun.lock`,
          "printf '{}' > package.json",
        ])
        const served = yield* serve({pages: PAGES})
        const error = yield* runOn({cwd, url: served.url}).pipe(Effect.flip)
        expect(error._tag).toBe('Oxlint.NotConfigured')
        expect(Runtime.getErrorExitCode(error)).toBe(3)
        expect(served.requests).toEqual([])
        expect(asked).toEqual([])
      }),
    })
  })

  test('a non-2xx answer from GitHub exits 1 and reads nothing', async () => {
    const asked: string[] = []
    await EffectTest.runLive({
      layer: layerAnswering(tag => REPORTS[tag], asked),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0')
        const served = yield* serve({pages: PAGES, status: 502})
        const error = yield* runOn({cwd, url: served.url}).pipe(Effect.flip)
        expect(error._tag).toBe('Oxlint.ReleasesUnreachable')
        expect(Runtime.getErrorExitCode(error)).toBe(1)
        expect(asked).toEqual([])
      }),
    })
  })

  test('a session that ends without a valid report exits 1 and names the release', async () =>
    EffectTest.runLive({
      layer: layerAnswering(tag =>
        tag === 'oxlint_v1.97.0' ? undefined : REPORTS[tag]
      ),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0')
        const served = yield* serve({pages: PAGES})
        const error = yield* runOn({cwd, url: served.url}).pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'Oxlint.ReleaseUnread',
          version: '1.97.0',
          reason: 'no-report',
        })
        expect(error.message).toContain('oxlint 1.97.0')
        expect(Runtime.getErrorExitCode(error)).toBe(1)
      }),
    }))

  test('a resumed run reads again only the release that gave no report', async () => {
    const asked: string[] = []
    let failing = true
    await EffectTest.runLive({
      layer: layerAnswering(
        tag => (failing && tag === 'oxlint_v1.96.0' ? undefined : REPORTS[tag]),
        asked
      ),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0')
        const served = yield* serve({pages: PAGES})
        yield* runOn({cwd, url: served.url}).pipe(Effect.flip)
        expect(asked.toSorted()).toEqual(['oxlint_v1.96.0', 'oxlint_v1.97.0'])
        failing = false
        asked.length = 0
        const run = yield* runOn({cwd, url: served.url})
        expect(asked).toEqual(['oxlint_v1.96.0'])
        expect(served.requests).toHaveLength(1)
        const releases: unknown = run.result.releases
        expect(releases).toEqual(['1.96.0', '1.97.0'])
      }),
    })
  })

  test('a strict run replays the fetch and every release from their records', async () => {
    const asked: string[] = []
    await EffectTest.runLive({
      layer: layerAnswering(tag => REPORTS[tag], asked),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0')
        const served = yield* serve({pages: PAGES})
        const first = yield* runOn({cwd, url: served.url})
        const replayed = yield* runOn({cwd, url: served.url}).pipe(
          Effect.provideService(Workflow.Records, 'strict')
        )
        expect(replayed.result).toEqual(first.result)
        expect(asked).toHaveLength(2)
        expect(served.requests).toHaveLength(1)
      }),
    })
  })

  test('a run under another Profile reads every release again', async () => {
    const asked: string[] = []
    await EffectTest.runLive({
      layer: layerAnswering(tag => REPORTS[tag], asked),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0')
        const served = yield* serve({pages: PAGES})
        yield* runOn({cwd, url: served.url}).pipe(
          Effect.provideService(DomainSpecificAgents.Profile, 'ci')
        )
        yield* runOn({cwd, url: served.url}).pipe(
          Effect.provideService(DomainSpecificAgents.Profile, 'local')
        )
        expect(asked).toHaveLength(4)
      }),
    })
  })

  test('a host failure ends the run at once, with no session for the releases still waiting', async () => {
    let sessions = 0
    const host = Layer.mock(AgentHost, {
      run: () =>
        Effect.suspend(() => {
          sessions += 1
          return Effect.fail(
            new HostFailed({operation: 'prompt', reason: 'no model key'})
          )
        }),
    })
    await EffectTest.runLive({
      layer: Layer.mergeAll(
        Workflow.layerMemory,
        Oxlint.layer,
        host,
        DomainSpecificAgents.layer({agents: [Oxlint.releaseReader]})
      ).pipe(Layer.provideMerge(Git.layer)),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0', '1.107.0')
        const served = yield* serve({pages: [MANY.slice(0, 12)]})
        const error = yield* runOn({cwd, url: served.url}).pipe(Effect.flip)
        expect(error._tag).toBe('AgentHost.HostFailed')
        expect(sessions).toBeLessThanOrEqual(4)
      }),
    })
  })

  test('a range of more than 100 releases exits 1 and reads none of them', async () => {
    const asked: string[] = []
    await EffectTest.runLive({
      layer: layerAnswering(() => EMPTY, asked),
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0', '1.196.0')
        const served = yield* serve({pages: [MANY]})
        const error = yield* runOn({cwd, url: served.url}).pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'Oxlint.TooManyReleases',
          releases: 101,
          limit: 100,
        })
        expect(Runtime.getErrorExitCode(error)).toBe(1)
        expect(asked).toEqual([])
      }),
    })
  })
})
