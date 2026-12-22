import {describe, expect, test} from 'bun:test'
import {Effect, Exit, Option, Schema} from 'effect'

import {EffectTest} from './effect-test.ts'
import {Files} from './files.ts'
import {Subprocess} from './subprocess.ts'

const Note = Schema.Struct({title: Schema.String, pages: Schema.Int})

describe('Files', () => {
  test('writes text into folders it creates, and reads it back', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        yield* Files.writeText({path: `${root}/a/b/note.txt`, text: 'hello'})
        const text = yield* Files.readText(`${root}/a/b/note.txt`)
        expect(text).toEqual(Option.some('hello'))
      }),
    }))

  test('reads a missing file as none', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        const text = yield* Files.readText(`${root}/missing.txt`)
        expect(text).toEqual(Option.none())
      }),
    }))

  test('sees a file as existing, and a missing one as not', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        yield* Files.writeText({path: `${root}/file.txt`, text: 'x'})
        const found = yield* Effect.all(
          [Files.exists(`${root}/file.txt`), Files.exists(`${root}/nothing`)],
          {concurrency: 'unbounded'}
        )
        expect(found).toEqual([true, false])
      }),
    }))

  test('sees a folder as a folder, and a file or a missing path as not', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        yield* Files.writeText({path: `${root}/sub/file.txt`, text: 'x'})
        const found = yield* Effect.all(
          [
            Files.isFolder(`${root}/sub`),
            Files.isFolder(`${root}/sub/file.txt`),
            Files.isFolder(`${root}/nothing`),
          ],
          {concurrency: 'unbounded'}
        )
        expect(found).toEqual([true, false, false])
      }),
    }))

  test('sees a regular file or a link to one as a file, and a pipe, a folder or a dangling link as not', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        yield* Files.writeText({path: `${root}/sub/file.txt`, text: 'x'})
        yield* Subprocess.run({
          cmd: [
            'sh',
            '-c',
            'mkfifo pipe && ln -s sub/file.txt to-file && ln -s sub to-folder && ln -s gone to-nothing',
          ],
          cwd: root,
        })
        const found = yield* Effect.forEach(
          ['sub/file.txt', 'to-file', 'pipe', 'sub', 'to-folder', 'to-nothing'],
          path => Files.isFile(`${root}/${path}`),
          {concurrency: 'unbounded'}
        )
        expect(found).toEqual([true, true, false, false, false, false])
      }),
    }))

  test('removes a temporary folder when its scope closes', async () => {
    const root = await EffectTest.run({
      effect: Effect.gen(function* () {
        const path = yield* Files.tempFolder
        yield* Files.writeText({path: `${path}/inside.txt`, text: 'x'})
        return path
      }),
    })
    expect(await Bun.file(`${root}/inside.txt`).exists()).toBe(false)
  })

  test('writes JSON encoded with a Schema, and decodes it back', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        const path = `${root}/note.json`
        yield* Files.writeJson({
          path,
          schema: Note,
          value: {title: 'a', pages: 2},
        })
        const text = yield* Files.readText(path)
        const note = yield* Files.readJson({path, schema: Note})
        expect(text).toEqual(
          Option.some('{\n  "title": "a",\n  "pages": 2\n}\n')
        )
        expect(note).toEqual(Option.some({title: 'a', pages: 2}))
      }),
    }))

  test('fails with a SchemaError on JSON that does not decode or parse', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        yield* Files.writeText({path: `${root}/bad.json`, text: '{"title": 1}'})
        yield* Files.writeText({path: `${root}/broken.json`, text: '{"title"'})
        const wrong = yield* Effect.flip(
          Files.readJson({path: `${root}/bad.json`, schema: Note})
        )
        const broken = yield* Effect.flip(
          Files.readJson({path: `${root}/broken.json`, schema: Note})
        )
        expect([wrong._tag, broken._tag]).toEqual([
          'SchemaError',
          'SchemaError',
        ])
      }),
    }))

  test('reads missing JSON as none', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        const note = yield* Files.readJson({
          path: `${root}/none.json`,
          schema: Note,
        })
        expect(note).toEqual(Option.none())
      }),
    }))

  test('resolves a path against a root, with dots and doubled slashes gone', () => {
    expect([
      Files.resolve({root: '/project', path: 'src/./a//b.ts'}),
      Files.resolve({root: '/project', path: 'docs/x/../adr'}),
      Files.resolve({root: '/project', path: '/elsewhere/c.ts'}),
    ]).toEqual(['/project/src/a/b.ts', '/project/docs/adr', '/elsewhere/c.ts'])
  })

  test('names a path relative to a root, with `/` between its parts', () => {
    expect([
      Files.relative({root: '/project', path: '/project/src/a.ts'}),
      Files.relative({root: '/project', path: 'src/./a//b.ts'}),
      Files.relative({root: '/project', path: '/elsewhere/c.ts'}),
      Files.relative({root: '/project', path: '/project'}),
    ]).toEqual(['src/a.ts', 'src/a/b.ts', '../elsewhere/c.ts', ''])
  })

  test('normalizes a relative path, keeping it relative', () => {
    expect([
      Files.normalize('./src/'),
      Files.normalize('docs//code-style/../style'),
      Files.normalize('src'),
    ]).toEqual(['src/', 'docs/style', 'src'])
  })

  test('lists the files and folders in a folder, and a missing folder as empty', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        yield* Files.writeText({path: `${root}/b/inner.txt`, text: ''})
        yield* Files.writeText({path: `${root}/a.txt`, text: ''})
        const listed = yield* Files.entries(root)
        const missing = yield* Files.entries(`${root}/missing`)
        expect(listed.toSorted((x, y) => x.name.localeCompare(y.name))).toEqual(
          [
            {name: 'a.txt', isFile: true, isFolder: false},
            {name: 'b', isFile: false, isFolder: true},
          ]
        )
        expect(missing).toEqual([])
      }),
    }))

  test('globs the files under a folder in order, and a missing folder as none', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        yield* Files.writeText({path: `${root}/b/two.md`, text: ''})
        yield* Files.writeText({path: `${root}/a.md`, text: ''})
        yield* Files.writeText({path: `${root}/c.txt`, text: ''})
        const found = yield* Files.glob({cwd: root, pattern: '**/*.md'})
        const missing = yield* Files.glob({
          cwd: `${root}/missing`,
          pattern: '**/*.md',
        })
        expect({found, missing}).toEqual({
          found: ['a.md', 'b/two.md'],
          missing: [],
        })
      }),
    }))

  test('canonical follows linked folders and a linked leaf, and keeps a missing tail as written', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        yield* Subprocess.run({
          cmd: [
            'bash',
            '-ec',
            'mkdir -p real/inner && ln -s real linked && ln -s real/inner/target.md leaf && ln -s loop loop',
          ],
          cwd: root,
        })
        const real = yield* Subprocess.run({cmd: ['pwd', '-P'], cwd: root})
        const top = real.stdout.trim()
        const paths = yield* Effect.forEach(
          [
            'linked/inner/new/file.md',
            `${root}/linked`,
            'leaf',
            'real/../linked/inner',
            'loop/x.md',
            'loop',
            '/operator-missing-top/x.md',
            '/',
          ],
          path => Files.canonical({root, path}),
          {concurrency: 'unbounded'}
        )
        expect(paths).toEqual([
          `${top}/real/inner/new/file.md`,
          `${top}/real`,
          `${top}/real/inner/target.md`,
          `${top}/real/inner`,
          `${top}/loop/x.md`,
          `${top}/loop`,
          '/operator-missing-top/x.md',
          '/',
        ])
      }),
    }))

  test('writes a private file, in folders only its owner can open', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        yield* Files.writePrivate({
          path: `${root}/state/operator/grant`,
          text: '',
        })
        const modes = yield* Effect.forEach(
          ['state', 'state/operator', 'state/operator/grant'],
          path =>
            Effect.promise(async () => Bun.file(`${root}/${path}`).stat()).pipe(
              Effect.map(({mode}) => mode.toString(8).slice(-3))
            ),
          {concurrency: 'unbounded'}
        )
        expect(modes).toEqual(['700', '700', '600'])
      }),
    }))

  test('copies a file and removes one, and removing a missing file is fine', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        yield* Files.writeText({path: `${root}/from.txt`, text: 'copied'})
        yield* Files.copy({from: `${root}/from.txt`, to: `${root}/to.txt`})
        yield* Files.remove(`${root}/from.txt`)
        yield* Files.remove(`${root}/never.txt`)
        const copied = yield* Files.readText(`${root}/to.txt`)
        const source = yield* Files.exists(`${root}/from.txt`)
        expect({copied, source}).toEqual({
          copied: Option.some('copied'),
          source: false,
        })
      }),
    }))

  test('copies a new file into folders it creates, with its mode, and never replaces a path that exists', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        yield* Files.writePrivate({path: `${root}/from.txt`, text: 'new'})
        yield* Files.writeText({path: `${root}/mine.txt`, text: 'mine'})
        yield* Subprocess.run({
          cmd: ['ln', '-s', 'nowhere.txt', 'dangling.txt'],
          cwd: root,
        })
        const copied = yield* Effect.forEach(
          ['a/b/to.txt', 'mine.txt', 'dangling.txt'],
          path =>
            Files.copyNew({from: `${root}/from.txt`, to: `${root}/${path}`}),
          {concurrency: 1}
        )
        const mode = yield* Effect.promise(async () =>
          Bun.file(`${root}/a/b/to.txt`).stat()
        )
        expect({
          copied,
          to: yield* Files.readText(`${root}/a/b/to.txt`),
          mine: yield* Files.readText(`${root}/mine.txt`),
          nowhere: yield* Files.exists(`${root}/nowhere.txt`),
          mode: mode.mode % 0o1000,
        }).toEqual({
          copied: [true, false, false],
          to: Option.some('new'),
          mine: Option.some('mine'),
          nowhere: false,
          mode: 0o600,
        })
      }),
    }))

  test('copies a file with the modified time of its source', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        const from = `${root}/from.txt`
        yield* Files.writeText({path: from, text: 'old'})
        yield* Subprocess.run({cmd: ['touch', '-t', '202301010000.00', from]})
        yield* Files.copy({from, to: `${root}/to.txt`})
        const [source, copy] = yield* Effect.forEach(
          [from, `${root}/to.txt`],
          path =>
            Effect.promise(async () => Bun.file(path).stat()).pipe(
              Effect.map(({mtime}) => mtime.getTime())
            ),
          {concurrency: 'unbounded'}
        )
        expect(copy).toBe(source)
      }),
    }))

  test('parses JSON with comments and trailing commas, and fails on text that is neither', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const parsed = yield* Files.parseJsonc('{\n  // pins\n  "a": [1,],\n}')
        const failed = yield* Files.parseJsonc('{"a": ').pipe(Effect.result)
        expect(parsed).toEqual({a: [1]})
        expect(failed).toMatchObject({
          _tag: 'Failure',
          failure: {_tag: 'Files.JsoncUnparsable'},
        })
      }),
    }))

  test('a temp folder it cannot remove does not fail the work done in it', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const parent = yield* Files.tempFolder
        const system = Bun.env.TMPDIR
        Bun.env.TMPDIR = parent
        const work = Effect.gen(function* () {
          const folder = yield* Files.tempFolder
          yield* Subprocess.run({cmd: ['chmod', '555', parent]})
          return folder
        })
        const exit = yield* work.pipe(Effect.scoped, Effect.exit)
        Bun.env.TMPDIR = system
        yield* Subprocess.run({cmd: ['chmod', '755', parent]})
        const folder = Exit.isSuccess(exit) ? exit.value : 'the work failed'
        expect(folder).toStartWith(`${parent}/operator-`)
      }),
    }))
})
