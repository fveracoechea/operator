import {Context} from 'effect'

/**
 * The folder a Hook runs in, which a hand run outside Claude Code reads its
 * project from.
 */
export const Directory = Context.Reference<string>(
  'operator/modules/hook/Directory',
  {defaultValue: () => process.cwd()}
)
