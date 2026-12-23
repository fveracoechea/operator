import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {GitTest} from '../../lib/git-test.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {Git, Sha} from './main.ts'

interface ShellInput {
  readonly cwd: string
  readonly script: string
}

const shell = Effect.fn('GitTest.shell')(function* (input: ShellInput) {
  const {cwd, script} = input
  const result = yield* Subprocess.run({cmd: ['bash', '-ec', script], cwd})
  if (result.exitCode !== 0) return yield* Effect.die(result.stderr)
  return result.stdout.trim()
})

/** A repo with one commit of `a.ts`, and `ignored.log` in its `.gitignore`. */
const repo = Effect.fn('GitTest.repo')(function* () {
  const cwd = yield* Files.tempFolder
  yield* shell({
    cwd,
    script: [
      'git init -q -b main',
      'git config user.email test@example.com',
      'git config user.name Test',
      "printf 'ignored.log\\n' > .gitignore",
      "printf '// one\\nconst a = 1\\n' > a.ts",
      'git add -A',
      'git commit -q -m init',
    ].join('\n'),
  })
  return cwd
})

const {layer} = Git

describe('Git.treeHash', () => {
  test('is the tree of HEAD on a clean checkout', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        const tree = yield* git.treeHash({cwd})
        const head = yield* shell({cwd, script: 'git rev-parse HEAD^{tree}'})
        expect<string>(tree).toBe(head)
      }),
    }))

  test('changes with an uncommitted edit and an untracked file, not an ignored one', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        const clean = yield* git.treeHash({cwd})
        yield* shell({cwd, script: 'echo noise > ignored.log'})
        const ignored = yield* git.treeHash({cwd})
        yield* shell({cwd, script: 'echo "const a = 2" > a.ts'})
        const edited = yield* git.treeHash({cwd})
        yield* shell({cwd, script: 'echo new > b.ts'})
        const untracked = yield* git.treeHash({cwd})
        expect(ignored).toBe(clean)
        expect(new Set([clean, edited, untracked]).size).toBe(3)
      }),
    }))

  test('sees an edit that keeps the size and modified time of a racily clean file', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        const status = yield* shell({
          cwd,
          script: [
            'git config core.trustctime false',
            'touch -t 202301010000.00 a.ts',
            'git update-index -q --refresh',
            'touch -t 202301010000.00 .git/index',
            "printf '// two\\nconst a = 2\\n' > a.ts",
            'touch -t 202301010000.00 a.ts',
            'git --no-optional-locks status --porcelain',
          ].join('\n'),
        })
        const head = yield* shell({cwd, script: 'git rev-parse HEAD^{tree}'})
        const tree = yield* git.treeHash({cwd})
        expect(status).toBe('M a.ts')
        expect<string>(tree).not.toBe(head)
      }),
    }))

  test('leaves the real index alone', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        yield* shell({
          cwd,
          script: 'echo staged > s.ts; git add s.ts; echo new > u.ts',
        })
        const before = yield* shell({cwd, script: 'git status --porcelain'})
        yield* git.treeHash({cwd})
        const after = yield* shell({cwd, script: 'git status --porcelain'})
        expect(after).toBe(before)
        expect(after).toBe('A  s.ts\n?? u.ts')
      }),
    }))

  test('fails with GitFailed outside a repo', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        const git = yield* Git
        const error = yield* Effect.flip(git.treeHash({cwd}))
        expect(error._tag).toBe('Git.GitFailed')
        expect(error.stderr).toContain('not a git repository')
      }),
    }))
})

describe('Git.snapshot', () => {
  test('commits the working tree on top of HEAD, untracked files included', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        yield* shell({
          cwd,
          script: 'echo "// two" > b.ts; echo noise > ignored.log',
        })
        const snapshot = yield* git.snapshot({cwd})
        const tree = yield* git.treeHash({cwd})
        const facts = yield* shell({
          cwd,
          script: [
            `git rev-parse ${snapshot.commit}^{tree}`,
            `git rev-parse ${snapshot.commit}^ HEAD`,
            `git show ${snapshot.commit}:b.ts`,
            `git cat-file -e ${snapshot.commit}:ignored.log 2>/dev/null && echo has-ignored || echo no-ignored`,
          ].join('\n'),
        })
        const [snapshotTree, parent, head, b, ignored] = facts.split('\n')
        expect(snapshot.tree).toBe(tree)
        expect(snapshotTree).toBe(tree)
        expect(parent).toBe(head)
        expect(b).toBe('// two')
        expect(ignored).toBe('no-ignored')
      }),
    }))

  test('gives the same commit for the same tree', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        const first = yield* git.snapshot({cwd})
        const second = yield* git.snapshot({cwd})
        expect(second.commit).toBe(first.commit)
      }),
    }))

  test('works in a repo with no commit yet', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        yield* shell({cwd, script: 'git init -q -b main; echo "// x" > x.ts'})
        const git = yield* Git
        const snapshot = yield* git.snapshot({cwd})
        const x = yield* shell({
          cwd,
          script: `git show ${snapshot.commit}:x.ts`,
        })
        expect(x).toBe('// x')
      }),
    }))
})

describe('Git.grepCount', () => {
  test('counts the matching lines of each file under the paths, at a commit', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        yield* shell({
          cwd,
          script:
            "mkdir -p src; printf '// a\\n// b\\nx\\n' > src/c.ts; printf 'y\\n' > src/d.ts",
        })
        const snapshot = yield* git.snapshot({cwd})
        yield* shell({cwd, script: "printf '// later\\n' > src/d.ts"})
        const counts = yield* git.grepCount({
          cwd,
          commit: snapshot.commit,
          pattern: '^[[:space:]]*//',
          paths: ['src'],
        })
        expect(counts).toEqual([{path: 'src/c.ts', count: 2}])
      }),
    }))

  test('gives no counts when nothing matches', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        const snapshot = yield* git.snapshot({cwd})
        const counts = yield* git.grepCount({
          cwd,
          commit: snapshot.commit,
          pattern: 'nothing-like-this',
          paths: ['a.ts'],
        })
        expect(counts).toEqual([])
      }),
    }))
})

describe('Git.topLevel', () => {
  test('is the top of the checkout a folder deep inside it belongs to', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const top = yield* shell({cwd, script: 'mkdir -p src/deep && pwd -P'})
        const git = yield* Git
        const found = yield* git.topLevel({cwd: `${cwd}/src/deep`})
        expect(found).toBe(top)
      }),
    }))

  test('fails with GitFailed outside a repo', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        const git = yield* Git
        const error = yield* Effect.flip(git.topLevel({cwd}))
        expect(error._tag).toBe('Git.GitFailed')
      }),
    }))
})

describe('Git.fetch', () => {
  test("fetches refs from origin, returns the first one's commit, and moves origin's tracking branch", async () =>
    EffectTest.runLive({
      layer: Git.layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.clone(['git commit -q --allow-empty -m one'])
        const origin = `${cwd}/../origin`
        const pull = yield* GitTest.shell({
          cwd: origin,
          script: [
            'git switch -q -c topic',
            'git commit -q --allow-empty -m topic',
            'git update-ref refs/pull/3/head HEAD',
            'git switch -q main',
            'git commit -q --allow-empty -m two',
            'git rev-parse refs/pull/3/head',
          ].join('\n'),
        })
        const main = yield* GitTest.shell({
          cwd: origin,
          script: 'git rev-parse main',
        })
        const git = yield* Git
        const fetched = yield* git.fetch({
          cwd,
          refs: ['refs/pull/3/head', 'refs/heads/main'],
        })
        const tracking = yield* git.resolve({cwd, rev: 'origin/main'})
        expect(fetched).toBe(Sha.make(pull))
        expect(tracking).toEqual(Option.some(Sha.make(main)))
      }),
    }))

  test('fails on a ref origin does not have', async () =>
    EffectTest.runLive({
      layer: Git.layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.clone(['git commit -q --allow-empty -m one'])
        const git = yield* Git
        const error = yield* git
          .fetch({cwd, refs: ['refs/pull/9/head']})
          .pipe(Effect.flip)
        expect(error._tag).toBe('Git.GitFailed')
      }),
    }))
})
