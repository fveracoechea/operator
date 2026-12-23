import {describe, expect, test} from 'bun:test'
import {Effect, Schema} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Review} from './main.ts'

/** Every setting the file holds, as a Consumer Project writes it. */
const FULL = {
  'project-context': 'A TanStack Start app with Effect on the server.',
  'accessibility-project-context': 'The app uses design system components.',
  'mutation-testing': true,
  'mutation-install': 'bun install --frozen-lockfile',
  'mutation-time-limit': 15,
  'quality-checks': ['Lint', 'Format', 'Typecheck'],
  'wait-for-checks': false,
  gate: {commands: ['bun run lint', 'bun run typecheck']},
  'review-correctness': {
    skills: ['errors-as-values', 'unthrown'],
    docs: ['docs/code-style/errors.md'],
  },
  'review-frontend-quality': {docs: ['docs/code-style/loading.md']},
  'review-architecture': {skills: ['deep-modules'], docs: ['CODE_STYLE.md']},
  'review-performance': {docs: ['docs/code-style/loading.md']},
  'review-accessibility': {skills: ['design-system']},
  adrs: {
    'docs/adr/0030-phased-local-state-is-a-state-machine.md': {
      paths: ['**/*.tsx'],
      reviewers: ['review-frontend-quality', 'review-architecture'],
    },
  },
  reviewers: ['comment-sicko'],
  vendored: ['repos/'],
}

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

async function decode(settings: unknown) {
  return EffectTest.run({
    effect: encodeJson(settings).pipe(
      Effect.orDie,
      Effect.flatMap(text => Review.decodeSettings(text)),
      Effect.result
    ),
  })
}

async function failure(settings: unknown) {
  const result = await decode(settings)
  return result._tag === 'Failure' ? result.failure : undefined
}

describe('.github/agent-review.json', () => {
  test('decodes every setting', async () => {
    const result = await decode(FULL)

    expect(result).toMatchObject({_tag: 'Success', success: FULL})
  })

  test('decodes with no settings at all', async () => {
    expect(await decode({})).toMatchObject({_tag: 'Success', success: {}})
  })

  test.each([
    ['design-system-library', {consumers: ['dev/**']}],
    ['exclude', {'review-architecture': {opinions: ['data-and-server']}}],
    ['review-quality', {docs: ['README.md']}],
    ['$schema', 'https://example.com/schema.json'],
  ])('fails on the unknown key %s', async (key, value) => {
    const error = await failure({[key]: value})

    expect(error?._tag).toBe('Review.InvalidSettings')
    expect(error?.message).toContain(key)
  })

  test('fails on a review-<reviewer> path array, the shape before 3.0.0', async () => {
    const error = await failure({
      'review-correctness': ['.claude/skills/unthrown/SKILL.md'],
    })

    expect(error?._tag).toBe('Review.InvalidSettings')
    expect(error?.message).toContain('review-correctness')
  })

  test('fails on an unknown key inside a setting', async () => {
    const error = await failure({
      gate: {commands: ['bun run lint'], timeout: 5},
    })

    expect(error?.message).toContain('timeout')
  })

  test('fails on an ADR mapped to a Reviewer that does not exist', async () => {
    const error = await failure({
      adrs: {
        'docs/adr/0001-x.md': {paths: ['**'], reviewers: ['review-security']},
      },
    })

    expect(error?.message).toContain('["docs/adr/0001-x.md"]["reviewers"][0]')
  })

  test('fails on an opt-in Reviewer that does not exist', async () => {
    const error = await failure({reviewers: ['comment-cleaner']})

    expect(error?._tag).toBe('Review.InvalidSettings')
    expect(error?.message).toContain('["reviewers"][0]')
  })

  test('reports every problem in the file at once', async () => {
    const error = await failure({
      exclude: {},
      'design-system-library': {},
      'review-correctness': ['docs/code-style/errors.md'],
    })

    expect(error?.message).toContain('["exclude"]')
    expect(error?.message).toContain('["design-system-library"]')
    expect(error?.message).toContain('["review-correctness"]')
  })

  test('fails on text that is not JSON', async () => {
    const result = await EffectTest.run({
      effect: Review.decodeSettings('{"gate":').pipe(Effect.result),
    })

    expect(result).toMatchObject({
      _tag: 'Failure',
      failure: {_tag: 'Review.InvalidSettings'},
    })
  })

  test('fails on an ADR mapped to no path or to no Reviewer', async () => {
    const adr = 'docs/adr/0001-x.md'
    const noPaths = await failure({
      adrs: {[adr]: {paths: [], reviewers: ['review-architecture']}},
    })
    const noReviewers = await failure({
      adrs: {[adr]: {paths: ['**'], reviewers: []}},
    })

    expect(noPaths?.message).toContain(`["${adr}"]["paths"]`)
    expect(noReviewers?.message).toContain(`["${adr}"]["reviewers"]`)
  })
})
