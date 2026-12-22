import type {Context, ESTree, Rule} from '@oxlint/plugins'

import {Option, Schema} from 'effect'
import {existsSync, readFileSync} from 'node:fs'
import {basename, join, resolve} from 'node:path'

import {calleeName} from './ast.ts'
import {serviceCallOf} from './context-service.ts'
import {fileOf, layoutOf, modulePathOf, stem} from './module-layout.ts'

const POINTER = 'See the `deep-modules` skill, topic `effect.md`.'

const ENTRY_FILES = ['main.ts', 'main.tsx', 'main.server.ts', 'main.server.tsx']

const EXPORTED_NAME = /^export\s+(class|const)\s+([A-Z][\w$]*)/gmu

const CONSTANT_NAME = /^[A-Z\d_$]+$/u

const EXPORT_LIST = /^export\s*\{([^}]*)\}(?!\s*from)/gmu

const CLASS_NAME = /^[A-Z][\w$]*$/u

const PackageName = Schema.fromJsonString(
  Schema.Struct({name: Schema.optional(Schema.String)})
)

/**
 * The project's package name without its scope, which starts every service
 * key, or the project folder's name when `package.json` gives none.
 */
function packageOf(context: Context) {
  const path = join(context.cwd, 'package.json')
  const name = existsSync(path)
    ? Option.getOrUndefined(
        Schema.decodeOption(PackageName)(readFileSync(path, 'utf8'))
      )?.name
    : undefined
  return (name ?? basename(context.cwd)).replace(/^@[^/]+\//u, '')
}

/** The PascalCase form of a kebab-case folder name: `agent-host` is `AgentHost`. */
function pascalCase(folder: string) {
  return folder
    .split('-')
    .map(word => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join('')
}

/** The local names an entry exports in a list, as in `export {GitHub}`. */
function listedNames(text: string) {
  return Array.from(text.matchAll(EXPORT_LIST))
    .flatMap(([, list = '']) => list.split(','))
    .map(
      item =>
        item
          .trim()
          .split(/\s+as\s+/u)
          .at(0) ?? ''
    )
    .filter(name => CLASS_NAME.test(name) && !CONSTANT_NAME.test(name))
}

/**
 * The class names a module folder's entry files export, without a constant
 * such as `MOVIE_TIMEOUT`, or the folder's own name in PascalCase while it
 * has no entry.
 */
function classNamesOf(dir: string) {
  const names = ENTRY_FILES.map(file => join(dir, file))
    .filter(path => existsSync(path))
    .flatMap(path =>
      Array.from(readFileSync(path, 'utf8').matchAll(EXPORTED_NAME))
    )
    .filter(
      ([, kind, name]) => kind === 'class' || !CONSTANT_NAME.test(name ?? '')
    )
    .map(([, , name]) => name)
  const listed = ENTRY_FILES.map(file => join(dir, file))
    .filter(path => existsSync(path))
    .flatMap(path => listedNames(readFileSync(path, 'utf8')))
  const exported = [...names, ...listed]
  return exported.length > 0 ? exported : [pascalCase(basename(dir))]
}

/**
 * The tag a `Schema.TaggedError<X>()(tag)` or `Data.TaggedError(tag)` call
 * gives.
 */
function errorTagOf(node: ESTree.CallExpression) {
  const {callee} = node
  const named =
    callee.type === 'CallExpression'
      ? calleeName(callee) === 'TaggedError'
      : calleeName(node) === 'TaggedError'
  const [tag] = node.arguments
  return named && tag?.type === 'Literal' && typeof tag.value === 'string'
    ? tag
    : undefined
}

export const moduleQualifiedNames: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "Start a module's error tags with its class name, and give its service the key `<package>/modules/<module>/<Class>`.",
    },
    messages: {
      tag: `Start the error tag \`{{tag}}\` with the module's class name, as in \`{{expected}}\`, so a \`catchTags\` in a caller says where each error came from. ${POINTER}`,
      key: `Give this service the key \`{{expected}}\`, the package name, the module's folder and the class name, in place of \`{{key}}\`. ${POINTER}`,
    },
    schema: [],
  },
  create(context) {
    const place = modulePathOf(layoutOf(context), fileOf(context))
    if (place === undefined || place.segments.length < 2) return {}
    const {root, segments} = place
    const folders = segments.slice(0, -1)
    const file = stem(segments.at(-1) ?? '')

    if (file === 'errors') {
      const scopes = folders.map((_, index) =>
        classNamesOf(resolve(root, ...folders.slice(0, index + 1)))
      )
      const names = scopes.flat()
      const own = scopes.at(-1)?.[0] ?? ''
      return {
        CallExpression(node) {
          const literal = errorTagOf(node)
          if (literal === undefined) return
          const tag = literal.value
          const [prefix, ...rest] = tag.split('.')
          if (rest.length > 0 && names.includes(prefix ?? '')) return
          const expected = `${own}.${rest.length > 0 ? rest.join('.') : tag}`
          context.report({
            node: literal,
            messageId: 'tag',
            data: {tag, expected},
          })
        },
      }
    }

    if (file !== 'main' && file !== 'main.server') return {}
    const prefix = `${packageOf(context)}/${basename(root)}/${folders.join('/')}`
    return {
      ClassDeclaration(node) {
        const [key] = serviceCallOf(node)?.arguments ?? []
        if (
          node.id === null ||
          key?.type !== 'Literal' ||
          typeof key.value !== 'string'
        )
          return
        const expected = `${prefix}/${node.id.name}`
        if (key.value !== expected)
          context.report({
            node: key,
            messageId: 'key',
            data: {key: key.value, expected},
          })
      },
    }
  },
}
