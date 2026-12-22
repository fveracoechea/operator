import type {Context, ESTree, Rule} from '@oxlint/plugins'

import {Effect, Schema} from 'effect'

import {staticName} from './ast.ts'
import {isListed, optionsOf} from './rule-context.ts'

/**
 * The `import.meta.env` literals the bundler folds, which read through a schema
 * would keep the dev-only branch in the shipped bundle.
 */
const COMPILE_TIME_FLAGS = new Set(['DEV', 'SSR'])

const Options = Schema.Struct({
  allowFiles: Schema.Array(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(['**/env.ts', '**/env.*.ts']))
  ),
})

function isImportMeta(node: ESTree.Node) {
  return (
    node.type === 'MetaProperty' &&
    node.meta.name === 'import' &&
    node.property.name === 'meta'
  )
}

/** The env object a member expression reads, such as `process.env`. */
function envObjectOf(node: ESTree.MemberExpression) {
  if (staticName(node.property, node.computed) !== 'env') return undefined
  const {object} = node
  if (object.type === 'Identifier' && ['process', 'Bun'].includes(object.name))
    return `${object.name}.env`
  if (isImportMeta(object)) return 'import.meta.env'
  return undefined
}

function readsCompileTimeFlag(node: ESTree.MemberExpression) {
  const {parent} = node
  if (parent.type !== 'MemberExpression' || parent.object !== node) return false
  const flag = staticName(parent.property, parent.computed)
  return flag !== undefined && COMPILE_TIME_FLAGS.has(flag)
}

export const envThroughSchema: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "Read configuration through the app's validated env schema, not the raw env object.",
    },
    messages: {
      direct:
        "Read `{{object}}` through the app's validated env schema, so a bad value fails at startup and not at the call. `import.meta.env.DEV` and `.SSR` stay direct. A file that must read it, such as the process entry or a build script, goes in this rule's `allowFiles`. See the `deep-modules` skill, topic `server-state.md`.",
    },
    schema: [
      {
        type: 'object',
        properties: {allowFiles: {type: 'array', items: {type: 'string'}}},
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const {allowFiles} = optionsOf(context, Options)
    if (isListed(context, allowFiles)) return {}
    return {
      MemberExpression(node) {
        const object = envObjectOf(node)
        if (object === undefined) return
        if (object === 'import.meta.env' && readsCompileTimeFlag(node)) return
        context.report({node, messageId: 'direct', data: {object}})
      },
    }
  },
}

const CiOptions = Schema.Struct({
  allowFiles: Schema.Array(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
})

/**
 * The variable a `Config` call such as `Config.String('GITHUB_SHA')` reads, or
 * `''`.
 */
function configName(context: Context, node: ESTree.CallExpression) {
  const [first] = node.arguments
  const callee = context.sourceCode.getText(node.callee)
  if (!callee.startsWith('Config.') || first === undefined) return ''
  return staticName(first, true) ?? ''
}

export const noCiEnv: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Read GitHub Actions variables only in the CLI target, so a Workflow runs the same locally and in CI.',
    },
    messages: {
      ci: 'A Workflow and a module read no CI variable, so a run takes the same input locally and in CI. Read `{{variable}}` in the CLI target and pass the value in as a flag or input. See ADR-0015.',
    },
    schema: [
      {
        type: 'object',
        properties: {allowFiles: {type: 'array', items: {type: 'string'}}},
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const {allowFiles} = optionsOf(context, CiOptions)
    if (isListed(context, allowFiles)) return {}
    return {
      MemberExpression(node) {
        const {parent} = node
        if (
          envObjectOf(node) === undefined ||
          parent.type !== 'MemberExpression'
        )
          return
        const variable = staticName(parent.property, parent.computed) ?? ''
        if (variable.startsWith('GITHUB_'))
          context.report({node: parent, messageId: 'ci', data: {variable}})
      },
      CallExpression(node) {
        const variable = configName(context, node)
        if (variable.startsWith('GITHUB_'))
          context.report({node, messageId: 'ci', data: {variable}})
      },
      VariableDeclarator(node) {
        const {id, init} = node
        if (id.type !== 'ObjectPattern' || init?.type !== 'MemberExpression')
          return
        if (envObjectOf(init) === undefined) return
        for (const property of id.properties) {
          if (property.type !== 'Property') continue
          const variable = staticName(property.key, property.computed) ?? ''
          if (variable.startsWith('GITHUB_'))
            context.report({node: property, messageId: 'ci', data: {variable}})
        }
      },
    }
  },
}
