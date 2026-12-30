import type {StrykerMutant} from './schemas.ts'

import {beforeAll, describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {PackageRoot} from '../../lib/package-root.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {Stryker} from './stryker.ts'

/** Each Stryker run takes a few seconds, and longer on a busy machine. */
const STRYKER = {timeout: 120_000}

const STOCK = `import {Context, Data, Effect} from 'effect'

export interface StockShape {
  readonly count: number
}

export class Stock extends Context.Service<Stock, StockShape>()('fixture/Stock') {}

export const Shelf = Context.Service<StockShape>('fixture/Shelf')

export const Region = Context.Reference<string>('fixture/Region', {
  defaultValue: () => 'eu',
})

export const restock = Effect.fn('Stock.restock')(function* (count: number) {
  return count + 1
})

export class SoldOut extends Data.TaggedError('SoldOut')<{}> {}

export function fn(name: string) {
  return name
}

export const label = fn('x')
`

const STOCK_TEST = `import {expect, test} from 'bun:test'
import {Effect} from 'effect'

import {restock} from './stock'

test('restock adds one', () => {
  expect(Effect.runSync(restock(1))).toBe(2)
})
`

/** The line of the first line of `STOCK` that holds `text`, from 1. */
function lineOf(text: string) {
  return STOCK.split('\n').findIndex(line => line.includes(text)) + 1
}

/** The string mutants of a Stryker run on a project that imports `effect`. */
const stringMutants = Effect.fn('EffectNamesTest.stringMutants')(function* () {
  const root = yield* Files.tempFolder
  const files = {
    'package.json': '{"type": "module"}',
    'stryker.config.json': '{"timeoutMS": 60000}',
    'src/stock.ts': STOCK,
    'src/stock.test.ts': STOCK_TEST,
  }
  yield* Effect.forEach(
    Object.entries(files),
    ([path, text]) => Files.writeText({path: `${root}/${path}`, text}),
    {discard: true, concurrency: 'unbounded'}
  )
  yield* Subprocess.run({
    cmd: [
      'sh',
      '-ec',
      `mkdir node_modules; ln -s "$EFFECT" node_modules/effect`,
    ],
    cwd: root,
    env: {EFFECT: `${PackageRoot.path}/node_modules/effect`},
  })
  const result = yield* Stryker.run({
    root,
    selection: 'broad',
    mutate: ['src/stock.ts'],
    command: 'bun test',
    workers: 2,
  })
  if (result._tag !== 'Ran') return yield* Effect.die(new Error(result._tag))
  return result.mutants.filter(mutant => mutant.mutator === 'StringLiteral')
})

describe('the effect-names ignorer', () => {
  let strings: readonly StrykerMutant[] = []

  beforeAll(async () => {
    strings = await EffectTest.runLive({effect: stringMutants()})
  }, STRYKER.timeout)

  function statusAt(text: string) {
    return strings
      .filter(mutant => mutant.start.line === lineOf(text))
      .map(mutant => mutant.status)
  }

  test.each([
    "Context.Service<Stock, StockShape>()('fixture/Stock')",
    "Context.Service<StockShape>('fixture/Shelf')",
    "Context.Reference<string>('fixture/Region'",
    "Effect.fn('Stock.restock')",
  ])('the name in %s is ignored', text => {
    expect(statusAt(text)).toEqual(['Ignored'])
  })

  test('an error tag still survives when no test reads it', () => {
    expect(statusAt("Data.TaggedError('SoldOut')")).toEqual(['Survived'])
  })

  test('a call that is not Effect still gets mutated', () => {
    expect(statusAt("fn('x')")).toEqual(['Survived'])
  })
})
