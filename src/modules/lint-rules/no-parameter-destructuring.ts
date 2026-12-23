import type {FunctionNode} from './named-functions.ts'
import type {Context, ESTree, Fixer, Rule} from '@oxlint/plugins'

import {namedFunction} from './named-functions.ts'

const PASCAL_CASE = /^[A-Z]/u

const INDENT = '  '

type Pattern = ESTree.ObjectPattern | ESTree.ArrayPattern

/** The destructuring pattern a parameter holds, with or without a default. */
function patternOf(param: ESTree.ParamPattern): Pattern | undefined {
  const binding = param.type === 'AssignmentPattern' ? param.left : param
  return binding.type === 'ObjectPattern' || binding.type === 'ArrayPattern'
    ? binding
    : undefined
}

/** Whether a name is declared in a function or read through it from outside. */
function isBound(context: Context, fn: FunctionNode, name: string) {
  const scope = context.sourceCode.getScope(fn)
  return (
    scope.set.has(name) ||
    scope.through.some(reference => reference.identifier.name === name)
  )
}

/**
 * Whether the signature reads a name the pattern binds, in another
 * parameter's default or in the return type, where a `const` in the body is
 * out of scope.
 */
function readsOutsideBody(
  context: Context,
  fn: FunctionNode,
  pattern: Pattern
) {
  const end = fn.body?.start ?? fn.end
  const names = new Set(
    context.sourceCode
      .getDeclaredVariables(fn)
      .filter(variable =>
        variable.identifiers.some(
          identifier =>
            identifier.start >= pattern.start && identifier.end <= pattern.end
        )
      )
      .map(variable => variable.name)
  )
  return context.sourceCode
    .getTokens(fn)
    .some(
      token =>
        token.start >= pattern.end && token.end <= end && names.has(token.value)
    )
}

function lineOf(context: Context, index: number) {
  return context.sourceCode.getLocFromIndex(index).line
}

/** The leading whitespace of the line a node starts on. */
function indentOf(context: Context, node: ESTree.Node) {
  const line = lineOf(context, node.start)
  return /^\s*/u.exec(context.sourceCode.lines[line - 1] ?? '')?.[0] ?? ''
}

/**
 * The edit that puts `const <pattern> = <name>` first in the body, giving an
 * arrow with an expression body a block that returns the expression.
 */
function bodyFix(
  context: Context,
  fn: FunctionNode,
  declaration: string,
  fixer: Fixer
) {
  const {body} = fn
  if (body === null) return []
  if (body.type === 'BlockStatement') {
    const prologue = body.body.filter(
      statement =>
        statement.type === 'ExpressionStatement' &&
        typeof statement.directive === 'string'
    )
    const anchor = prologue.at(-1)?.end ?? body.start + 1
    const next = body.body[prologue.length]
    if (
      next !== undefined &&
      lineOf(context, next.start) === lineOf(context, anchor)
    )
      return [fixer.insertTextAfterRange([anchor, anchor], ` ${declaration};`)]
    const [first] = body.body
    const indent =
      first === undefined
        ? `${indentOf(context, fn)}${INDENT}`
        : indentOf(context, next ?? first)
    return [
      fixer.insertTextAfterRange([anchor, anchor], `\n${indent}${declaration}`),
    ]
  }
  const arrow = context.sourceCode.getTokenBefore(body, {
    filter: token => token.value === '=>',
  })
  if (arrow === null) return []
  const outer = indentOf(context, fn)
  const expression = context.sourceCode.text.slice(arrow.end, fn.end).trim()
  return [
    fixer.replaceTextRange(
      [arrow.end, fn.end],
      ` {\n${outer}${INDENT}${declaration}\n${outer}${INDENT}return ${expression}\n${outer}}`
    ),
  ]
}

export const noParameterDestructuring: Rule = {
  meta: {
    type: 'suggestion',
    fixable: 'code',
    docs: {
      description:
        'Name the parameter of a named function and destructure it in the body.',
    },
    messages: {
      destructured:
        'Name this parameter, such as `{{name}}`, and destructure it in the body: `const {a, b} = {{name}}`. The signature then reads as one argument, and `oxlint --fix` makes the move. See the `deep-modules` skill, topic `interface-design.md`.',
    },
    schema: [],
  },
  create(context) {
    function check(fn: FunctionNode) {
      const functionName = namedFunction(fn)
      if (functionName === undefined) return
      const name = PASCAL_CASE.test(functionName) ? 'props' : 'input'
      const patterns = fn.params.flatMap(param => patternOf(param) ?? [])
      const [only] = patterns
      const fixable =
        patterns.length === 1 &&
        only !== undefined &&
        !isBound(context, fn, name) &&
        !readsOutsideBody(context, fn, only)
      for (const pattern of patterns) {
        const end = pattern.typeAnnotation?.start ?? pattern.end
        const text = context.sourceCode.text.slice(pattern.start, end)
        context.report({
          node: pattern,
          messageId: 'destructured',
          data: {name},
          ...(fixable && {
            fix: (fixer: Fixer) => [
              fixer.replaceTextRange([pattern.start, end], name),
              ...bodyFix(context, fn, `const ${text} = ${name}`, fixer),
            ],
          }),
        })
      }
    }
    return {
      FunctionDeclaration: check,
      FunctionExpression: check,
      ArrowFunctionExpression: check,
    }
  },
}
