import {Effect} from 'effect'

/** One release as the GitHub releases API lists it. */
export interface Release {
  readonly tag_name: string
  readonly body: string | null
}

export function release(tag: string, body: string | null = `notes of ${tag}`) {
  return {tag_name: tag, body} satisfies Release
}

/**
 * A request as the server saw it, copied, since Bun reuses a request once
 * answered.
 */
export interface Seen {
  readonly url: URL
  readonly authorization: string | null
}

export interface Served {
  readonly url: string
  readonly requests: Seen[]
}

export interface ServeInput {
  readonly pages: readonly (readonly Release[])[]
  readonly status?: number
}

/**
 * A GitHub releases API that answers these pages, newest first, or `status`
 * for every request, and records each request, closed with the test's Scope.
 */
export const serve = Effect.fn('OxlintReleasesFixture.serve')(function* (
  input: ServeInput
) {
  const requests: Seen[] = []
  const server = yield* Effect.acquireRelease(
    Effect.sync(() =>
      Bun.serve({
        port: 0,
        fetch: request => {
          const url = new URL(request.url)
          requests.push({
            url,
            authorization: request.headers.get('authorization'),
          })
          if (input.status !== undefined)
            return new Response('{"message": "rate limited"}', {
              status: input.status,
            })
          const page = Number(url.searchParams.get('page'))
          return Response.json(input.pages[page - 1] ?? [])
        },
      })
    ),
    running => Effect.promise(() => running.stop(true))
  )
  return {
    url: `http://127.0.0.1:${server.port}/repos/oxc-project/oxc/releases`,
    requests,
  } satisfies Served
})

/** A `bun.lock` that pins this oxlint, in Bun's JSONC with trailing commas. */
export function lockfile(oxlint: string) {
  return `{
  "lockfileVersion": 1,
  "packages": {
    "oxlint": ["oxlint@${oxlint}", "", {}, "sha512-def"],
  }
}
`
}
