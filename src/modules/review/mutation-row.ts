import type {Mutation, MutationStatus} from './schemas.ts'

import {Markdown} from '../../lib/markdown.ts'

/** The most survivor and unit lines the fold lists. */
const MUTATION_LINES = 50

const ICON = {mutation: '🧬', warning: '⚠️'}

const HELP =
  'Write a test beside the unit that fails on each survivor. When no test can tell a mutant apart, add `// Stryker disable next-line <Mutator>: <reason>` above its line.'

interface CountInput {
  readonly n: number
  readonly one: string
  readonly many: string
}

function count(input: CountInput) {
  const {n, one, many} = input
  return `${n} ${n === 1 ? one : many}`
}

function found(mutation: Mutation) {
  const {survivors, untested, notTested} = mutation
  return [
    count({n: survivors.length, one: 'survivor', many: 'survivors'}),
    ...(untested.length === 0
      ? []
      : [
          count({
            n: untested.length,
            one: 'unit with no test beside it',
            many: 'units with no test beside them',
          }),
        ]),
    ...(notTested.length === 0
      ? []
      : [
          count({
            n: notTested.length,
            one: 'unit whose tests did not run',
            many: 'units whose tests did not run',
          }),
        ]),
  ].join(', ')
}

function foldOf(mutation: Mutation) {
  const {survivors, untested, notTested} = mutation
  const listed = [...survivors, ...untested, ...notTested]
  if (listed.length === 0) return []
  const shown = listed.slice(0, MUTATION_LINES)
  return [
    '',
    `<details><summary>${ICON.mutation} ${found(mutation)}</summary>`,
    '',
    '```text',
    ...shown,
    '```',
    ...(listed.length > shown.length
      ? ['', `And ${listed.length - shown.length} more.`]
      : []),
    ...(survivors.length > 0 ? ['', HELP] : []),
    '',
    '</details>',
  ]
}

/**
 * The Mutation Testing Row and its fold, as the agent review round renders
 * it, where a unit with no test or whose tests ran none is listed but never
 * counts as a survivor.
 */
export function mutationRow(mutation: Mutation) {
  const {incomplete, shards} = mutation
  return [
    '',
    `${ICON.mutation} Mutation testing: ${found(mutation)}.`,
    ...incomplete.map(
      ({shard, reason}) =>
        `${ICON.warning} Mutation testing${shard === undefined ? '' : ` shard ${shard} of ${shards}`} did not complete: ${Markdown.plain(reason)}.`
    ),
    ...foldOf(mutation),
  ]
}

/**
 * A Round passes mutation testing only with no survivor and every shard
 * complete, so a later Round can mutate again since the last one that passed.
 */
function mutationStatus(mutation: Mutation): MutationStatus {
  if (mutation.incomplete.length > 0) return 'failed'
  return mutation.survivors.length > 0 ? 'survivors' : 'passed'
}

export function mutationFacts(mutation: Mutation | undefined) {
  if (mutation === undefined)
    return {survivors: 0, mutationIncomplete: false, marker: {}}
  return {
    survivors: mutation.survivors.length,
    mutationIncomplete: mutation.incomplete.length > 0,
    marker: {mutation: mutationStatus(mutation)},
  }
}
