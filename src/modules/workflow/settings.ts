import type {RecordsMode, RunId} from './schemas.ts'
import type {Deferred, Ref} from 'effect'

import {Context, Option} from 'effect'

import {PackageRoot} from '../../lib/package-root.ts'
import {Shard} from './schemas.ts'

/**
 * How a Step uses its record: `resume` replays or runs, `strict` only replays,
 * `fresh` only runs.
 */
export const Records = Context.Reference<RecordsMode>(
  'operator/modules/workflow/Records',
  {defaultValue: () => 'resume'}
)

/**
 * The Steps to run, where none selects every Step and the others replay in
 * `strict` mode.
 */
export const Steps = Context.Reference<Option.Option<readonly string[]>>(
  'operator/modules/workflow/Steps',
  {defaultValue: () => Option.none()}
)

/**
 * Whether the run ends cleanly at the first Step outside the selected Steps
 * with no record, once a selected Step started, so a later job runs the rest.
 */
export const HandOff = Context.Reference<boolean>(
  'operator/modules/workflow/HandOff',
  {defaultValue: () => false}
)

/** Whether a selected Step started in the running run. */
export const SelectionStarted = Context.Reference<
  Option.Option<Ref.Ref<boolean>>
>('operator/modules/workflow/SelectionStarted', {
  defaultValue: () => Option.none(),
})

/** Ends the running run at a hand-off, with the Step a later job runs. */
export const HandOffStep = Context.Reference<
  Option.Option<Deferred.Deferred<string>>
>('operator/modules/workflow/HandOffStep', {
  defaultValue: () => Option.none(),
})

/** The share of a fan-out Step this process runs. */
export const CurrentShard = Context.Reference<Shard>(
  'operator/modules/workflow/Shard',
  {defaultValue: () => new Shard({index: 1, count: 1})}
)

/** The id of a new run, generated when none is set. */
export const ChosenRunId = Context.Reference<Option.Option<RunId>>(
  'operator/modules/workflow/RunId',
  {defaultValue: () => Option.none()}
)

/** The project folder that holds `.operator/`. */
export const Directory = Context.Reference<string>(
  'operator/modules/workflow/Directory',
  {defaultValue: () => process.cwd()}
)

/** The command that runs operator, which `spawn` runs a Workflow with. */
export const Cli = Context.Reference<readonly string[]>(
  'operator/modules/workflow/Cli',
  {defaultValue: () => ['bun', `${PackageRoot.path}/src/cli.ts`]}
)

/** The Workflow that `run` is running, which `step` keys its records by. */
export const CurrentWorkflow = Context.Reference<Option.Option<string>>(
  'operator/modules/workflow/CurrentWorkflow',
  {defaultValue: () => Option.none()}
)

/** The folder of the run that `run` is running, which artifacts go to. */
export const CurrentFolder = Context.Reference<Option.Option<string>>(
  'operator/modules/workflow/CurrentFolder',
  {defaultValue: () => Option.none()}
)

/**
 * The id of the run that `run` is running, which a Step that reads state
 * outside the checkout takes in its input, as ADR 0021 says.
 */
export const CurrentRunId = Context.Reference<Option.Option<RunId>>(
  'operator/modules/workflow/CurrentRunId',
  {defaultValue: () => Option.none()}
)

/** The `.operator/` folder of a project, which ignores itself in git. */
export function operatorFolder(directory: string) {
  return `${directory}/.operator`
}
