import {Schema, SchemaTransformation} from 'effect'

/** A repository as owner/name. */
export const Repo = Schema.String.check(Schema.isPattern(/^[\w.-]+\/[\w.-]+$/u))

/**
 * The repositories of AGENT_REVIEW_LEDGER_REPOS, split on commas and
 * whitespace, which the token step and the ledger both read through this.
 */
export const LedgerRepos = Schema.String.pipe(
  Schema.decodeTo(
    Schema.Array(Repo).check(Schema.isMinLength(1)),
    SchemaTransformation.transform({
      decode: (text): readonly string[] =>
        text.split(/[\s,]+/u).filter(Boolean),
      encode: repos => repos.join(','),
    })
  )
)

/** The repository names without their owner, as the App token step takes them. */
export function repoNames(repos: readonly string[]) {
  return repos.map(repo => repo.slice(repo.indexOf('/') + 1)).join(',')
}
