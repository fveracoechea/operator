import {Option, Schema} from 'effect'
import {appendFileSync} from 'node:fs'

import {LedgerRepos, repoNames} from './repos.ts'

const repos = Schema.decodeUnknownOption(LedgerRepos)(process.env.LEDGER_REPOS)
const output = process.env.GITHUB_OUTPUT
if (Option.isNone(repos)) {
  console.log(
    '::error::Set the AGENT_REVIEW_LEDGER_REPOS variable to the repositories the agent review runs in, as owner/name separated by commas or spaces, such as terzo-ai/cerebro.'
  )
  process.exit(1)
}
if (output === undefined || output === '') {
  console.log('::error::GITHUB_OUTPUT is not set, so the step has no outputs.')
  process.exit(1)
}
appendFileSync(output, `names=${repoNames(repos.value)}\n`)
