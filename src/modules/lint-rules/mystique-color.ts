import type {Context, ESTree, Rule, Visitor} from '@oxlint/plugins'

import {Effect, Schema} from 'effect'

import {stringsIn} from './ast.ts'
import {optionsOf} from './rule-context.ts'

const POINTER = 'See the `mystique` skill, topic `color-and-variants.md`.'

const COLOR_UTILITIES = [
  'accent',
  'bg',
  'border',
  'caret',
  'decoration',
  'divide',
  'fill',
  'from',
  'outline',
  'placeholder',
  'ring',
  'shadow',
  'stroke',
  'text',
  'to',
  'via',
].join('|')

/**
 * The named palette hues only, since `white`, `black` and the like carry no
 * shade.
 */
const HUES = [
  'amber',
  'blue',
  'cyan',
  'emerald',
  'fuchsia',
  'gray',
  'green',
  'indigo',
  'lime',
  'neutral',
  'orange',
  'pink',
  'purple',
  'red',
  'rose',
  'sky',
  'slate',
  'stone',
  'teal',
  'violet',
  'yellow',
  'zinc',
].join('|')

const SHADES = '950|900|800|700|600|500|400|300|200|100|50'

/**
 * A class at the start, after whitespace, or after a variant or importance
 * prefix, gated by the hue list so `grid-cols-12` and `duration-300` are
 * untouched.
 */
const NUMBERED_PALETTE = new RegExp(
  String.raw`(?:^|[\s:!])(?:${COLOR_UTILITIES})-(?:${HUES})-(?:${SHADES})\b`,
  'u'
)

const ALPHA = new RegExp(
  String.raw`(?<=^|[\s:!])(?<utility>${COLOR_UTILITIES})-(?<token>[a-z][\w-]*)\/(?<step>\d+)(?=\s|$)`,
  'gu'
)

/** `text-sm/6` is a font size with a line height, not a color with alpha. */
const TEXT_SIZE = /^(?:xs|sm|base|lg|\d?xl)$/u

const BADGE_COLOR = new RegExp(
  String.raw`(?<=^|[\s:!])(?:bg|text|border|ring|fill|stroke|outline)-(?:(?:${HUES})(?:-\d+)?|white|black|badge-[a-z]+-[a-z]+|tag-[a-z]+(?:-[a-z]+)*|brand(?:-(?:foreground|fill|soft))?|(?:destructive|warning|success|info|primary|secondary|muted|accent|card|popover|background|foreground)(?:-foreground)?)(?:\/\d+)?(?=\s|$)`,
  'u'
)

/**
 * Runs `check` on every string and on the text of every template, where a
 * string inside a template's `${}` is a literal of its own and checked once.
 */
function onClassText(
  check: (node: ESTree.Node, text: string) => void
): Visitor {
  return {
    Literal(node) {
      if (typeof node.value === 'string') check(node, node.value)
    },
    TemplateLiteral(node) {
      check(
        node,
        node.quasis.map(quasi => quasi.value.cooked ?? quasi.value.raw).join('')
      )
    },
  }
}

export const noNumberedPalette: Rule = {
  meta: {
    type: 'problem',
    docs: {description: 'Reach a color through a Mystique token.'},
    messages: {
      numbered: `Reach for a semantic token in place of a numbered palette class: \`success\`, \`warning\`, \`info\`, \`destructive\`, or a neutral such as \`muted-foreground\`. A color the design system lacks is declared as a CSS variable, and a one-off needs an inline disable that gives its reason. ${POINTER}`,
    },
    schema: [],
  },
  create(context) {
    return onClassText((node, text) => {
      if (NUMBERED_PALETTE.test(text))
        context.report({node, messageId: 'numbered'})
    })
  },
}

const AlphaOptions = Schema.Struct({
  steps: Schema.Array(Schema.Int.check(Schema.isGreaterThan(0))).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([10, 20]))
  ),
})

function reportAlpha(
  context: Context,
  steps: readonly number[],
  node: ESTree.Node,
  text: string
) {
  for (const match of text.matchAll(ALPHA)) {
    const {utility = '', token = '', step = ''} = match.groups ?? {}
    if (utility === 'text' && TEXT_SIZE.test(token)) continue
    if (steps.includes(Number(step))) continue
    context.report({
      node,
      messageId: 'step',
      data: {name: match[0], steps: steps.map(item => `/${item}`).join(', ')},
    })
  }
}

export const alphaSteps: Rule = {
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Give a token color only the alpha steps the app allows.',
    },
    messages: {
      step: `\`{{name}}\` uses an alpha step the app does not allow. Use one of {{steps}}: the first is the tone fill, the next is emphasis, such as selected or hover. ${POINTER}`,
    },
    schema: [
      {
        type: 'object',
        properties: {steps: {type: 'array', items: {type: 'integer'}}},
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const {steps} = optionsOf(context, AlphaOptions)
    return onClassText((node, text) => {
      reportAlpha(context, steps, node, text)
    })
  },
}

const LABEL_POINTER = 'See the `mystique` skill, topic `components.md`.'

/**
 * Mystique's small labels, each with the prop that owns its color, `Badge`
 * included because it is deprecated upstream but still compiles.
 */
const LABEL_COLOR_PROP = new Map([
  ['Badge', '`variant`'],
  ['MonoTag', '`tone`, such as `tone="neutral"`'],
  ['StatusTag', '`status`, such as `status="warning"`'],
  ['CountPill', '`variant`, such as `variant="neutral"`'],
])

function labelName(name: ESTree.JSXElementName) {
  if (name.type === 'JSXIdentifier') return name.name
  if (name.type === 'JSXMemberExpression') return name.property.name
  return ''
}

function hasColorClass(attribute: ESTree.JSXAttributeItem) {
  if (attribute.type !== 'JSXAttribute') return false
  if (attribute.name.type !== 'JSXIdentifier') return false
  if (attribute.name.name !== 'className') return false
  return BADGE_COLOR.test(stringsIn(attribute.value).join(' '))
}

export const badgeVariant: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Color a `MonoTag`, a `StatusTag`, a `CountPill` or a `Badge` through its own prop.',
    },
    messages: {
      className: `Give the \`{{name}}\` its color through {{prop}}, not through color classes in \`className\`. A class map that colors a label reimplements the component. ${LABEL_POINTER}`,
      deprecated: `Give the \`Badge\` its color through {{prop}}, not through color classes in \`className\`. \`Badge\` is deprecated: a kind is a \`MonoTag\`, a state is a \`StatusTag\` and a count is a \`CountPill\`. ${LABEL_POINTER}`,
    },
    schema: [],
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        const name = labelName(node.name)
        const prop = LABEL_COLOR_PROP.get(name)
        if (prop === undefined) return
        const messageId = name === 'Badge' ? 'deprecated' : 'className'
        for (const attribute of node.attributes)
          if (hasColorClass(attribute))
            context.report({node: attribute, messageId, data: {name, prop}})
      },
    }
  },
}
