import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'
import {TestManifest} from './schemas.ts'

export interface TestScripts {
  readonly test: string
  readonly testFile: Option.Option<string>
}

const TEST_FILE = /^(?<stem>.+)\.test\.[cm]?[jt]sx?$/u

const CODE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']

function unitsOf(test: string) {
  const slash = test.lastIndexOf('/')
  const folder = slash === -1 ? '' : test.slice(0, slash + 1)
  const stem = TEST_FILE.exec(test.slice(slash + 1))?.groups?.stem
  if (stem === undefined) return []
  const dot = stem.lastIndexOf('.')
  const stems = dot > 0 ? [stem, stem.slice(0, dot)] : [stem]
  return stems.flatMap(unit =>
    CODE_EXTENSIONS.map(extension => `${folder}${unit}${extension}`)
  )
}

/**
 * What a project says about its tests: the scripts that run them and what each
 * covers.
 */
export const Tests = {
  testScripts: Effect.fn('Project.testScripts')(function* (root: string) {
    const manifest = yield* Files.readJson({
      path: `${root}/package.json`,
      schema: TestManifest,
    }).pipe(Effect.orElseSucceed(() => Option.none()))
    return Option.map(manifest, ({scripts}): TestScripts => ({
      test: scripts.test,
      testFile: scripts['test:file'],
    }))
  }),
  unitsOfTest: (test: string) => Effect.sync(() => unitsOf(test)),
}
