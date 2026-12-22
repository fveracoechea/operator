import type {Routes} from './fixture.ts'

import {afterEach, describe, expect, test} from 'bun:test'
import {Effect} from 'effect'
import {TestClock, TestConsole} from 'effect/testing'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {EffectTest} from '../../src/lib/effect-test.ts'
import {Skills} from '../../src/modules/skills/main.ts'
import {
  OPINION,
  answer,
  finding,
  ledgerGh,
  ledgerSettings,
  pull,
  requestOf,
  searchAnswer,
  thread,
  variablesOf,
} from './fixture.ts'
import {THRESHOLDS} from './ledger.ts'
import {reviewLedger} from './main.ts'

const OPERATOR = 'fveracoechea/operator'
const SLUG =
  'lint-skills-tooling-engineering-opinions-architecture-ship-the-finished-use-case'
const BRANCH = `review-ledger/${SLUG}`

/** Enough fixed findings under one operator opinion to pass the lint threshold. */
const FIXED = Array.from({length: THRESHOLDS.lint.count}, (_, index) =>
  pull(index + 1, [thread(index + 1)])
)

const SEARCH: Routes = {graphql: () => ({body: searchAnswer(FIXED)})}

const OPENS: Routes = {
  [`GET repos/${OPERATOR}/git/ref/heads/main`]: () => ({
    body: {object: {sha: 'a'.repeat(40)}},
  }),
  [`GET repos/${OPERATOR}/pulls?state=all&head=${encodeURIComponent(`fveracoechea:${BRANCH}`)}`]:
    () => ({body: []}),
  [`POST repos/${OPERATOR}/git/refs`]: () => ({body: {}}),
  [`PUT repos/${OPERATOR}/contents/docs/review-ledger/${SLUG}.md`]: () => ({
    body: {},
  }),
  [`POST repos/${OPERATOR}/pulls`]: () => ({
    body: {html_url: 'https://github.com/fveracoechea/operator/pull/10'},
  }),
}

let folder: string | undefined

function summaryFile() {
  folder = mkdtempSync(join(tmpdir(), 'review-ledger-'))
  return join(folder, 'summary.md')
}

afterEach(() => {
  if (folder !== undefined) rmSync(folder, {recursive: true, force: true})
  folder = undefined
})

interface RunInput {
  readonly routes: Routes
  readonly publish: boolean
  readonly settings?: Readonly<Record<string, string | undefined>>
}

function run(input: RunInput) {
  const gh = ledgerGh(input.routes)
  return Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse('2026-11-02T06:35:00Z'))
    const exit = yield* reviewLedger({publish: input.publish}).pipe(
      ledgerSettings({
        gh,
        ...(input.settings ? {settings: input.settings} : {}),
      }),
      Effect.exit
    )
    return {exit, calls: gh.calls, stdout: yield* TestConsole.logLines}
  })
}

interface GhCall {
  readonly args: readonly string[]
}

function writesOf(calls: readonly GhCall[]) {
  return calls
    .map(call => requestOf({cwd: '.', ...call}))
    .filter(request => !request.startsWith('GET ') && request !== 'graphql')
}

describe('a run without --publish', () => {
  test('counts the window, prints the counts and the proposals it would open, and writes nothing to GitHub', async () => {
    const {exit, calls, stdout} = await EffectTest.run({
      layer: Skills.layer,
      effect: run({routes: SEARCH, publish: false}),
    })
    expect(exit._tag).toBe('Success')
    expect(writesOf(calls)).toEqual([])
    const printed = stdout.join('\n')
    expect(printed).toContain(
      'No pull request had an agent review round in this window.'
    )
    expect(printed).toContain('| review-architecture | 5 | 5 | 0 | 0 |')
    expect(printed).toContain(
      `| [Ship the finished use case](https://github.com/fveracoechea/operator/blob/main/skills/tooling/engineering-opinions/architecture.md#ship-the-finished-use-case) | 5 | 0 | 0 |`
    )
    expect(printed).toContain(
      'This run has no `--publish`, so it opens no pull request for these proposals:'
    )
    expect(printed).toContain(
      `- lint proposal for "Ship the finished use case", \`${SLUG}\``
    )
  })

  test('reads the pull requests updated in the last 28 days of each repository, with the read token', async () => {
    const {calls} = await EffectTest.run({
      layer: Skills.layer,
      effect: run({
        routes: {graphql: () => ({body: searchAnswer([])})},
        publish: false,
        settings: {LEDGER_REPOS: 'terzo-ai/cerebro, terzo-ai/atlas'},
      }),
    })
    expect(calls.map(call => variablesOf(call).q).sort()).toEqual([
      'repo:terzo-ai/atlas is:pr updated:>=2026-10-05',
      'repo:terzo-ai/cerebro is:pr updated:>=2026-10-05',
    ])
    expect(calls.map(call => call.env)).toEqual([
      {GH_TOKEN: 'read-token'},
      {GH_TOKEN: 'read-token'},
    ])
  })

  test("with no token set, as on a developer's machine, gh reads with its own login", async () => {
    const {calls} = await EffectTest.run({
      layer: Skills.layer,
      effect: run({
        routes: SEARCH,
        publish: false,
        settings: {READ_TOKEN: undefined, WRITE_TOKEN: undefined},
      }),
    })
    expect(calls.map(call => call.env)).toEqual([undefined])
  })

  test('names each read a GitHub page limit cut short as a warning', async () => {
    const [first] = FIXED
    const cut = {
      ...searchAnswer(first ? [first] : []).data.search.nodes[0],
      reviews: {pageInfo: {hasNextPage: true}, nodes: []},
    }
    const {stdout} = await EffectTest.run({
      layer: Skills.layer,
      effect: run({
        routes: {graphql: () => ({body: searchAnswer([cut])})},
        publish: false,
      }),
    })
    expect(stdout).toContain(
      '::warning title=Review ledger::https://github.com/terzo-ai/cerebro/pull/1 has more than 50 reviews, and the ledger reads the first 50.'
    )
  })
})

describe('a run with --publish', () => {
  test('writes the counts to the job summary, then opens each proposal with the write token and adds what it did', async () => {
    const summary = summaryFile()
    const {exit, calls} = await EffectTest.run({
      layer: Skills.layer,
      effect: run({
        routes: {...SEARCH, ...OPENS},
        publish: true,
        settings: {GITHUB_STEP_SUMMARY: summary},
      }),
    })
    expect(exit._tag).toBe('Success')
    expect(writesOf(calls)).toEqual([
      `POST repos/${OPERATOR}/git/refs`,
      `PUT repos/${OPERATOR}/contents/docs/review-ledger/${SLUG}.md`,
      `POST repos/${OPERATOR}/pulls`,
    ])
    expect(
      calls
        .filter(call => requestOf(call) !== 'graphql')
        .every(call => call.env?.GH_TOKEN === 'write-token')
    ).toBe(true)
    const text = readFileSync(summary, 'utf8')
    expect(text).toContain(
      'The job opens or updates a pull request for each proposal:'
    )
    expect(text.trimEnd().split('\n').at(-1)).toBe(
      '- lint proposal for "Ship the finished use case": opened, https://github.com/fveracoechea/operator/pull/10'
    )
  })

  test('a publish failure fails the run, and the counts are already in the job summary', async () => {
    const summary = summaryFile()
    const {exit} = await EffectTest.run({
      layer: Skills.layer,
      effect: run({
        routes: {
          ...SEARCH,
          ...OPENS,
          [`POST repos/${OPERATOR}/git/refs`]: () => ({
            exitCode: 1,
            stderr: 'gh: Resource not accessible by integration (HTTP 403)',
          }),
        },
        publish: true,
        settings: {GITHUB_STEP_SUMMARY: summary},
      }),
    })
    expect(exit._tag).toBe('Failure')
    const text = readFileSync(summary, 'utf8')
    expect(text).toContain('| review-architecture | 5 | 5 | 0 | 0 |')
    expect(text).toContain(`- lint proposal for "Ship the finished use case"`)
    expect(text).not.toContain(': opened')
  })

  test('a publish failure on the first proposal leaves the second unwritten', async () => {
    const second = FIXED.map((_, index) =>
      pull(index + 11, [
        thread(index + 11, {
          comments: [
            finding(`${OPINION}-twice`, {label: 'Ship it twice'}),
            answer('fixed'),
          ],
        }),
      ])
    )
    const {exit, calls, stdout} = await EffectTest.run({
      layer: Skills.layer,
      effect: run({
        routes: {
          graphql: () => ({body: searchAnswer([...FIXED, ...second])}),
          [`GET repos/${OPERATOR}/git/ref/heads/main`]: () => ({
            body: {object: {sha: 'a'.repeat(40)}},
          }),
          [`GET repos/${OPERATOR}/pulls?state=all&head=${encodeURIComponent(`fveracoechea:${BRANCH}`)}`]:
            () => ({body: []}),
          [`GET repos/${OPERATOR}/pulls?state=all&head=${encodeURIComponent(`fveracoechea:${BRANCH}-twice`)}`]:
            () => ({body: []}),
          [`POST repos/${OPERATOR}/git/refs`]: () => ({
            exitCode: 1,
            stderr: 'gh: Resource not accessible by integration (HTTP 403)',
          }),
        },
        publish: true,
      }),
    })
    expect(stdout.join('\n')).toContain(
      `- lint proposal for "Ship it twice", \`${SLUG}-twice\``
    )
    expect(writesOf(calls)).toEqual([`POST repos/${OPERATOR}/git/refs`])
    expect(exit._tag).toBe('Failure')
  })

  test('with no proposal, publishes nothing and needs no publish setting', async () => {
    const {exit, calls} = await EffectTest.run({
      layer: Skills.layer,
      effect: run({
        routes: {graphql: () => ({body: searchAnswer([])})},
        publish: true,
        settings: {GITHUB_REPOSITORY: undefined, JOB_LOGIN: undefined},
      }),
    })
    expect(exit._tag).toBe('Success')
    expect(writesOf(calls)).toEqual([])
  })
})
