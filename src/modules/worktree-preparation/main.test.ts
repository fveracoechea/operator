import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {GitTest} from '../../lib/git-test.ts'
import {WorktreePreparation} from './main.ts'

const {layer} = WorktreePreparation

const {shell} = GitTest

const project = Effect.fn('WorktreePreparationTest.project')(function* () {
  const controller = yield* GitTest.repo([
    "printf 'node_modules/\\n.env*\\n!.env.example\\n' > .gitignore",
    'mkdir -p local apps/web',
    `printf '{"name":"local","version":"1.0.0"}\\n' > local/package.json`,
    `printf '{"name":"app","private":true,"dependencies":{"local":"file:./local"}}\\n' > package.json`,
    'bun install --silent',
    "printf 'TRACKED=1\\n' > .env.example",
    "printf 'APP_URL=http://localhost\\n' > apps/web/index.ts",
    'git add -A',
    'git commit -q -m init',
    'rm -rf node_modules',
    "printf 'ROOT=1\\n' > .env",
    "printf 'LOCAL=1\\n' > .env.local",
    "printf 'PRODUCTION=1\\n' > .env.production.local",
    "printf 'ENVRC=1\\n' > .envrc",
    "printf 'WEB=1\\n' > apps/web/.env.development.local",
    'mkdir -p node_modules/left',
    "printf 'DEPENDENCY=1\\n' > node_modules/left/.env",
  ])
  return controller
})

const worktreeOf = Effect.fn('WorktreePreparationTest.worktreeOf')(function* (
  controller: string
) {
  const folder = yield* Files.tempFolder
  const worktree = `${folder}/feature`
  yield* shell({
    cwd: controller,
    script: `git worktree add -q -b feature '${worktree}'`,
  })
  return worktree
})

const read = Effect.fn('WorktreePreparationTest.read')(function* (
  path: string
) {
  const text = yield* Files.readText(path)
  return Option.getOrUndefined(text)
})

describe('WorktreePreparation.prepare', () => {
  test('copies only missing ignored .env and .env.* files at the root, then installs', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const controller = yield* project()
        const worktree = yield* worktreeOf(controller)
        yield* Files.writeText({
          path: `${worktree}/.env.local`,
          text: 'MINE=1\n',
        })
        const preparation = yield* WorktreePreparation
        const prepared = yield* preparation.prepare({worktree})
        const canonicalController = yield* Files.canonical({
          root: controller,
          path: '.',
        })
        expect({
          controller: prepared.controller,
          copied: prepared.copied,
          kept: prepared.kept,
          installed: prepared.installed,
        }).toEqual({
          controller: canonicalController,
          copied: ['.env', '.env.production.local'],
          kept: ['.env.local'],
          installed: true,
        })
        const root = yield* read(`${worktree}/.env`)
        const local = yield* read(`${worktree}/.env.local`)
        const production = yield* read(`${worktree}/.env.production.local`)
        const envrc = yield* read(`${worktree}/.envrc`)
        const web = yield* read(`${worktree}/apps/web/.env.development.local`)
        const dependency = yield* read(`${worktree}/node_modules/left/.env`)
        const installed = yield* read(
          `${worktree}/node_modules/local/package.json`
        )
        expect({
          root,
          local,
          production,
          envrc,
          web,
          dependency,
          installed,
        }).toEqual({
          root: 'ROOT=1\n',
          local: 'MINE=1\n',
          production: 'PRODUCTION=1\n',
          envrc: undefined,
          web: undefined,
          dependency: undefined,
          installed: '{"name":"local","version":"1.0.0"}\n',
        })
      }),
    }))

  test('leaves the main checkout alone, and says it is not a linked worktree', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const controller = yield* project()
        const preparation = yield* WorktreePreparation
        const error = yield* preparation
          .prepare({worktree: controller})
          .pipe(Effect.flip)
        expect(error.reason).toBe(
          'it is the main checkout of its repo, not a linked worktree'
        )
        const installed = yield* Files.exists(
          `${controller}/node_modules/local`
        )
        expect(installed).toBe(false)
      }),
    }))

  test('leaves a worktree of a bare repo alone, and says the repo has no main checkout', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        yield* shell({
          cwd: folder,
          script: [
            'git init -q --bare -b main repo.git',
            'git -C repo.git worktree add -q --orphan ../feature',
          ].join('\n'),
        })
        const preparation = yield* WorktreePreparation
        const error = yield* preparation
          .prepare({worktree: `${folder}/feature`})
          .pipe(Effect.flip)
        expect(error.reason).toBe(
          'its repo is bare, so it has no main checkout'
        )
      }),
    }))

  test('leaves a worktree alone when its git common dir is not the .git folder of a checkout', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        yield* shell({
          cwd: folder,
          script: [
            'git init -q -b main --separate-git-dir=store.git main',
            "printf 'LOCAL=1\\n' > main/.env.local",
            'git -C main -c user.name=Test -c user.email=test@example.com commit -q --allow-empty -m init',
            'git -C main worktree add -q -b feature ../feature',
          ].join('\n'),
        })
        const worktree = `${folder}/feature`
        const preparation = yield* WorktreePreparation
        const error = yield* preparation.prepare({worktree}).pipe(Effect.flip)
        expect(error.reason).toBe(
          'its git common dir is not the .git folder of a checkout'
        )
        const local = yield* read(`${worktree}/.env.local`)
        expect(local).toBeUndefined()
      }),
    }))

  test('copies the env files, then fails with bun install’s reason when the lockfile is stale', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const controller = yield* project()
        yield* shell({
          cwd: controller,
          script: [
            `printf '{"name":"app","private":true,"dependencies":{}}\\n' > package.json`,
            'git commit -q -am "drop local"',
          ].join('\n'),
        })
        const worktree = yield* worktreeOf(controller)
        const preparation = yield* WorktreePreparation
        const error = yield* preparation.prepare({worktree}).pipe(Effect.flip)
        expect(error.reason).toContain('bun install --frozen-lockfile exited 1')
        expect(error.reason).toContain('lockfile had changes')
        const local = yield* read(`${worktree}/.env.local`)
        expect(local).toBe('LOCAL=1\n')
      }),
    }))
})
