import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {
  ADULT,
  consumer,
  onFeature,
  shell,
} from '../../fixtures/mutation-testing.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Git, GitFailed} from '../git/main.ts'
import {Project} from '../project/main.ts'
import {Targets} from './targets.ts'

const CHILD = `${ADULT}\nexport function isChild(age: number) {\n  return age < 13\n}\n`

const SENIOR = `${CHILD}\nexport function isSenior(age: number) {\n  return age >= 65\n}\n`

/** Git as one older than 2.38 answers: it has no `merge-tree --write-tree`. */
const gitWithoutMergeTree = Layer.effect(
  Git,
  Effect.gen(function* () {
    const git = yield* Git
    return {
      ...git,
      mergeTree: () =>
        Effect.fail(
          new GitFailed({
            args: ['merge-tree', '--write-tree'],
            stderr: 'error: unknown option `write-tree`',
          })
        ),
    }
  })
).pipe(Layer.provide(Git.layer))

describe('Targets.find, since a ref on a base branch', () => {
  test('starts at the ref when git cannot merge trees', async () =>
    EffectTest.runLive({
      layer: Layer.mergeAll(gitWithoutMergeTree, Project.layer),
      effect: Effect.gen(function* () {
        const root = yield* consumer({})
        yield* onFeature(root)
        yield* Files.writeText({path: `${root}/src/adult.ts`, text: CHILD})
        const round = yield* shell({
          root,
          script: ['git commit -q -am child', 'git rev-parse HEAD'],
        })
        yield* Files.writeText({path: `${root}/src/adult.ts`, text: SENIOR})
        yield* shell({root, script: ['git commit -q -am senior']})
        const targets = yield* Targets.find({
          root,
          cwd: root,
          files: [],
          since: {ref: round, base: 'main', testEdits: 'whole-unit'},
          ignore: [],
        })
        expect(targets).toEqual([
          {unit: 'src/adult.ts', lines: [{start: 8, end: 11}], tests: []},
        ])
      }),
    }))
})
