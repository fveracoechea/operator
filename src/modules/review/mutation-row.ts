import type {Mutation} from './schemas.ts'

import {Markdown} from '../../lib/markdown.ts'
import {MutationTesting} from '../mutation-testing/main.ts'

/** The most survivor and unit lines the fold lists. */
const MUTATION_LINES = 50

const ICON = {mutation: '🧬', warning: '⚠️'}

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
    ...(survivors.length > 0 ? ['', MutationTesting.survivorHelp] : []),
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
  const {advisory, incomplete, selection, shards} = mutation
  const qualifiers = [
    selection,
    advisory === true ? 'advisory' : undefined,
  ].filter(Boolean)
  const mode = qualifiers.length === 0 ? '' : ` (${qualifiers.join(', ')})`
  return [
    '',
    `${ICON.mutation} Mutation testing: ${found(mutation)}${mode}.`,
    ...incomplete.map(
      ({shard, reason}) =>
        `${ICON.warning} Mutation testing${shard === undefined ? '' : ` shard ${shard} of ${shards}`} did not complete: ${Markdown.plain(reason)}.`
    ),
    ...foldOf(mutation),
  ]
}
