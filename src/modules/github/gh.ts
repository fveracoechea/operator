import type {GitHubErrorReason} from './schemas.ts'
import type {GhResult} from './settings.ts'

import {Effect, Schema} from 'effect'

import {GitHubError} from './errors.ts'
import {Gh, NOT_FOUND} from './settings.ts'

/** `gh` exits 4 when it has no token. */
const AUTH_REQUIRED = 4

const HTTP_STATUS = /\(HTTP (\d{3})\)/u

const BY_STATUS: Readonly<Record<string, GitHubErrorReason>> = {
  '401': 'unauthenticated',
  '403': 'forbidden',
  '404': 'not-found',
  '422': 'unprocessable',
  '429': 'rate-limited',
}

function reasonOf(result: GhResult): GitHubErrorReason {
  const {exitCode, stderr} = result
  if (exitCode === NOT_FOUND) return 'gh-missing'
  if (exitCode === AUTH_REQUIRED) return 'unauthenticated'
  if (/rate limit/iu.test(stderr)) return 'rate-limited'
  if (/Could not resolve to/u.test(stderr)) return 'not-found'
  const status = HTTP_STATUS.exec(stderr)?.[1]
  return (status === undefined ? undefined : BY_STATUS[status]) ?? 'failed'
}

/** The most of a failed call's output an error keeps. */
const DETAIL_LENGTH = 2000

function detailOf(result: GhResult) {
  const stderr = result.stderr.trim()
  return (stderr === '' ? result.stdout.trim() : stderr).slice(0, DETAIL_LENGTH)
}

export interface CallInput<S extends Schema.Codec<unknown, unknown>> {
  readonly cwd: string
  readonly request: string
  readonly args: readonly string[]
  readonly stdin?: string
  readonly schema: S
}

/**
 * Runs one `gh` call and decodes its JSON answer, so every failure becomes
 * one `GitHubError` that names the request.
 */
export const call = Effect.fn('GitHub.call')(function* <
  S extends Schema.Codec<unknown, unknown>,
>(input: CallInput<S>) {
  const {cwd, request, args, stdin, schema} = input
  const gh = yield* Gh
  const result = yield* gh({cwd, args, ...(stdin === undefined ? {} : {stdin})})
  if (result.exitCode !== 0)
    return yield* new GitHubError({
      reason: reasonOf(result),
      request,
      detail: detailOf(result),
    })
  return yield* Schema.decodeEffect(Schema.fromJsonString(schema))(
    result.stdout
  ).pipe(
    Effect.mapError(
      error =>
        new GitHubError({
          reason: 'invalid-response',
          request,
          detail: error.message,
        })
    )
  )
})

export interface GraphqlInput<S extends Schema.Codec<unknown, unknown>> {
  readonly cwd: string
  readonly name: string
  readonly query: string
  readonly variables: Readonly<Record<string, string | number>>
  readonly schema: S
}

/**
 * One GraphQL query, where a variable `{owner}` or `{repo}` is the repo of
 * `cwd`.
 */
export function graphql<S extends Schema.Codec<unknown, unknown>>(
  input: GraphqlInput<S>
) {
  const {cwd, name, query, variables, schema} = input
  const fields = Object.entries(variables).flatMap(([key, value]) => [
    '-F',
    `${key}=${value}`,
  ])
  return call({
    cwd,
    request: `api graphql (${name})`,
    args: ['api', 'graphql', '-f', `query=${query}`, ...fields],
    schema,
  })
}

export interface RestInput<S extends Schema.Codec<unknown, unknown>> {
  readonly cwd: string
  readonly path: string
  readonly method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  readonly body?: string
  readonly schema: S
}

/**
 * One REST call, where `{owner}` and `{repo}` in the path are the repo of
 * `cwd`.
 */
export function rest<S extends Schema.Codec<unknown, unknown>>(
  input: RestInput<S>
) {
  const {cwd, path, method, body, schema} = input
  const verb = method ?? 'GET'
  return call({
    cwd,
    request: `api ${verb} ${path}`,
    args: [
      'api',
      ...(method === undefined ? [] : ['--method', method]),
      path,
      ...(body === undefined ? [] : ['--input', '-']),
    ],
    ...(body === undefined ? {} : {stdin: body}),
    schema,
  })
}
