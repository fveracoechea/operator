import type {Published} from './github.ts'

import {BunRuntime} from '@effect/platform-bun'
import {Clock, Config, Console, Effect, Option, Redacted} from 'effect'
import {appendFileSync} from 'node:fs'

import {GitHub} from '../../src/modules/github/main.ts'
import {Skills} from '../../src/modules/skills/main.ts'
import {publishProposal, readPulls} from './github.ts'
import {
  THRESHOLDS,
  ledgerOf,
  proposalsOf,
  proposalsSummary,
  publishedLine,
  roundsOf,
  roundsText,
  summaryOf,
} from './ledger.ts'
import {LedgerRepos, Repo} from './repos.ts'
import {reviewersOf, reviewersText} from './reviewers.ts'
import {ruleLinks} from './rules.ts'

const Settings = Config.all({
  repos: Config.schema(LedgerRepos, 'LEDGER_REPOS'),
  bot: Config.NonEmptyString('BOT_LOGIN'),
  readToken: Config.option(Config.Redacted('READ_TOKEN')),
  summary: Config.option(Config.NonEmptyString('GITHUB_STEP_SUMMARY')),
})

const PublishSettings = Config.all({
  writeToken: Config.Redacted('WRITE_TOKEN'),
  repo: Config.schema(Repo, 'GITHUB_REPOSITORY'),
  jobLogin: Config.NonEmptyString('JOB_LOGIN'),
  runUrl: Config.NonEmptyString('RUN_URL'),
})

const DAY = 86_400_000

function dayOf(millis: number) {
  return new Date(millis).toISOString().slice(0, 10)
}

/** Runs `gh` with its own token when one is set, else with `gh`'s own login. */
function withToken(token: Option.Option<Redacted.Redacted>) {
  return <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      if (Option.isNone(token)) return yield* effect
      const gh = yield* GitHub.Gh
      const value = Redacted.value(token.value)
      return yield* effect.pipe(
        Effect.provideService(GitHub.Gh, input =>
          gh({...input, env: {...input.env, GH_TOKEN: value}})
        )
      )
    })
}

/** Prints a part of the summary, and adds it to the job summary when set. */
function report(summary: Option.Option<string>, text: string) {
  return Effect.gen(function* () {
    yield* Console.log(text)
    if (Option.isSome(summary))
      yield* Effect.sync(() => appendFileSync(summary.value, `${text}\n`))
  })
}

export interface ReviewLedgerInput {
  readonly publish: boolean
}

/**
 * Counts the window and reports the counts, then publishes the proposals one at
 * a time when asked, so a failure stops before the next branch moves and the
 * counts are already out.
 *
 * @see tooling/README.md, section `review-ledger/main.ts`
 */
export const reviewLedger = Effect.fn('ReviewLedger.run')(function* (
  input: ReviewLedgerInput
) {
  const settings = yield* Settings
  const now = yield* Clock.currentTimeMillis
  const today = dayOf(now)
  const since = dayOf(now - THRESHOLDS.windowDays * DAY)

  const reads = yield* Effect.forEach(settings.repos, repo =>
    readPulls({repo, since})
  ).pipe(withToken(settings.readToken))
  for (const warning of reads.flatMap(r => r.warnings))
    yield* Console.log(`::warning title=Review ledger::${warning}`)
  const pulls = reads.flatMap(r => r.pulls)
  const links = yield* ruleLinks(pulls)
  const records = ledgerOf(pulls, settings.bot, links)
  const reviewers = reviewersOf(pulls, settings.bot, links)
  const rounds = roundsOf(pulls, settings.bot, records)
  const proposals = proposalsOf(records)
  yield* report(
    settings.summary,
    `${roundsText(rounds)}\n${reviewersText(reviewers)}\n${summaryOf(records)}\n${proposalsSummary(proposals, input.publish)}`
  )

  const published: (Published & {proposal: (typeof proposals)[number]})[] = []
  if (input.publish && proposals.length > 0) {
    const target = yield* PublishSettings
    for (const proposal of proposals) {
      const result = yield* publishProposal({
        proposal,
        repo: target.repo,
        jobLogin: target.jobLogin,
        date: today,
        since,
        runUrl: target.runUrl,
      }).pipe(withToken(Option.some(target.writeToken)))
      published.push({proposal, ...result})
      yield* report(settings.summary, publishedLine({proposal, ...result}))
    }
  }
  return {records, reviewers, rounds, proposals, published}
})

if (import.meta.main) {
  const flags = Bun.argv.slice(2)
  const unknown = flags.filter(flag => flag !== '--publish')
  if (unknown.length > 0) {
    console.error(
      `The review ledger takes only --publish, and got ${unknown.join(' ')}.`
    )
    process.exit(2)
  }
  reviewLedger({publish: flags.includes('--publish')}).pipe(
    Effect.provide(Skills.layer),
    BunRuntime.runMain
  )
}
