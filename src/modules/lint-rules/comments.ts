import type {Context, ESTree, Rule} from '@oxlint/plugins'

import {ToolDirectives} from '../../lib/tool-directives.ts'

type Comment = ESTree.Comment

/** The end of each message: the no-comments section that explains the fix. */
function pointer(section: string) {
  return `See the \`no-comments\` skill, section \`${section}\`.`
}

/** A `/** ... *\/` block, where a `/***` run is a divider and not JSDoc. */
function isJSDoc(comment: Comment) {
  return (
    comment.type === 'Block' &&
    comment.value.startsWith('*') &&
    !comment.value.startsWith('**')
  )
}

function isTripleSlash(comment: Comment) {
  return comment.type === 'Line' && /^\/\s*</u.test(comment.value)
}

function isLegal(comment: Comment) {
  return comment.type !== 'Shebang' && comment.value.startsWith('!')
}

/** A comment that a tool reads, so it is machinery, not prose. */
function isToolDirective(comment: Comment) {
  return (
    comment.type === 'Shebang' ||
    isTripleSlash(comment) ||
    isLegal(comment) ||
    ToolDirectives.leads(comment.value)
  )
}

type Directive = ReturnType<
  Context['sourceCode']['getDisableDirectives']
>['directives'][number]

/**
 * A disable with no reason, unless it names an operator rule, which
 * `operator/disable-reason` reports instead.
 */
function lacksReason(directive: Directive) {
  return (
    directive.type !== 'enable' &&
    directive.justification === '' &&
    !directive.value.includes('operator/')
  )
}

const DECLARATIONS = new Set([
  'FunctionDeclaration',
  'TSDeclareFunction',
  'ClassDeclaration',
  'TSTypeAliasDeclaration',
  'TSInterfaceDeclaration',
])

function declarationOf(statement: ESTree.Node): ESTree.Node | null {
  if (
    statement.type === 'ExportNamedDeclaration' ||
    statement.type === 'ExportDefaultDeclaration'
  )
    return statement.declaration ?? null
  return statement
}

function isDocumentable(statement: ESTree.Node) {
  const declaration = declarationOf(statement)
  if (declaration === null) return false
  if (declaration.type === 'VariableDeclaration')
    return declaration.kind === 'const'
  return DECLARATIONS.has(declaration.type)
}

/**
 * The start of each JSDoc block directly above a top-level function, constant,
 * class, type or interface, skipping a directive between the two.
 */
function documentingBlocks(context: Context, directives: Set<number>) {
  const starts = new Set<number>()
  for (const statement of context.sourceCode.ast.body) {
    if (!isDocumentable(statement)) continue
    const before = context.sourceCode.getCommentsBefore(statement)
    const doc = before
      .toReversed()
      .find(c => !directives.has(c.start) && !isToolDirective(c))
    if (doc !== undefined && isJSDoc(doc)) starts.add(doc.start)
  }
  return starts
}

const TASK_MARKER = /^(?:TODO|FIXME|HACK|XXX|NOTE)\b/u

/**
 * A title over a block: a run of `-`, `=`, `*`, `#`, `_` or `~`, or all caps
 * outside a JSDoc block that is not a task marker such as `TODO`.
 */
function isDivider(comment: Comment) {
  const text = comment.value.replace(/^\*+/u, '').trim()
  return (
    /^[-=*#_~]{3,}|[-=*#_~]{3,}$/u.test(text) ||
    (!isJSDoc(comment) &&
      !TASK_MARKER.test(text) &&
      /^[^a-z]*[A-Z][^a-z]*$/u.test(text))
  )
}

/**
 * A comment is prose only as a JSDoc block on a top-level declaration, so the
 * code documents itself, and every comment that a tool reads stays allowed.
 */
export const jsdocOnly: Rule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Allow a comment only as a JSDoc block directly above a top-level function, constant, class, type or interface.',
    },
    messages: {
      misplaced: `Delete this comment, or move what it says into the JSDoc block of a top-level declaration. Only a JSDoc block directly above a top-level function, constant, class, type or interface may hold prose. ${pointer('Where a comment goes')}`,
      inBody: `Delete this comment from the function body. Move a trap into the JSDoc sentence of the function, or name the value as a constant. ${pointer('Traps in a function body')}`,
      divider: `Delete this divider. Extract the block it labels into a named function or component. ${pointer('Dividers')}`,
      noReason: `Write why the rule does not apply here, after \`--\`. ${pointer('Directives')}`,
    },
    schema: [],
  },
  create(context) {
    const bodies: {start: number; end: number}[] = []
    function addBody(fn: ESTree.Function | ESTree.ArrowFunctionExpression) {
      if (fn.body !== null) bodies.push(fn.body)
    }
    function inBody(comment: Comment) {
      return bodies.some(b => comment.start > b.start && comment.end < b.end)
    }
    return {
      FunctionDeclaration: addBody,
      FunctionExpression: addBody,
      ArrowFunctionExpression: addBody,
      'Program:exit'() {
        const directives = new Map(
          context.sourceCode
            .getDisableDirectives()
            .directives.map(directive => [directive.node.start, directive])
        )
        const documenting = documentingBlocks(
          context,
          new Set(directives.keys())
        )
        for (const comment of context.sourceCode.getAllComments()) {
          const directive = directives.get(comment.start)
          if (directive !== undefined) {
            if (lacksReason(directive))
              context.report({loc: comment.loc, messageId: 'noReason'})
            continue
          }
          if (isToolDirective(comment)) continue
          if (isDivider(comment)) {
            context.report({loc: comment.loc, messageId: 'divider'})
            continue
          }
          if (documenting.has(comment.start)) continue
          const messageId = inBody(comment) ? 'inBody' : 'misplaced'
          context.report({loc: comment.loc, messageId})
        }
      },
    }
  },
}

const TAG = /(?:^|\s)@(\w+)(?![\w/.-])/gu
const TYPE_TAGS = new Set(['param', 'returns', 'return'])
const ALLOWED_TAGS = new Set([
  'see',
  'deprecated',
  'public',
  'internal',
  'beta',
  'alias',
  'license',
  'preserve',
  'vitest',
  'jsx',
  'jsxFrag',
  'jsxImportSource',
  'jsxRuntime',
])
const ABBREVIATION = /\b(?:e\.g|i\.e|etc|vs)\./gu

const sentences = new Intl.Segmenter('en', {granularity: 'sentence'})

/** The lines of a JSDoc block with the leading `*` of each removed. */
function linesOf(comment: Comment) {
  return comment.value
    .replace(/^\*/u, '')
    .split('\n')
    .map(line => line.replace(/^\s*\*? ?/u, '').trimEnd())
}

/**
 * The sentences in a description, where a line break inside a wrapped sentence
 * is a space.
 */
function countSentences(text: string) {
  const prose = text.replaceAll(ABBREVIATION, 'x').replaceAll('\n', ' ')
  return [...sentences.segment(prose)].filter(s => s.segment.trim() !== '')
    .length
}

/**
 * A JSDoc description is one sentence, and its tags are `@see`, `@deprecated`,
 * knip's and the directive tags, never one that repeats a TypeScript type.
 */
export const oneSentenceJsdoc: Rule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Allow one sentence in a JSDoc description, and no `@param` or `@returns` tag.',
    },
    messages: {
      long: `Cut this JSDoc description to one sentence, with no blank line. Say the one thing the code cannot show. ${pointer('One sentence')}`,
      tag: `Delete the \`@{{tag}}\` tag. The TypeScript types already say it. ${pointer('One sentence')}`,
      otherTag: `Delete the \`@{{tag}}\` tag, and keep the one thing it says in the description sentence. ${pointer('One sentence')}`,
    },
    schema: [],
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (!isJSDoc(comment)) continue
          const text = linesOf(comment).join('\n')
          const tags = [...text.matchAll(TAG)]
          const description = text.slice(0, tags[0]?.index).trim()
          if (description.includes('\n\n') || countSentences(description) > 1)
            context.report({loc: comment.loc, messageId: 'long'})
          for (const [, tag = ''] of tags)
            if (!ALLOWED_TAGS.has(tag))
              context.report({
                loc: comment.loc,
                messageId: TYPE_TAGS.has(tag) ? 'tag' : 'otherTag',
                data: {tag},
              })
        }
      },
    }
  },
}
