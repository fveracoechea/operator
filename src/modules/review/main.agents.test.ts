import {describe, expect, test} from 'bun:test'
import {Effect, Schema} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {DomainSpecificAgents} from '../domain-specific-agents/main.ts'
import {CATEGORIES, Review} from './main.ts'

const layer = DomainSpecificAgents.layer({agents: Review.agents})

const join = Effect.fn('ReviewAgentsTest.join')(function* (agent: string) {
  const agents = yield* DomainSpecificAgents
  return yield* agents
    .join({agent})
    .pipe(Effect.provideService(DomainSpecificAgents.Profile, 'ci'))
})

const finding = {
  file: 'a.ts',
  line: 1,
  tier: 'blocker',
  title: 'A title',
  problem: 'A problem.',
}

describe('the Reviewer agent files', () => {
  test.each(Review.roster)(
    '$agent runs on the shared model with its own report tool',
    async ({id, agent}) =>
      EffectTest.run({
        layer,
        effect: Effect.gen(function* () {
          const joined = yield* join(agent)
          expect(joined.agent.mode).toBe('all')
          expect(joined.agent.model).toEqual({
            providerID: 'anthropic',
            id: 'claude-opus-5-5',
            variant: 'medium',
          })
          expect(joined.agent.report.name).toBe(
            `${id.replace(/^review-/u, '').replaceAll('-', '_')}_report`
          )
          expect(joined.agent.prompt).toContain(joined.agent.report.name)
        }),
      })
  )

  test.each(Review.roster)(
    "$agent's prompt lists exactly its categories, which its report tool decodes",
    async ({id, agent}) =>
      EffectTest.run({
        layer,
        effect: Effect.gen(function* () {
          const joined = yield* join(agent)
          const decode = Schema.decodeUnknownExit(joined.agent.report.schema)
          const others = Object.entries(CATEGORIES)
            .filter(([reviewer]) => reviewer !== id)
            .flatMap(([, categories]) => categories)
            .filter(category => !CATEGORIES[id].some(own => own === category))
          for (const category of CATEGORIES[id]) {
            expect(joined.agent.prompt).toContain(category)
            expect(decode({findings: [{...finding, category}]})._tag).toBe(
              'Success'
            )
          }
          for (const category of others)
            expect(decode({findings: [{...finding, category}]})._tag).toBe(
              'Failure'
            )
        }),
      })
  )

  test.each(Review.roster)(
    '$agent names no Profile and may load every skill under ci',
    async ({agent}) =>
      EffectTest.run({
        layer,
        effect: Effect.gen(function* () {
          const joined = yield* join(agent)
          expect(joined.agent.prompt).not.toMatch(/\b(?:ci|local) Profile/u)
          expect(joined.tools).toContain('skill')
          expect(joined.rules.at(-1)).toEqual({
            action: 'skill',
            resource: '*',
            effect: 'allow',
          })
        }),
      })
  )

  test("the architecture Reviewer's guidance names the deep-modules topics on Effect and Domain-Driven Design", async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const joined = yield* join('architecture-reviewer')
        expect(joined.agent.prompt).toContain('effect.md')
        expect(joined.agent.prompt).toContain('domain-driven-design.md')
      }),
    }))
})
