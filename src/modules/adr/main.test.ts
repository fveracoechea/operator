import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {Adr} from './main.ts'

const DENIAL =
  'ADRs are written through the `domain-modeling` skill. Invoke it successfully, read the house guide at `docs/adr-guide.md`, then retry this edit.'

/** A project with one ADR, a drafts folder beside it, and a link to it. */
const project = Effect.gen(function* () {
  const root = yield* Files.tempFolder
  yield* Subprocess.run({
    cmd: [
      'bash',
      '-ec',
      'mkdir -p docs/adr docs/adr-drafts && touch docs/adr/0001-existing.md && ln -s "$PWD/docs/adr" decisions',
    ],
    cwd: root,
  })
  return root
})

async function gate(paths: (root: string) => readonly string[]) {
  return EffectTest.run({
    layer: Adr.layer,
    effect: Effect.gen(function* () {
      const root = yield* project
      const adr = yield* Adr
      return yield* adr.gate({root, paths: paths(root)})
    }),
  })
}

describe('Adr.gate', () => {
  test.each([
    'docs/adr',
    'docs/adr/0001-existing.md',
    'docs/adr/0002-new.md',
    'docs/adr/nested/deep.md',
    'DOCS/ADR/0002-new.md',
    'docs/other/../adr/0002-new.md',
    'decisions/0002-new.md',
  ])('denies %s, relative and absolute', async path => {
    expect(await gate(() => [path])).toEqual(Option.some(DENIAL))
    expect(await gate(root => [`${root}/${path}`])).toEqual(Option.some(DENIAL))
  })

  test.each(['docs/adr-drafts/x.md', 'docs/adrx', 'src/adr.ts', 'docs'])(
    'allows %s',
    async path => {
      expect(await gate(() => [path])).toEqual(Option.none())
    }
  )

  test('denies the whole call once when any path is an ADR', async () => {
    expect(await gate(() => ['src/a.ts', 'docs/adr/0002-new.md'])).toEqual(
      Option.some(DENIAL)
    )
  })

  test('allows a call that edits no path', async () => {
    expect(await gate(() => [])).toEqual(Option.none())
  })
})
