import {describe, expect, test} from 'bun:test'
import {Effect, Exit, Fiber, Scope} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {GitTest} from '../../lib/git-test.ts'
import {Git} from './main.ts'

const {layer} = Git

const {shell} = GitTest

/** A repo with one commit of `a.ts`, and `ignored.log` in its `.gitignore`. */
const repo = Effect.fn('GitWorktreeTest.repo')(function* () {
  return yield* GitTest.repo([
    "printf 'ignored.log\\n' > .gitignore",
    "printf 'const a = 1\\n' > a.ts",
    'git add -A',
    'git commit -q -m init',
  ])
})

/**
 * A `post-checkout` hook that marks each `git worktree add` with
 * `.git/adding`, then waits up to half a second and logs to `.git/overlaps`
 * when another worktree comes or goes meanwhile.
 */
const WATCH_WORKTREES = [
  "cat > .git/hooks/post-checkout <<'HOOK'",
  '#!/bin/sh',
  'common=$(git rev-parse --path-format=absolute --git-common-dir)',
  'before=$(ls "$common/worktrees")',
  'touch "$common/adding"',
  'for i in $(seq 25); do',
  '  [ "$before" = "$(ls "$common/worktrees")" ] || { echo overlap >> "$common/overlaps"; exit 0; }',
  '  sleep 0.02',
  'done',
  'HOOK',
  'chmod +x .git/hooks/post-checkout',
].join('\n')

/** Waits until a `git worktree add` runs the hook, or fails after five seconds. */
const UNTIL_ADDING =
  'for i in $(seq 500); do [ -e .git/adding ] && exit 0; sleep 0.01; done; exit 1'

const worktreeCount = Effect.fn('GitWorktreeTest.worktreeCount')(function* (
  cwd: string
) {
  const list = yield* shell({cwd, script: 'git worktree list --porcelain'})
  return list.split('\n').filter(line => line.startsWith('worktree ')).length
})

describe('Git.worktree', () => {
  test('checks a commit out detached, and removes it when the scope closes', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        yield* shell({cwd, script: 'echo "const a = 2" > a.ts; echo b > b.ts'})
        const git = yield* Git
        const snapshot = yield* git.snapshot({cwd})
        const scope = yield* Scope.make()
        const worktree = yield* git
          .worktree({cwd, commit: snapshot.commit})
          .pipe(Scope.provide(scope))
        const facts = yield* shell({
          cwd: worktree.path,
          script:
            'git rev-parse HEAD; git symbolic-ref -q HEAD || echo detached; cat a.ts b.ts',
        })
        const open = yield* worktreeCount(cwd)
        yield* Scope.close(scope, Exit.void)
        const closed = yield* worktreeCount(cwd)
        const exists = yield* Files.exists(worktree.path)
        expect(worktree.commit).toBe(snapshot.commit)
        expect(facts.split('\n')).toEqual([
          snapshot.commit,
          'detached',
          'const a = 2',
          'b',
        ])
        expect([open, closed]).toEqual([2, 1])
        expect(exists).toBe(false)
      }),
    }))

  test('is removed when the scope closes on a failure', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        const snapshot = yield* git.snapshot({cwd})
        const opened: string[] = []
        const error = yield* Effect.gen(function* () {
          const worktree = yield* git.worktree({cwd, commit: snapshot.commit})
          opened.push(worktree.path)
          return yield* Effect.fail('Step failed')
        }).pipe(Effect.scoped, Effect.flip)
        const count = yield* worktreeCount(cwd)
        const exists = yield* Files.exists(opened[0] ?? '')
        expect(error).toBe('Step failed')
        expect(opened).toHaveLength(1)
        expect(count).toBe(1)
        expect(exists).toBe(false)
      }),
    }))
})

describe('Git.worktree, while another add of the same repo runs', () => {
  test.each(['add', 'remove'] as const)(
    'a worktree %s waits for it',
    async operation =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const cwd = yield* repo()
          const git = yield* Git
          const {commit} = yield* git.snapshot({cwd})
          const first = yield* Scope.make()
          yield* Effect.addFinalizer(() => Scope.close(first, Exit.void))
          yield* git.worktree({cwd, commit}).pipe(Scope.provide(first))
          yield* shell({cwd, script: WATCH_WORKTREES})
          const adding = yield* git
            .worktree({cwd, commit})
            .pipe(Effect.scoped, Effect.forkChild)
          yield* shell({cwd, script: UNTIL_ADDING})
          yield* operation === 'add'
            ? git.worktree({cwd, commit}).pipe(Effect.scoped)
            : Scope.close(first, Exit.void)
          yield* Fiber.join(adding)
          const overlaps = yield* shell({
            cwd,
            script: 'cat .git/overlaps 2>/dev/null || true',
          })
          expect(overlaps).toBe('')
        }),
      })
  )
})

describe('Git.changedFiles', () => {
  test('lists the tracked files whose content differs from the commit', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        const snapshot = yield* git.snapshot({cwd})
        const untouched = yield* git.changedFiles({
          cwd,
          commit: snapshot.commit,
        })
        yield* shell({
          cwd,
          script: 'echo noise > ignored.log; echo new > new.ts; touch a.ts',
        })
        const untracked = yield* git.changedFiles({
          cwd,
          commit: snapshot.commit,
        })
        yield* shell({cwd, script: 'echo "const a = 2" > a.ts; rm .gitignore'})
        const edited = yield* git.changedFiles({cwd, commit: snapshot.commit})
        expect(untouched).toEqual([])
        expect(untracked).toEqual([])
        expect(edited).toEqual(['.gitignore', 'a.ts'])
      }),
    }))

  test('sees an edit that was committed or unstaged from the real index', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        const snapshot = yield* git.snapshot({cwd})
        yield* shell({
          cwd,
          script: [
            'echo "const a = 3" > a.ts',
            'git commit -q -am edit',
            'git rm -q --cached .gitignore',
          ].join('\n'),
        })
        const changed = yield* git.changedFiles({cwd, commit: snapshot.commit})
        expect(changed).toEqual(['a.ts'])
      }),
    }))
})
