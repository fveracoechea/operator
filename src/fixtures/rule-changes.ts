import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {ReleaseReport} from '../modules/oxlint/main.ts'

import {Effect, Layer, Schema} from 'effect'

import {GitTest} from '../lib/git-test.ts'
import {AgentHost, StepIncomplete} from '../modules/agent-host/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Git} from '../modules/git/main.ts'
import {Oxlint} from '../modules/oxlint/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {lockfile, release} from './oxlint-releases.ts'

export const EMPTY: ReleaseReport = {
  added: [],
  updated: [],
  fixed: [],
  deprecated: [],
}

const NOTES_96 = [
  '## [1.96.0]',
  '- abc1234 linter: add `eslint/no-foo`',
  '- def5678 linter: fix crash in `react/no-bar`',
].join('\n')

const NOTES_97 = '- 1234abc linter: fix false positive in `react/no-bar`'

/** One page of oxc releases, newest first, around the reviewed 1.95.0. */
export const PAGES = [
  [
    release('oxlint_v1.98.0'),
    release('oxfmt_v0.9.0'),
    release('oxlint_v1.97.0', NOTES_97),
    release('oxlint_v1.96.0', NOTES_96),
    release('oxlint_v1.95.0'),
  ],
]

/** What the reader reports for each release in `PAGES`, with one made-up commit. */
export const REPORTS: Readonly<Record<string, ReleaseReport>> = {
  'oxlint_v1.96.0': {
    ...EMPTY,
    added: [
      {rule: 'eslint/no-foo', commit: 'abc1234', summary: 'Reports foo.'},
    ],
    fixed: [
      {rule: 'react/no-bar', commit: 'def5678', summary: 'No longer crashes.'},
      {rule: 'react/no-baz', commit: 'fff9999', summary: 'Made up.'},
    ],
  },
  'oxlint_v1.97.0': {
    ...EMPTY,
    fixed: [
      {
        rule: 'react/no-bar',
        commit: '1234abc',
        summary: 'Fewer false positives.',
      },
    ],
  },
}

/**
 * What the fake oxlint-release-reader answers for a release, or none for no
 * report.
 */
export type Answer = (tag: string) => ReleaseReport | undefined

function tagOf(input: RunInput<ReportSchema>) {
  return /`(oxlint_v[^`]+)`/u.exec(input.prompt)?.[1] ?? ''
}

/**
 * The rule-changes Workflow on in-memory Step Records, with a reader that
 * answers by release and records each release it was asked about.
 */
export function layerAnswering(answer: Answer, asked: string[] = []) {
  const host = Layer.mock(AgentHost, {
    run: input =>
      Effect.suspend(() => {
        const tag = tagOf(input)
        asked.push(tag)
        const report = answer(tag)
        if (report === undefined)
          return Effect.fail(
            new StepIncomplete({
              agent: input.agent,
              sessionID: 'test',
              reason: 'no-report',
            })
          )
        return Schema.decodeEffect(input.report)(report).pipe(Effect.orDie)
      }),
  })
  return Layer.mergeAll(
    Workflow.layerMemory,
    Oxlint.layer,
    host,
    DomainSpecificAgents.layer({agents: [Oxlint.releaseReader]})
  ).pipe(Layer.provideMerge(Git.layer))
}

/** A committed project that reviewed one oxlint and pins another. */
export function reviewedProject(reviewed: string, installed = '1.97.0') {
  return GitTest.repo([
    `printf '%s' '${lockfile(installed).replaceAll('\n', ' ')}' > bun.lock`,
    `printf '{"reviewed-oxlint-version": "${reviewed}"}' > package.json`,
    'git add -A',
    'git commit -q -m init',
  ])
}
