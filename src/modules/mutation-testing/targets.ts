import type {LineRange, Sha} from '../git/main.ts'

import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'
import {Git} from '../git/main.ts'
import {Project} from '../project/main.ts'
import {FileNotMutable, NoMergeBase} from './errors.ts'

/** One unit to mutate: whole when `lines` is undefined, or only those lines. */
export interface Target {
  readonly unit: string
  readonly lines: readonly LineRange[] | undefined
  readonly tests: readonly string[]
}

/**
 * The lines changed between the merge base with `ref` and the working tree;
 * with `base`, only the files the branch changes since its fork from it, and
 * with `changedOnly`, no unit for a changed test.
 */
export interface Since {
  readonly ref: string
  readonly base?: string | undefined
  readonly changedOnly?: boolean | undefined
}

export interface FindInput {
  readonly root: string
  readonly cwd: string
  readonly files: readonly string[]
  readonly since: Since | undefined
  readonly ignore: readonly string[]
}

interface Start {
  readonly from: Sha
  readonly own: ReadonlySet<string> | undefined
}

interface PathInput {
  readonly root: string
  readonly path: string
}

interface ExcludedInput {
  readonly path: string
  readonly ignore: readonly string[]
}

interface RefInput {
  readonly root: string
  readonly ref: string
}

interface SinceInput {
  readonly root: string
  readonly since: Since
}

const CODE_FILE = /\.[cm]?[jt]sx?$/u

const GENERATED_FILE = /\.generated\.[cm]?[jt]sx?$/u

/** Why Stryker never mutates a file, or undefined when it may. */
function excluded(input: ExcludedInput) {
  const {path, ignore} = input
  if (!CODE_FILE.test(path)) return 'it is not JavaScript or TypeScript'
  if (
    GENERATED_FILE.test(path) ||
    path.split('/').slice(0, -1).includes('generated')
  )
    return 'it is generated'
  if (ignore.some(glob => new Bun.Glob(glob).match(path)))
    return 'operator.mutate.ignore names it'
  return undefined
}

const exists = Effect.fnUntraced(function* (input: PathInput) {
  return yield* Files.exists(`${input.root}/${input.path}`)
})

function folderOf(path: string) {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash + 1)
}

/** The tests beside a unit, through the same mapping `structure` uses. */
const testsBeside = Effect.fnUntraced(function* (input: PathInput) {
  const {root, path} = input
  const project = yield* Project
  const folder = folderOf(path)
  const names = yield* Files.glob({cwd: `${root}/${folder}`, pattern: '*'})
  const tests = yield* Effect.filter(
    names.map(name => `${folder}${name}`),
    test => Effect.map(project.unitsOfTest(test), units => units.includes(path))
  )
  return tests.toSorted()
})

/** A test stands for each unit beside it that exists; any other file, itself. */
const existingUnits = Effect.fnUntraced(function* (input: PathInput) {
  const {root, path} = input
  const project = yield* Project
  const units = yield* project.unitsOfTest(path)
  if (units.length === 0) return [path]
  return yield* Effect.filter(units, unit => exists({root, path: unit}))
})

const resolved = Effect.fnUntraced(function* (input: RefInput) {
  const {root, ref} = input
  const git = yield* Git
  const head = yield* git.resolve({cwd: root, rev: 'HEAD'})
  const commit = yield* git.resolve({cwd: root, rev: ref})
  if (Option.isNone(commit) || Option.isNone(head))
    return yield* new NoMergeBase({ref, reason: 'git knows no such commit'})
  const base = yield* git.mergeBase({
    cwd: root,
    head: head.value,
    base: commit.value,
  })
  if (Option.isNone(base))
    return yield* new NoMergeBase({ref, reason: 'it shares no history'})
  return {commit: commit.value, base: base.value, head: head.value}
})

/** The merge base of HEAD and `ref`, which an unknown ref or a repo lacks. */
function mergeBase(input: RefInput) {
  return resolved(input).pipe(
    Effect.catchTag('Git.GitFailed', failed =>
      Effect.fail(
        new NoMergeBase({ref: input.ref, reason: failed.stderr.trim()})
      )
    )
  )
}

/**
 * Where the changes start, and the files the branch changes since its fork
 * from `base`: a merge of the base branch after `since` brings in lines that
 * are not the branch's own, so the diff starts at `since` with the fork merged
 * in, at `since` on a conflict or when git cannot merge trees, as before 2.38,
 * and at the merge base with `since` when a force push left it out of HEAD's
 * history.
 */
const start = Effect.fnUntraced(function* (input: SinceInput) {
  const {root, since} = input
  const git = yield* Git
  const {ref, base} = since
  if (base === undefined) {
    const found = yield* mergeBase({root, ref})
    return {from: found.base, own: undefined} satisfies Start
  }
  const fork = yield* mergeBase({root, ref: base})
  const changed = yield* git
    .changedNames({cwd: root, from: fork.base})
    .pipe(Effect.orDie)
  const own = new Set(changed)
  const found = yield* mergeBase({root, ref})
  const ancestor = yield* git
    .isAncestor({cwd: root, ancestor: found.commit, head: found.head})
    .pipe(Effect.orDie)
  if (!ancestor) return {from: found.base, own} satisfies Start
  const merged = yield* git
    .mergeTree({cwd: root, ours: found.commit, theirs: fork.base})
    .pipe(Effect.catchTag('Git.GitFailed', () => Effect.succeedNone))
  return {
    from: Option.getOrElse(merged, () => found.commit),
    own,
  } satisfies Start
})

interface AddInput {
  readonly path: string
  readonly lines?: readonly LineRange[] | undefined
}

/** What to mutate in each file, where an undefined entry is the whole file. */
function changesOf(changedOnly: boolean) {
  const files = new Map<string, readonly LineRange[] | undefined>()
  function add(input: AddInput) {
    const {path, lines} = input
    const known = files.get(path)
    const whole = files.has(path) && known === undefined
    files.set(
      path,
      whole || lines === undefined ? undefined : [...(known ?? []), ...lines]
    )
  }
  return {
    files,
    add,
    addChanged: Effect.fnUntraced(function* (input: ChangedInput) {
      const {root, path, lines} = input
      const project = yield* Project
      const units = yield* project.unitsOfTest(path)
      if (units.length === 0) {
        add({path, lines})
        return
      }
      if (changedOnly) return
      const existing = yield* existingUnits({root, path})
      for (const unit of existing) add({path: unit})
    }),
  }
}

interface ChangedInput {
  readonly root: string
  readonly path: string
  readonly lines?: readonly LineRange[]
}

type Changes = ReturnType<typeof changesOf>

interface AddSinceInput {
  readonly root: string
  readonly since: Since
  readonly changes: Changes
}

/**
 * Every change since the start: committed, staged, unstaged, and untracked
 * files as a whole.
 */
const addSince = Effect.fnUntraced(function* (input: AddSinceInput) {
  const {root, since, changes} = input
  const git = yield* Git
  const {from, own} = yield* start({root, since})
  const ranges = yield* git.changedRanges({cwd: root, from}).pipe(Effect.orDie)
  const untracked = yield* git.untracked({cwd: root}).pipe(Effect.orDie)
  yield* Effect.forEach(
    ranges.filter(file => own?.has(file.path) ?? true),
    file => changes.addChanged({root, path: file.path, lines: file.ranges}),
    {discard: true, concurrency: 'unbounded'}
  )
  yield* Effect.forEach(untracked, path => changes.addChanged({root, path}), {
    discard: true,
    concurrency: 'unbounded',
  })
})

interface NamedInput {
  readonly root: string
  readonly cwd: string
  readonly file: string
  readonly ignore: readonly string[]
}

/** The units a named file stands for, or why it cannot be mutated. */
const named = Effect.fnUntraced(function* (input: NamedInput) {
  const {root, cwd, file, ignore} = input
  const path = Files.relative({
    root,
    path: Files.resolve({root: cwd, path: file}),
  })
  const found = !path.startsWith('..') && (yield* exists({root, path}))
  if (!found)
    return yield* new FileNotMutable({
      file,
      reason: `no file '${file}' in the project`,
    })
  const units = yield* existingUnits({root, path})
  if (units.length === 0)
    return yield* new FileNotMutable({
      file,
      reason: `no unit sits beside '${file}'`,
    })
  const why = units
    .map(unit => excluded({path: unit, ignore}))
    .find(reason => reason !== undefined)
  if (why !== undefined)
    return yield* new FileNotMutable({
      file,
      reason: `operator mutate never mutates '${file}': ${why}.`,
    })
  return units
})

interface TargetsInput {
  readonly root: string
  readonly changes: Changes
  readonly ignore: readonly string[]
}

const targetsOf = Effect.fnUntraced(function* (input: TargetsInput) {
  const {root, changes, ignore} = input
  const mutable = [...changes.files]
    .filter(([path]) => excluded({path, ignore}) === undefined)
    .toSorted(([a], [b]) => a.localeCompare(b))
  const present = yield* Effect.filter(
    mutable,
    ([path]) => exists({root, path}),
    {concurrency: 'unbounded'}
  )
  return yield* Effect.forEach(
    present,
    ([unit, lines]) =>
      Effect.map(testsBeside({root, path: unit}), (tests): Target => ({
        unit,
        lines,
        tests,
      })),
    {concurrency: 'unbounded'}
  )
})

/**
 * The units to mutate, from the files a caller named and the changes since a
 * ref, in path order.
 */
export const Targets = {
  find: Effect.fn('MutationTesting.targets')(function* (input: FindInput) {
    const {root, cwd, files, since, ignore} = input
    const changes = changesOf(since?.changedOnly === true)
    const units = yield* Effect.forEach(
      files,
      file => named({root, cwd, file, ignore}),
      {concurrency: 1}
    )
    for (const unit of units.flat()) changes.add({path: unit})
    if (since !== undefined) yield* addSince({root, since, changes})
    return yield* targetsOf({root, changes, ignore})
  }),
}
