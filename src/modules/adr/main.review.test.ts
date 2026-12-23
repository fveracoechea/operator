import type {ProjectInput} from '../../fixtures/adr-review.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {BASE, adrText, project} from '../../fixtures/adr-review.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {GitTest} from '../../lib/git-test.ts'
import {PackageRoot} from '../../lib/package-root.ts'
import {Git, Sha} from '../git/main.ts'
import {Adr, CriticReport} from './main.ts'

const layer = Layer.merge(Adr.layer, Git.layer)

const TARGET = {_tag: 'WorkingTree', base: 'main'} as const

/** What the project's working tree changed under `docs/adr`. */
const changesOf = Effect.fn('AdrReviewTest.changesOf')(function* (
  input: ProjectInput
) {
  const cwd = yield* project(input)
  const adr = yield* Adr
  const changes = yield* adr.diff({cwd, target: TARGET})
  return {cwd, changes}
})

/** The numbering findings on the project's working tree. */
const numberingOf = Effect.fn('AdrReviewTest.numberingOf')(function* (
  input: ProjectInput
) {
  const {cwd, changes} = yield* changesOf(input)
  const adr = yield* Adr
  return yield* adr.numbering({cwd, changes})
})

describe('Adr.diff', () => {
  test('lists what the working tree changed under docs/adr since its merge-base, with the patch', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, changes} = yield* changesOf({
          base: BASE,
          head: {
            'docs/adr/0001-one.md': adrText('0001', 'One, reworded'),
            'docs/adr/0003-three.md': adrText('0003', 'Three'),
            'src/a.ts': 'export const a = 2\n',
          },
          remove: ['docs/adr/0002-two.md'],
        })
        const base = yield* GitTest.shell({cwd, script: 'git rev-parse main'})
        expect(changes.base).toBe(Sha.make(base))
        expect(changes.changes).toEqual([
          {status: 'modified', path: 'docs/adr/0001-one.md'},
          {status: 'deleted', path: 'docs/adr/0002-two.md'},
          {status: 'added', path: 'docs/adr/0003-three.md'},
        ])
        expect(changes.diff).toContain('+# ADR-0003: Three')
        expect(changes.diff).not.toContain('src/a.ts')
      }),
    }))

  test('lists nothing when the working tree changed no ADR', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {changes} = yield* changesOf({
          base: BASE,
          head: {'src/a.ts': 'export const a = 2\n'},
        })
        expect(changes.changes).toEqual([])
        expect(changes.diff).toBe('')
      }),
    }))
})

describe('Adr.numbering', () => {
  test('finds nothing when every number is in its place', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const findings = yield* numberingOf({
          base: {...BASE, 'docs/adr/README.md': 'The index.\n'},
          head: {
            'docs/adr/0003-three.md': adrText(
              '0003',
              'Three',
              '\nRelated: ADR-0001 (it narrows it).\n'
            ),
          },
        })
        expect(findings).toEqual([])
      }),
    }))

  test('blocks an ADR whose title line names another number than its file', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const findings = yield* numberingOf({
          base: BASE,
          head: {'docs/adr/0003-three.md': adrText('0004', 'Three')},
        })
        expect(findings).toEqual([
          {
            path: 'docs/adr/0003-three.md',
            findings: [
              {
                severity: 'blocking',
                check: 'numbering',
                quote: '# ADR-0004: Three',
                requires:
                  'The title line is "# ADR-0003: <the decision>", with the number of its file name.',
              },
            ],
          },
        ])
      }),
    }))

  test('blocks a gap in the numbers, also one a deletion leaves', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const added = yield* numberingOf({
          base: BASE,
          head: {'docs/adr/0004-four.md': adrText('0004', 'Four')},
        })
        const deleted = yield* numberingOf({
          base: BASE,
          head: {},
          remove: ['docs/adr/0001-one.md'],
        })
        expect(added).toEqual([
          {
            path: 'docs/adr',
            findings: [
              {
                severity: 'blocking',
                check: 'numbering',
                quote: '0001, 0002, 0004',
                requires:
                  'ADRs are numbered from 0001 with no gaps, and 0003 is missing.',
              },
            ],
          },
        ])
        expect(deleted[0]?.findings[0]?.requires).toBe(
          'ADRs are numbered from 0001 with no gaps, and 0001 is missing.'
        )
      }),
    }))

  test('blocks two ADRs with one number', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const findings = yield* numberingOf({
          base: BASE,
          head: {'docs/adr/0002-other.md': adrText('0002', 'Other')},
        })
        expect(findings).toEqual([
          {
            path: 'docs/adr',
            findings: [
              {
                severity: 'blocking',
                check: 'numbering',
                quote: 'docs/adr/0002-other.md, docs/adr/0002-two.md',
                requires:
                  'Each ADR has its own number, and 0002 is used twice.',
              },
            ],
          },
        ])
      }),
    }))

  test('blocks a changed ADR that names an ADR-NNNN that does not exist', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const findings = yield* numberingOf({
          base: BASE,
          head: {
            'docs/adr/0003-three.md': adrText(
              '0003',
              'Three',
              '\nRelated: ADR-0002, ADR-0009 and ADR-0009 again.\n'
            ),
          },
        })
        expect(findings).toEqual([
          {
            path: 'docs/adr/0003-three.md',
            findings: [
              {
                severity: 'blocking',
                check: 'numbering',
                quote: 'ADR-0009',
                requires:
                  'Every ADR-NNNN names an ADR in docs/adr, and there is no ADR-0009.',
              },
            ],
          },
        ])
      }),
    }))

  test('blocks a changed ADR that is a link, and a linked docs/adr', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const file = yield* numberingOf({
          base: BASE,
          head: {},
          links: {'docs/adr/0003-three.md': '../../src/a.ts'},
        })
        const folder = yield* numberingOf({
          base: {'elsewhere/0001-one.md': adrText('0001', 'One')},
          head: {},
          links: {'docs/adr': '../elsewhere'},
        })
        const regular = {
          severity: 'blocking',
          check: 'regular-file',
          requires:
            'An ADR is a regular file in docs/adr, so a link is not reviewed.',
        } as const
        expect(file).toEqual([
          {
            path: 'docs/adr/0003-three.md',
            findings: [{...regular, quote: 'docs/adr/0003-three.md'}],
          },
        ])
        expect(folder).toEqual([
          {path: 'docs/adr', findings: [{...regular, quote: 'docs/adr'}]},
        ])
      }),
    }))

  test('blocks an ADR the change left alone that names an ADR the change deletes', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const found = yield* numberingOf({
          base: {
            ...BASE,
            'docs/adr/0001-one.md': adrText(
              '0001',
              'One',
              '\nSuperseded by ADR-0002.\n'
            ),
          },
          head: {},
          remove: ['docs/adr/0002-two.md'],
        })
        expect(found).toEqual([
          {
            path: 'docs/adr/0001-one.md',
            findings: [
              {
                severity: 'blocking',
                check: 'numbering',
                quote: 'ADR-0002',
                requires:
                  'Every ADR-NNNN names an ADR in docs/adr, and this change deletes ADR-0002.',
              },
            ],
          },
        ])
      }),
    }))

  test('blocks a changed ADR numbered 0000, and leaves one the change did not touch', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const zero = {'docs/adr/0000-zero.md': adrText('0000', 'Zero')}
        const added = yield* numberingOf({base: BASE, head: zero})
        const kept = yield* numberingOf({
          base: {...BASE, ...zero},
          head: {'docs/adr/0001-one.md': adrText('0001', 'One, reworded')},
        })
        expect(added).toEqual([
          {
            path: 'docs/adr/0000-zero.md',
            findings: [
              {
                severity: 'blocking',
                check: 'numbering',
                quote: 'docs/adr/0000-zero.md',
                requires: 'ADRs are numbered from 0001, so no ADR holds 0000.',
              },
            ],
          },
        ])
        expect(kept).toEqual([])
      }),
    }))
})

describe('Adr.workspace', () => {
  test("holds the head's ADRs and the diff inputs, and nothing else of the project", async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, changes} = yield* changesOf({
          base: {...BASE, '.opencode/plugins/x.ts': 'export default {}\n'},
          head: {
            'docs/adr/0001-one.md': adrText('0001', 'One, reworded'),
            'docs/adr/0003-three.md': adrText('0003', 'Three'),
          },
          remove: ['docs/adr/0002-two.md'],
          links: {'docs/adr/0004-link.md': '../../CLAUDE.md'},
        })
        const adr = yield* Adr
        const git = yield* Git
        const folder = yield* adr.workspace({cwd, changes})
        const files = yield* Files.glob({cwd: folder, pattern: '**/*'})
        const one = yield* Files.readText(`${folder}/docs/adr/0001-one.md`)
        const listed = yield* Files.readText(
          `${folder}/inputs/changed-files.txt`
        )
        const diff = yield* Files.readText(`${folder}/inputs/adr.diff`)
        const top = yield* git.topLevel({cwd: folder})
        expect(files).toEqual([
          'docs/adr/0001-one.md',
          'docs/adr/0003-three.md',
          'inputs/adr.diff',
          'inputs/changed-files.txt',
        ])
        expect(one._tag === 'Some' && one.value).toBe(
          adrText('0001', 'One, reworded')
        )
        expect(listed._tag === 'Some' && listed.value).toBe(
          [
            'modified\tdocs/adr/0001-one.md',
            'deleted\tdocs/adr/0002-two.md',
            'added\tdocs/adr/0003-three.md',
            'added\tdocs/adr/0004-link.md',
            '',
          ].join('\n')
        )
        expect(diff._tag === 'Some' && diff.value).toBe(changes.diff)
        const repoRoot = yield* Files.canonical({root: top, path: '.'})
        const workspace = yield* Files.canonical({root: folder, path: '.'})
        expect(repoRoot).toBe(workspace)
      }),
    }))
})

describe('Adr.criticSession', () => {
  test('runs the adr-critic in the workspace with the adr skill it may read, naming each changed file', () => {
    const session = Adr.criticSession({
      workspace: '/tmp/workspace',
      changes: {
        head: Sha.make('a'.repeat(40)),
        base: Sha.make('b'.repeat(40)),
        changes: [
          {status: 'modified', path: 'docs/adr/0001-one.md'},
          {status: 'added', path: 'docs/adr/0003-three.md'},
        ],
        diff: '',
      },
    })
    expect(session.agent).toBe('adr-critic')
    expect(session.report).toBe(CriticReport)
    expect(session.cwd).toBe('/tmp/workspace')
    expect(session.reads).toEqual([`${PackageRoot.path}/skills/tooling/adr`])
    expect(session.prompt).toContain('inputs/changed-files.txt')
    expect(session.prompt).toContain('inputs/adr.diff')
    expect(session.prompt).toContain('- modified docs/adr/0001-one.md')
    expect(session.prompt).toContain('- added docs/adr/0003-three.md')
  })
})
