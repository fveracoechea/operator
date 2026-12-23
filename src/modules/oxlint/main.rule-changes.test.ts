import type {VersionRange} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Option, Redacted, Runtime} from 'effect'

import {lockfile, release, serve} from '../../fixtures/oxlint-releases.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {ProjectRoot} from '../project/main.ts'
import {Oxlint, OxlintVersion} from './main.ts'

const project = Effect.fn('OxlintRuleChangesTest.project')(function* (
  files: Readonly<Record<string, string>>
) {
  const root = yield* Files.tempFolder
  for (const [path, text] of Object.entries(files))
    yield* Files.writeText({path: `${root}/${path}`, text})
  return ProjectRoot.make(root)
})

function version(text: string) {
  return OxlintVersion.make(text)
}

interface ReleaseNotesInput {
  readonly url: string
  readonly token?: string
  readonly range?: VersionRange
}

/** Reads the releases at `url`, sending `token` when one is given. */
const releaseNotes = Effect.fn('OxlintRuleChangesTest.releaseNotes')(function* (
  input: ReleaseNotesInput
) {
  const oxlint = yield* Oxlint
  const token = Option.map(Option.fromUndefinedOr(input.token), value =>
    Redacted.make(value)
  )
  const notes = oxlint.releaseNotes(input.range ?? range)
  return yield* notes.pipe(
    Effect.provideService(Oxlint.ReleasesUrl, input.url),
    Effect.provideService(Oxlint.GitHubToken, token)
  )
})

const range = {reviewed: version('1.95.0'), installed: version('1.98.0')}

const PAGES = [
  [
    release('oxlint_v1.99.0'),
    release('oxfmt_v0.9.0'),
    release('oxlint_v1.98.0', '- abc1234 linter: add `eslint/no-foo`'),
    release('crates_v0.80.0'),
    release('oxlint_v1.97.0', null),
  ],
  [release('oxlint_v1.96.0'), release('oxlint_v1.95.0')],
  [release('oxlint_v1.94.0')],
]

describe('Oxlint.versions', () => {
  test('reads the reviewed and the installed oxlint', async () =>
    EffectTest.run({
      layer: Oxlint.layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          'bun.lock': lockfile('1.98.0'),
          'package.json': '{"reviewed-oxlint-version": " 1.95.0 "}',
        })
        const oxlint = yield* Oxlint
        const versions = yield* oxlint.versions({root})
        expect(versions).toEqual(range)
      }),
    }))

  test.each([
    [
      'no reviewed version',
      {'bun.lock': lockfile('1.98.0')},
      'reviewed-version',
    ],
    [
      'a reviewed version that is not a version',
      {
        'bun.lock': lockfile('1.98.0'),
        'package.json': '{"reviewed-oxlint-version": "latest"}',
      },
      'reviewed-version',
    ],
    [
      'no lockfile',
      {'package.json': '{"reviewed-oxlint-version": "1.95.0"}'},
      'lockfile',
    ],
  ])('%s is not configured, exit 3', async (_, files, missing) =>
    EffectTest.run({
      layer: Oxlint.layer,
      effect: Effect.gen(function* () {
        const root = yield* project(files)
        const oxlint = yield* Oxlint
        const error = yield* oxlint.versions({root}).pipe(Effect.flip)
        expect(error).toMatchObject({_tag: 'Oxlint.NotConfigured', missing})
        expect(Runtime.getErrorExitCode(error)).toBe(3)
      }),
    })
  )
})

describe('Oxlint.releaseNotes', () => {
  test('keeps the oxlint releases above the reviewed version and up to the installed one, oldest first', async () =>
    EffectTest.runLive({
      layer: Oxlint.layer,
      effect: Effect.gen(function* () {
        const served = yield* serve({pages: PAGES})
        const notes = yield* releaseNotes({url: served.url})
        expect(notes).toEqual([
          {
            version: version('1.96.0'),
            tag: 'oxlint_v1.96.0',
            notes: 'notes of oxlint_v1.96.0',
          },
          {version: version('1.97.0'), tag: 'oxlint_v1.97.0', notes: ''},
          {
            version: version('1.98.0'),
            tag: 'oxlint_v1.98.0',
            notes: '- abc1234 linter: add `eslint/no-foo`',
          },
        ])
      }),
    }))

  test('stops paging once a page reaches the reviewed version', async () =>
    EffectTest.runLive({
      layer: Oxlint.layer,
      effect: Effect.gen(function* () {
        const served = yield* serve({pages: PAGES})
        yield* releaseNotes({url: served.url})
        expect(
          served.requests.map(({url}) => {
            const {searchParams} = url
            return `${searchParams.get('per_page')}/${searchParams.get('page')}`
          })
        ).toEqual(['100/1', '100/2'])
      }),
    }))

  test('stops at an empty page when the reviewed version is never listed', async () =>
    EffectTest.runLive({
      layer: Oxlint.layer,
      effect: Effect.gen(function* () {
        const served = yield* serve({pages: PAGES})
        const notes = yield* releaseNotes({
          url: served.url,
          range: {reviewed: version('1.0.0'), installed: version('1.94.0')},
        })
        expect(notes.map(note => note.tag)).toEqual(['oxlint_v1.94.0'])
        expect(served.requests).toHaveLength(4)
      }),
    }))

  test('asks nothing when the installed oxlint is the reviewed one', async () =>
    EffectTest.runLive({
      layer: Oxlint.layer,
      effect: Effect.gen(function* () {
        const served = yield* serve({pages: PAGES})
        const notes = yield* releaseNotes({
          url: served.url,
          range: {reviewed: version('1.98.0'), installed: version('1.98.0')},
        })
        expect(notes).toEqual([])
        expect(served.requests).toEqual([])
      }),
    }))

  test('sends the token as a bearer token', async () =>
    EffectTest.runLive({
      layer: Oxlint.layer,
      effect: Effect.gen(function* () {
        const served = yield* serve({pages: PAGES})
        yield* releaseNotes({url: served.url, token: 'gh-token'})
        expect(served.requests.map(request => request.authorization)).toEqual([
          'Bearer gh-token',
          'Bearer gh-token',
        ])
      }),
    }))

  test('calls anonymously with no token', async () =>
    EffectTest.runLive({
      layer: Oxlint.layer,
      effect: Effect.gen(function* () {
        const served = yield* serve({pages: PAGES})
        yield* releaseNotes({url: served.url})
        expect(served.requests.map(request => request.authorization)).toEqual([
          null,
          null,
        ])
      }),
    }))

  test('a non-2xx answer fails with its status, exit 1', async () =>
    EffectTest.runLive({
      layer: Oxlint.layer,
      effect: Effect.gen(function* () {
        const served = yield* serve({pages: PAGES, status: 403})
        const error = yield* releaseNotes({url: served.url}).pipe(Effect.flip)
        expect(error._tag).toBe('Oxlint.ReleasesUnreachable')
        expect(error.message).toContain('403')
        expect(Runtime.getErrorExitCode(error)).toBe(1)
      }),
    }))

  test('an API that cannot be reached fails, exit 1', async () =>
    EffectTest.runLive({
      layer: Oxlint.layer,
      effect: Effect.gen(function* () {
        const error = yield* releaseNotes({
          url: 'http://127.0.0.1:9/releases',
        }).pipe(Effect.flip)
        expect(error._tag).toBe('Oxlint.ReleasesUnreachable')
        expect(Runtime.getErrorExitCode(error)).toBe(1)
      }),
    }))
})
