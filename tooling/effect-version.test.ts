import {expect, test} from 'bun:test'
import {Schema} from 'effect'
import {readdir} from 'node:fs/promises'
import {join} from 'node:path'

const REPO = join(import.meta.dir, '..')
const NODE_MODULES = join(REPO, 'node_modules')

const Pins = Schema.optional(Schema.Record(Schema.String, Schema.String))

const Manifest = Schema.Struct({
  dependencies: Pins,
  peerDependencies: Pins,
})

function isEffectPackage(name: string) {
  return name === 'effect' || name.startsWith('@effect/platform-')
}

async function effectPins(manifestPath: string) {
  const manifest = Schema.decodeUnknownSync(Manifest)(
    await Bun.file(manifestPath).json()
  )
  return Object.entries({
    ...manifest.peerDependencies,
    ...manifest.dependencies,
  })
    .filter(([name]) => isEffectPackage(name))
    .map(([name, version]) => ({name, version}))
}

async function effectPin() {
  const pins = await effectPins(join(REPO, 'package.json'))
  return pins.find(pin => pin.name === 'effect')?.version
}

test('operator pins effect and its platform package to one exact version', async () => {
  const ours = await effectPin()
  const pins = await effectPins(join(REPO, 'package.json'))

  expect(ours).toMatch(/^\d+\.\d+\.\d+$/)
  expect(pins.filter(pin => pin.version !== ours)).toEqual([])
})

test('every effect package an OpenCode package pins is the exact effect operator pins, so a consumer installs one copy', async () => {
  const ours = await effectPin()
  const opencode = join(NODE_MODULES, '@opencode')
  const pins = await Promise.all(
    (await readdir(opencode)).map(async name => ({
      opencode: `@opencode/${name}`,
      pins: await effectPins(join(opencode, name, 'package.json')),
    }))
  )
  const pinned = pins.flatMap(entry =>
    entry.pins.map(pin => ({opencode: entry.opencode, ...pin}))
  )

  expect(pinned.length).toBeGreaterThan(0)
  expect(pinned.filter(pin => pin.version !== ours)).toEqual([])
})

test('one copy of effect is installed', async () => {
  const nested = await Array.fromAsync(
    new Bun.Glob('**/node_modules/effect/package.json').scan({
      cwd: NODE_MODULES,
      dot: true,
    })
  )

  expect(nested).toEqual([])
})
