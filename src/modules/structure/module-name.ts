import type {Finding} from '../check/main.ts'
import type {Owners, ProjectLayout} from '../lint-rules/main.ts'

import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'
import {nameOf, parentOf} from './module-tree.ts'

export interface NameInput {
  readonly root: string
  readonly layout: ProjectLayout
  readonly owners: Owners
}

interface Glossary {
  readonly file: string
  readonly names: ReadonlySet<string>
}

const GLOSSARY = 'GLOSSARY.md'

const TERM = /^\*\*([^*\n]+)\*\*/gmu

function kebab(term: string) {
  return term
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .replaceAll(/^-|-$/gu, '')
}

function plural(word: string) {
  if (/(?:s|x|z|ch|sh)$/u.test(word)) return `${word}es`
  if (/[^aeiou]y$/u.test(word)) return `${word.slice(0, -1)}ies`
  return `${word}s`
}

function singular(word: string) {
  if (/[^aeiou]ies$/u.test(word)) return `${word.slice(0, -3)}y`
  if (/(?:s|x|z|ch|sh)es$/u.test(word)) return word.slice(0, -2)
  if (/[^s]s$/u.test(word)) return word.slice(0, -1)
  return word
}

const IRREGULAR: readonly (readonly [string, string])[] = [
  ['person', 'people'],
  ['child', 'children'],
  ['man', 'men'],
  ['woman', 'women'],
  ['criterion', 'criteria'],
  ['medium', 'media'],
  ['datum', 'data'],
]

/**
 * The other number of a name whose last word no suffix rule reaches, such as
 * `people` for `person` and `analyses` for `analysis`.
 */
function irregular(name: string) {
  const at = name.lastIndexOf('-') + 1
  const last = name.slice(at)
  const pairs = IRREGULAR.flatMap(([one, many]) => {
    if (last === one) return [many]
    return last === many ? [one] : []
  })
  if (last.endsWith('sis')) pairs.push(`${last.slice(0, -2)}es`)
  if (last.endsWith('ses')) pairs.push(`${last.slice(0, -2)}is`)
  return pairs.map(other => `${name.slice(0, at)}${other}`)
}

/** A term in kebab case, with its last word singular and plural. */
function namesOf(term: string) {
  const name = kebab(term)
  return [name, plural(name), singular(name), ...irregular(name)]
}

const isRepositoryRoot = Effect.fnUntraced(function* (folder: string) {
  const git = `${folder}/.git`
  return (yield* Files.isFolder(git)) || (yield* Files.exists(git))
})

/**
 * The `GLOSSARY.md` of a module root's workspace: the nearest one in a folder
 * above it, up to the repository root, which in a monorepo sits above the
 * project root.
 */
const glossaryOf = Effect.fnUntraced(function* (moduleRoot: string) {
  for (
    let folder = parentOf(moduleRoot);
    folder !== '';
    folder = parentOf(folder)
  ) {
    const file = `${folder}/${GLOSSARY}`
    const text = yield* Files.readText(file)
    if (Option.isSome(text))
      return Option.some<Glossary>({
        file,
        names: new Set(
          [...text.value.matchAll(TERM)].flatMap(([, term = '']) =>
            namesOf(term)
          )
        ),
      })
    if (yield* isRepositoryRoot(folder)) break
  }
  return Option.none<Glossary>()
})

/**
 * `module-name` for a top-level module whose folder is neither a term of its
 * workspace's glossary, in kebab case, singular or plural, nor a capability
 * that `settings.operator` lists.
 */
export const nameFindings = Effect.fnUntraced(function* (input: NameInput) {
  const {root, layout, owners} = input
  const groups = yield* Effect.forEach(
    layout.moduleRoots,
    Effect.fnUntraced(function* (moduleRoot) {
      const glossary = yield* glossaryOf(moduleRoot)
      return [...owners]
        .filter(owner => parentOf(owner) === moduleRoot)
        .filter(owner => {
          const name = nameOf(owner)
          return (
            !layout.capabilities.includes(name) &&
            !Option.exists(glossary, found => found.names.has(name))
          )
        })
        .map((owner): Finding => {
          const where = Option.match(glossary, {
            onNone: () =>
              `no \`${GLOSSARY}\` sits above \`${Files.relative({root, path: moduleRoot})}\``,
            onSome: found =>
              `\`${Files.relative({root, path: found.file})}\` has no such term`,
          })
          return {
            file: Files.relative({root, path: owner}),
            rule: 'module-name',
            message: `\`${nameOf(owner)}\` is neither a glossary term nor a listed capability, and ${where}. Name a feature by its glossary term in kebab case, singular or plural, or list a capability under \`capabilities\` in \`settings.operator\`. See the deep-modules skill, \`domain-driven-design.md\`.`,
          }
        })
    }),
    {concurrency: 'unbounded'}
  )
  return groups.flat()
})
