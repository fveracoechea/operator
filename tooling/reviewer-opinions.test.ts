import {describe, expect, test} from 'bun:test'
import {join} from 'node:path'

import {Review} from '../src/modules/review/main.ts'
import {opinionsOf, readReviewerOpinions} from './reviewer-opinions.ts'
import {repoRoot} from './skill-tree.ts'

describe('opinionsOf', () => {
  test('reads the opinions an agent file names, topic by topic', () => {
    expect(
      opinionsOf(
        '- `engineering-opinions`, only these opinions: in `testing.md`, `a-one`, `a-two` and `a-three`; in `web-platform.md`, `b-one`.\n'
      )
    ).toEqual([
      {topic: 'testing', only: ['a-one', 'a-two', 'a-three']},
      {topic: 'web-platform', only: ['b-one']},
    ])
  })

  test('reads one opinion of one topic', () => {
    expect(
      opinionsOf(
        '- `engineering-opinions`, only `never-let-color-carry-meaning-alone` in `design-systems.md`.\n'
      )
    ).toEqual([
      {topic: 'design-systems', only: ['never-let-color-carry-meaning-alone']},
    ])
  })

  test('reads whole topics before the others', () => {
    expect(
      opinionsOf(
        '- `engineering-opinions`: every opinion in `architecture.md` and `code-quality.md`, and only these others: in `testing.md`, `put-a-test-beside-its-unit`.\n'
      )
    ).toEqual([
      'architecture',
      'code-quality',
      {topic: 'testing', only: ['put-a-test-beside-its-unit']},
    ])
  })

  test('an agent file that names no opinions reads none', () => {
    expect(opinionsOf('- `deep-modules`: `module-shape.md`.\n')).toEqual([])
  })
})

test('every Reviewer of the roster names the opinions it reads in its agent file', async () => {
  const readers = await readReviewerOpinions()
  expect(Object.keys(readers)).toEqual([
    'review-correctness',
    'review-frontend-quality',
    'review-architecture',
    'review-performance',
    'review-accessibility',
  ])
  for (const entries of Object.values(readers))
    expect(entries.length).toBeGreaterThan(0)
})

test('no topic or opinion an agent file names on its line is dropped', async () => {
  const readers = await readReviewerOpinions()
  const lines = await Promise.all(
    Review.roster.map(async ({id, agent}) => {
      const text = await Bun.file(
        join(repoRoot, 'opencode/agents', `${agent}.md`)
      ).text()
      const line = /^- `engineering-opinions`(.*)$/mu.exec(text)?.[1] ?? ''
      const written = [...line.matchAll(/`([\w.-]+)`/gu)].map(
        ([, name = '']) => name
      )
      const read = (readers[id] ?? []).flatMap(entry =>
        typeof entry === 'string'
          ? [`${entry}.md`]
          : [`${entry.topic}.md`, ...entry.only]
      )
      return {id, written: written.toSorted(), read: read.toSorted()}
    })
  )
  for (const {written} of lines) expect(written.length).toBeGreaterThan(0)
  expect(lines.map(({id, read}) => ({id, names: read}))).toEqual(
    lines.map(({id, written}) => ({id, names: written}))
  )
})
