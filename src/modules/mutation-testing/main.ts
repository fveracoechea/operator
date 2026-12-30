import type {InvalidSettings} from '../project/main.ts'
import type {FileNotMutable, NoMergeBase} from './errors.ts'
import type {TestProject} from './make-test.ts'
import type {RunInput} from './make.ts'
import type {Mutated, MutationTimings} from './schemas.ts'
import type {ReadTimingsInput, WriteTimingsInput} from './timings.ts'
import type {Effect} from 'effect'

import {Context, Layer} from 'effect'

import {Git} from '../git/main.ts'
import {Project} from '../project/main.ts'
import {makeTest} from './make-test.ts'
import {make} from './make.ts'
import {Report} from './report.ts'

export interface MutationTestingShape {
  readonly run: (
    input: RunInput
  ) => Effect.Effect<Mutated, InvalidSettings | FileNotMutable | NoMergeBase>
  readonly readTimings: (
    input: ReadTimingsInput
  ) => Effect.Effect<MutationTimings>
  readonly writeTimings: (input: WriteTimingsInput) => Effect.Effect<void>
}

/**
 * Mutates a Consumer Project's units with Stryker, each against the tests
 * beside it, and reports the mutants they let through in the three line
 * formats `operator mutate` prints and the Mutation Testing Row lists.
 *
 * @see docs/adr/0012-mutation-testing-runs-the-project-test-script-on-beside-tests.md
 */
export class MutationTesting extends Context.Service<
  MutationTesting,
  MutationTestingShape
>()('operator/modules/mutation-testing/MutationTesting') {
  static readonly layer = Layer.effect(this, make).pipe(
    Layer.provide([Git.layer, Project.layer])
  )
  static readonly layerTest = (project: TestProject) =>
    Layer.effect(this, makeTest(project))
  static readonly survivorHelp = Report.survivorHelp
  static readonly survivorLine = Report.survivorLine
  static readonly untestedLine = Report.untestedLine
  static readonly notTestedLine = Report.notTestedLine
  static readonly report = Report.report
  static readonly passes = Report.passes
  static readonly conclude = Report.conclude
}

export {
  FileNotMutable,
  NoMergeBase,
  SurvivorsFound,
  UnitsNotRun,
} from './errors.ts'
export type {
  TestProject,
  TestSurvivor,
  TestUnit,
  TestUnits,
} from './make-test.ts'
export type {RunInput} from './make.ts'
export type {ReadTimingsInput, WriteTimingsInput} from './timings.ts'
export {
  DEFAULT_SELECTION,
  MutateSettings,
  Mutated,
  MutationTimings,
  NotTested,
  Selection,
  Shard,
  ShardFromString,
  Survivor,
} from './schemas.ts'
export type {Since} from './targets.ts'
