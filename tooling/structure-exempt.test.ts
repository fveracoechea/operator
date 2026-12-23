import {describe, expect, test} from 'bun:test'
import {Schema} from 'effect'
import {join} from 'node:path'

const REPO = join(import.meta.dir, '..')

const Manifest = Schema.Struct({
  operator: Schema.Struct({
    structure: Schema.Struct({exempt: Schema.Array(Schema.String)}),
  }),
})

describe("operator's own structure exemptions", () => {
  test('name each test at the top of src/, so a new one there is not exempt', async () => {
    const manifest = Schema.decodeUnknownSync(Manifest)(
      await Bun.file(join(REPO, 'package.json')).json()
    )
    const glob = new Bun.Glob('src/*.test.ts')
    const tests = await Array.fromAsync(glob.scan({cwd: REPO}))
    expect(tests.length).toBeGreaterThan(0)
    expect(
      manifest.operator.structure.exempt
        .filter(entry => entry.startsWith('src/'))
        .toSorted()
    ).toEqual(tests.toSorted())
  })
})
