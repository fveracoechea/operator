/* oxlint-disable effecttsgo/unstable-api-usage -- effect/http is unstable as effect/cli is, and operator pins effect exactly */
import type {GitHubRelease, ReleaseNotes, VersionRange} from './schemas.ts'

import {Effect, Option, Redacted, Schema} from 'effect'
import {HttpClient, HttpClientRequest, HttpClientResponse} from 'effect/http'

import {ReleasesUnreachable} from './errors.ts'
import {GitHubRelease as Release, OxlintVersion} from './schemas.ts'
import {GitHubToken, ReleasesUrl} from './settings.ts'

/** The most releases GitHub returns on one page. */
const PER_PAGE = 100

const OXLINT_TAG = /^oxlint_v(\d+\.\d+\.\d+\S*)$/u

const readPage = HttpClientResponse.schemaBodyJson(Schema.Array(Release))

interface PageInput {
  readonly url: string
  readonly page: number
  readonly token: Option.Option<Redacted.Redacted>
}

interface Sorted {
  readonly notes: readonly ReleaseNotes[]
  readonly reached: boolean
}

function unreachable(cause: unknown) {
  return new ReleasesUnreachable({reason: String(cause)})
}

function requestOf(input: PageInput) {
  const request = HttpClientRequest.get(input.url, {
    urlParams: {per_page: PER_PAGE, page: input.page},
    headers: {'x-github-api-version': '2022-11-28'},
    acceptJson: true,
  })
  return Option.match(input.token, {
    onNone: () => request,
    onSome: token =>
      HttpClientRequest.bearerToken(request, Redacted.value(token)),
  })
}

/**
 * The page's oxlint releases inside the range, and whether it reached the
 * reviewed version, below which every later page lies.
 */
function sorted(
  releases: readonly GitHubRelease[],
  range: VersionRange
): Sorted {
  const oxlint = releases.flatMap(release => {
    const [, version] = OXLINT_TAG.exec(release.tag_name) ?? []
    return version === undefined
      ? []
      : [
          {
            version: OxlintVersion.make(version),
            tag: release.tag_name,
            notes: release.body ?? '',
          },
        ]
  })
  return {
    notes: oxlint.filter(
      ({version}) =>
        Bun.semver.order(version, range.reviewed) > 0 &&
        Bun.semver.order(version, range.installed) <= 0
    ),
    reached: oxlint.some(
      ({version}) => Bun.semver.order(version, range.reviewed) <= 0
    ),
  }
}

/**
 * `releaseNotes` reads oxc's releases newest first, page by page, until a page
 * reaches the reviewed version, and keeps the `oxlint_v` releases above it and
 * up to the installed one, oldest first.
 */
export const makeReleases = Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient

  const page = Effect.fnUntraced(function* (input: PageInput) {
    const response = yield* client
      .execute(requestOf(input))
      .pipe(Effect.mapError(unreachable))
    if (response.status < 200 || response.status >= 300)
      return yield* new ReleasesUnreachable({
        reason: `GitHub answered ${response.status}`,
      })
    return yield* readPage(response).pipe(Effect.mapError(unreachable))
  })

  const releaseNotes = Effect.fn('Oxlint.releaseNotes')(function* (
    range: VersionRange
  ) {
    if (Bun.semver.order(range.installed, range.reviewed) <= 0) return []
    const url = yield* ReleasesUrl
    const token = yield* GitHubToken
    const kept: ReleaseNotes[] = []
    let number = 1
    let done = false
    while (!done) {
      const releases = yield* page({url, page: number, token})
      const found = sorted(releases, range)
      kept.push(...found.notes)
      done = found.reached || releases.length === 0
      number += 1
    }
    return kept.toSorted((a, b) => Bun.semver.order(a.version, b.version))
  })

  return {releaseNotes}
})
