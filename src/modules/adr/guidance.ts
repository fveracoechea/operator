import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'
import {PackageRoot} from '../../lib/package-root.ts'
import {GuidanceUnavailable} from './errors.ts'

export const ADR_SKILL = 'domain-modeling'
export const ADR_GUIDE = 'docs/adr-guide.md'

const DOMAIN_MODELING = `skills/vendor/mattpocock/${ADR_SKILL}`

const readTrusted = Effect.fnUntraced(function* (relative: string) {
  const path = `${PackageRoot.path}/${relative}`
  const missing = new GuidanceUnavailable({path})
  const text = yield* Files.readText(path).pipe(
    Effect.catchDefect(() => Effect.fail(missing))
  )
  if (Option.isNone(text) || text.value.trim() === '') return yield* missing
  return text.value
})

export const reviewGuidance = Effect.gen(function* () {
  const guide = yield* readTrusted(ADR_GUIDE)
  const skill = yield* readTrusted(`${DOMAIN_MODELING}/SKILL.md`)
  const format = yield* readTrusted(`${DOMAIN_MODELING}/ADR-FORMAT.md`)
  return [
    'Trusted Operator review guidance. Apply the house guide wherever the upstream Skill or template differs.',
    guide,
    skill,
    format,
  ].join('\n\n')
})
