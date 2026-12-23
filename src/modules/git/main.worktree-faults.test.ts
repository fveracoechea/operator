import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {GitTest} from '../../lib/git-test.ts'
import {Git} from './main.ts'

const {layer} = Git

const {shell} = GitTest

/** A repo with one commit of `a.ts`. */
const repo = Effect.fn('GitFaultsTest.repo')(function* () {
  return yield* GitTest.repo([
    "printf 'const a = 1\\n' > a.ts",
    'git add -A',
    'git commit -q -m init',
  ])
})

const FAILING_HOOK = [
  "printf '#!/bin/sh\\nexit 1\\n' > .git/hooks/post-checkout",
  'chmod +x .git/hooks/post-checkout',
].join('\n')

/**
 * The admin folder of a worktree as another process's `git worktree add` holds
 * it while it writes `commondir`, gone a moment later.
 */
const HALF_MADE = [
  'mkdir -p .git/worktrees/other',
  'echo "$PWD/../other/.git" > .git/worktrees/other/gitdir',
  ': > .git/worktrees/other/commondir',
  '(sleep 0.2; rm -r .git/worktrees/other) >/dev/null 2>&1 &',
].join('\n')

describe('Git.worktree faults', () => {
  test('leaves no worktree entry when a post-checkout hook fails the add', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        const {commit} = yield* git.snapshot({cwd})
        yield* shell({cwd, script: FAILING_HOOK})
        const result = yield* git
          .worktree({cwd, commit})
          .pipe(Effect.scoped, Effect.result)
        const entries = yield* shell({
          cwd,
          script: 'ls .git/worktrees 2>/dev/null || true',
        })
        expect(result._tag).toBe('Failure')
        expect(entries).toBe('')
      }),
    }))

  test('waits out a worktree that another process is still adding', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        const {commit} = yield* git.snapshot({cwd})
        yield* shell({cwd, script: HALF_MADE})
        const text = yield* git.worktree({cwd, commit}).pipe(
          Effect.flatMap(({path}) => shell({cwd: path, script: 'cat a.ts'})),
          Effect.scoped
        )
        expect(text).toBe('const a = 1')
      }),
    }))
})

describe('Git.snapshot faults', () => {
  test('keeps its commit through a git gc that prunes every loose object', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        yield* shell({cwd, script: 'echo "const a = 2" > a.ts'})
        const git = yield* Git
        const {commit} = yield* git.snapshot({cwd})
        yield* shell({cwd, script: 'git gc --quiet --prune=now'})
        const text = yield* git.worktree({cwd, commit}).pipe(
          Effect.flatMap(({path}) => shell({cwd: path, script: 'cat a.ts'})),
          Effect.scoped
        )
        const branches = yield* shell({
          cwd,
          script: 'git branch --all --format="%(refname)"; git tag',
        })
        expect(text).toBe('const a = 2')
        expect(branches).toBe('refs/heads/main')
      }),
    }))
})
