import {Context} from 'effect'

import {PackageRoot} from '../../lib/package-root.ts'

/**
 * The folder that holds operator's packaged `skills/`, which is the package
 * root.
 */
export const PackageFolder = Context.Reference<string>(
  'operator/modules/skills/PackageFolder',
  {defaultValue: () => PackageRoot.path}
)
