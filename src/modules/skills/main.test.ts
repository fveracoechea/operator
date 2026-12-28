import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {ProjectRoot} from '../project/main.ts'
import {Skills} from './main.ts'

const {layer} = Skills

interface OpinionText {
  readonly heading: string
  readonly evidence?: string
  readonly notAFinding?: string
  readonly strength?: string
}

function opinion(input: OpinionText) {
  const {
    heading,
    evidence = 'Evidence: the diff adds a utils file.',
    notAFinding = 'Not a finding: a helper with three callers.',
    strength = 'Strength: opinion',
  } = input
  return [
    `## ${heading}`,
    '',
    'The reason.',
    evidence,
    notAFinding,
    strength,
    '',
  ].join('\n')
}

function topic(sections: readonly string[]) {
  return ['# Architecture', '', 'The intro.', '', ...sections].join('\n')
}

const ENFORCED = [
  '## Declare it directly (Enforced by: `operator/no-module-factory`)',
  '',
  'The lint message says how.',
  '',
].join('\n')

describe('Skills.topicFile', () => {
  test('names each skill a document links, as /name or as an agent directory path, outside code fences', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const skills = yield* Skills
        const file = yield* skills.topicFile({
          text: [
            '# Style',
            'Load `/deep-modules` first, then `/tdd`.',
            'Read .claude/skills/bun/SKILL.md and .agents/skills/my-opinions.',
            'Not a skill: `/tmp/x`, `/10`, /bare.',
            '```',
            'Load `/fenced`.',
            '```',
          ].join('\n'),
        })
        expect(file.namedSkills).toEqual([
          {name: 'deep-modules', line: 2},
          {name: 'tdd', line: 2},
          {name: 'bun', line: 3},
          {name: 'my-opinions', line: 3},
        ])
      }),
    }))

  test('each Enforced by section, with the prose and sub-headings under it until a heading of its level', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const skills = yield* Skills
        const file = yield* skills.topicFile({
          text: [
            '# Style',
            '## Imports (Enforced by: `import/no-cycle`)',
            '',
            'One pointer.',
            '### Why',
            'A second line.',
            '## Prose',
            'Not enforced.',
            '~~~',
            '## Fenced (Enforced by: operator/fenced)',
            '~~~',
            '# Top (Enforced by: operator/top)',
          ].join('\n'),
        })
        expect(file.enforcedSections).toEqual([
          {
            rule: 'import/no-cycle',
            line: 2,
            body: ['One pointer.', '### Why', 'A second line.'],
          },
          {rule: 'operator/top', line: 12, body: []},
        ])
      }),
    }))

  test('each opinion: its heading, its anchor, its strength, and the rule that enforces it', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const skills = yield* Skills
        const file = yield* skills.topicFile({
          text: topic([
            opinion({heading: 'Name the module that owns it'}),
            opinion({
              heading: 'Ship the finished use case',
              strength: 'Strength: principle',
            }),
            ENFORCED,
            '```md',
            '## Not a heading',
            '```',
          ]),
        })
        expect(file.opinions).toEqual([
          {
            heading: 'Name the module that owns it',
            anchor: 'name-the-module-that-owns-it',
            line: 5,
            strength: 'opinion',
          },
          {
            heading: 'Ship the finished use case',
            anchor: 'ship-the-finished-use-case',
            line: 12,
            strength: 'principle',
          },
          {
            heading:
              'Declare it directly (Enforced by: `operator/no-module-factory`)',
            anchor: 'declare-it-directly-enforced-by-operatorno-module-factory',
            line: 19,
            enforcedBy: 'operator/no-module-factory',
          },
        ])
      }),
    }))
})

describe('Skills.anchor', () => {
  test('is the anchor GitHub gives a heading', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const skills = yield* Skills
        const anchor = yield* skills.anchor({
          heading: 'Keep it: déjà-vu_ok, `no/slash`!',
        })
        expect(anchor).toBe('keep-it-déjà-vu_ok-noslash')
      }),
    }))
})

describe('Skills.opinionProblems', () => {
  test('a topic in the review form has none', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const skills = yield* Skills
        const problems = yield* skills.opinionProblems({
          text: topic([
            opinion({heading: 'Name the module that owns the use case'}),
            opinion({
              heading: 'Ship the finished use case',
              strength: 'Strength: principle',
            }),
            ENFORCED,
            '```md',
            '## Not a heading',
            '```',
          ]),
        })
        expect(problems).toEqual([])
      }),
    }))

  test('an opinion with no evidence, no "not a finding" or no valid strength line', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const skills = yield* Skills
        const problems = yield* skills.opinionProblems({
          text: topic([
            opinion({heading: 'Name the module', evidence: ''}),
            opinion({
              heading: 'Ship the use case',
              notAFinding: 'Not a finding is missing.',
            }),
            opinion({heading: 'Pin it', strength: 'Strength: strong'}),
          ]),
        })
        expect(problems).toEqual([
          {
            line: 5,
            message:
              '"Name the module" has no "Evidence:" line. Add the evidence that triggers it.',
          },
          {
            line: 12,
            message:
              '"Ship the use case" has no "Not a finding:" line. Add the case where the rule stops.',
          },
          {
            line: 19,
            message:
              '"Pin it" has no strength. Add the line "Strength: principle" or "Strength: opinion".',
          },
        ])
      }),
    }))

  test('two headings with one anchor', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const skills = yield* Skills
        const problems = yield* skills.opinionProblems({
          text: topic([
            opinion({heading: 'Keep it deep'}),
            opinion({heading: 'Keep it deep!'}),
          ]),
        })
        expect(problems).toEqual([
          {
            line: 12,
            message:
              '"Keep it deep!" has the anchor #keep-it-deep, which line 5 has too. Give each opinion its own heading.',
          },
        ])
      }),
    }))

  test('an opinion that lint enforces gets one pointer line, and no form lines', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const skills = yield* Skills
        const problems = yield* skills.opinionProblems({
          text: topic([
            '## Declare it directly (Enforced by: `operator/no-module-factory`)',
            '',
            'The lint message says how.',
            'Evidence: a factory.',
            '',
          ]),
        })
        expect(problems).toEqual([
          {
            line: 5,
            message:
              'A rule that lint enforces gets one pointer line, and this section has 2. Cut it to one line: the lint message and the skill hold the detail.',
          },
        ])
      }),
    }))
})

describe('Skills.reviewerText', () => {
  const text = topic([
    opinion({heading: 'Import deeply'}),
    ENFORCED,
    opinion({heading: 'Ship it'}),
  ])

  test('cuts every opinion that lint enforces', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const skills = yield* Skills
        const read = yield* skills.reviewerText({text})
        expect(read).toBe(
          topic([
            opinion({heading: 'Import deeply'}),
            opinion({heading: 'Ship it'}),
          ])
        )
      }),
    }))

  test('with only, also cuts every opinion whose anchor it does not name', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const skills = yield* Skills
        const read = yield* skills.reviewerText({text, only: ['ship-it']})
        expect(read).toBe(topic([opinion({heading: 'Ship it'})]))
      }),
    }))
})

describe("operator's own skills", () => {
  test('synced holds the skills of the Categories a project syncs, and no vendored one', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const skills = yield* Skills
        const synced = yield* skills.synced
        expect(Skills.syncedCategories).toEqual(['tooling', 'frontend'])
        expect(synced).toContain('deep-modules')
        expect(synced).toContain('react-composition')
        expect(synced).not.toContain('tanstack-tools')
        expect(synced).not.toContain('tdd')
        expect(synced).toEqual(synced.toSorted())
      }),
    }))

  test('opinionTopics reads each topic of my-opinions, sorted, without its router', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const skills = yield* Skills
        const topics = yield* skills.opinionTopics
        const names = topics.map(found => found.name)
        expect(names).toContain('architecture')
        expect(names).not.toContain('SKILL')
        expect(names).toEqual(names.toSorted())
        const architecture = topics.find(found => found.name === 'architecture')
        expect(architecture?.path).toBe(
          'skills/tooling/my-opinions/architecture.md'
        )
        expect(architecture?.text).toStartWith('# ')
      }),
    }))
})

describe('Skills.installed', () => {
  test('finds a skill in either Agent Directory of a project', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        const root = ProjectRoot.make(folder)
        yield* Files.writeText({
          path: `${folder}/.claude/skills/bun/SKILL.md`,
          text: '---\nname: bun\n---\n',
        })
        yield* Files.writeText({
          path: `${folder}/.agents/skills/tdd/SKILL.md`,
          text: '---\nname: tdd\n---\n',
        })
        yield* Files.writeText({
          path: `${folder}/.agents/skills/empty/README.md`,
          text: 'no skill\n',
        })
        const skills = yield* Skills
        const found = yield* Effect.forEach(
          ['bun', 'tdd', 'empty', 'missing'],
          name => skills.installed({root, name}),
          {concurrency: 'unbounded'}
        )
        expect(Skills.agentDirectories).toEqual([
          '.claude/skills',
          '.agents/skills',
        ])
        expect(found).toEqual([true, true, false, false])
      }),
    }))
})

describe("operator's own skills, in a package that holds none", () => {
  test('synced and opinionTopics die, so a broken install is not read as nothing to check', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const skills = yield* Skills
        const folder = yield* Files.tempFolder
        for (const read of [
          Effect.asVoid(skills.synced),
          Effect.asVoid(skills.opinionTopics),
        ]) {
          const outcome = yield* read.pipe(
            Effect.as('read'),
            Effect.catchDefect(defect => Effect.succeed(String(defect))),
            Effect.provideService(Skills.PackageFolder, folder)
          )
          expect(outcome).toContain("operator's packaged skills are missing")
          expect(outcome).toContain(folder)
        }
      }),
    }))
})
