import type {OxlintShape} from '../src/modules/oxlint/main.ts'

import {afterEach, expect, mock, spyOn, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../src/lib/effect-test.ts'
import {NoConfig, Oxlint, OxlintRules} from '../src/modules/oxlint/main.ts'
import {Skills} from '../src/modules/skills/main.ts'
import {lintSkills} from './lint-skills.ts'

const PATH = 'skills/tooling/engineering-opinions/no-reviewer-reads-this.md'

const TOPIC = {
  name: 'no-reviewer-reads-this',
  path: PATH,
  text: [
    '# No reviewer reads this',
    '',
    'The intro.',
    '',
    '## Declare it directly (Enforced by: `operator/no-module-factory`)',
    '',
    'The lint message says how.',
    '',
  ].join('\n'),
}

const oneTopic = Layer.effect(
  Skills,
  Effect.gen(function* () {
    const skills = yield* Skills
    return {...skills, opinionTopics: Effect.succeed([TOPIC])}
  })
).pipe(Layer.provide(Skills.layer))

async function problems(rules: OxlintShape['rules']) {
  const error = spyOn(console, 'error').mockReturnValue(undefined)
  const count = await EffectTest.runLive({
    layer: Layer.merge(oneTopic, Layer.mock(Oxlint, {rules})),
    effect: lintSkills,
  })
  return {count, lines: error.mock.calls.map(([line]) => String(line))}
}

afterEach(() => {
  mock.restore()
})

test('an Enforced by rule that lint does not turn on everywhere fails', async () => {
  const off = new OxlintRules({
    config: 'oxlint.config.ts',
    printed: {},
    own: {},
    overrides: [],
  })

  expect(await problems(() => Effect.succeed(off))).toEqual({
    count: 1,
    lines: [
      'lint:skills found 1 problem(s):',
      `  - ${PATH}:5: \`operator/no-module-factory\` is not on in oxlint.config.ts. Turn the rule on, or write the section as prose with no \`Enforced by:\` mark.`,
    ],
  })
})

test('a config that cannot be read fails each Enforced by section', async () => {
  const noConfig = new NoConfig({root: '/repo', files: ['oxlint.config.ts']})

  expect(await problems(() => Effect.fail(noConfig))).toEqual({
    count: 1,
    lines: [
      'lint:skills found 1 problem(s):',
      `  - ${PATH}:5: Could not read the oxlint config to check \`operator/no-module-factory\`: no oxlint config, such as oxlint.config.ts`,
    ],
  })
})
